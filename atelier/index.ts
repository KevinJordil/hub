// L'atelier : va chercher un jeu à son adresse Git, construit son image, et remplace son conteneur.
// C'est le seul à parler à Docker. Il n'est joignable que par le hub, et ne sait faire que ce qui est écrit ici.
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { copyFile, lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EtatHub, EtatJeu } from "../serveur/atelier.ts";
import { lireAdresse } from "./adresse.ts";
import { controler, controlerImage } from "./controle.ts";

const env = process.env, ICI = env.ATELIER_DOSSIER ?? "/atelier", JEUX = env.JEUX ?? "/jeux", RACINE = join(import.meta.dirname, "..");
const FICHIER = join(ICI, "etat.json"), PREFIXE = "hub-jeu-";
type Fiche = { port?: number; memoire?: string; env?: Record<string, string>; donnees?: boolean };
const sources: Record<string, string> = JSON.parse(readFileSync(join(RACINE, "catalogue/sources.json"), "utf8"));

// --- Pour les dépôts privés : un jeton GitHub, donné à git et à rien d'autre (surtout pas à la construction des jeux).
const jeton = env.GITHUB_TOKEN?.trim(); delete env.GITHUB_TOKEN;
const accesGit: Record<string, string> = jeton ? { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.https://github.com/.extraHeader", GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${jeton}`).toString("base64")}` } : {};

// --- Le secret partagé avec le hub
const cle = randomBytes(24).toString("hex");
writeFileSync(env.CLE_ATELIER ?? "/cle/atelier", cle, { mode: 0o644 });

const jeux = new Map<string, EtatJeu>();
const premier = !existsSync(FICHIER);
if (!premier) for (const j of JSON.parse(readFileSync(FICHIER, "utf8")) as EtatJeu[]) jeux.set(j.slug, { branche: "", sous: "", conseils: [], ...j, etat: j.etat === "travail" || j.etat === "attente" ? (j.version ? "marche" : "erreur") : j.etat, etape: "", erreur: j.version ? j.erreur : (j.erreur ?? "Interrompu. Relance la mise à jour."), journal: [] });
const garder = async () => { await writeFile(FICHIER + ".neuf", JSON.stringify([...jeux.values()].map((j) => ({ ...j, journal: [] })))); await rename(FICHIER + ".neuf", FICHIER); };

function lancer(commande: string, args: string[], { minutes = 1, journal = null as string[] | null, dossier = undefined as string | undefined, qui = {} as { uid?: number; gid?: number }, acces = commande === "git" && !!jeton } = {}): Promise<string> {
  return new Promise((ok, non) => {
    const p = execFile(commande, args, { timeout: minutes * 60_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024, cwd: dossier, ...qui, env: { ...env, ...(qui.uid !== undefined && { HOME: "/tmp" }), GIT_TERMINAL_PROMPT: "0", GIT_ALLOW_PROTOCOL: "https", GIT_CONFIG_NOSYSTEM: "1", BUILDKIT_PROGRESS: "plain", DOCKER_CLI_HINTS: "false", ...(acces && accesGit) } }, (e, sortie, erreurs) => {
      if (!e) return ok(sortie.trim());
      if (/could not read Username|Repository not found|Authentication failed|error: 40[13]/i.test(erreurs)) {
        // Une connexion expirée ferait refuser même les dépôts publics : on retente sans elle.
        if (acces) return ok(lancer(commande, args, { minutes, journal, dossier, qui, acces: false }));
        return non(new Error(jeton ? "GitHub refuse l'accès : ce dépôt n'existe pas, ou ton compte GitHub n'y a pas droit. Si ta connexion a changé, relance « sh github.sh » sur le serveur." : "Ce dépôt est privé, ou n'existe pas. S'il est privé et que ton compte y a accès, lance « sh github.sh » sur le serveur."));
      }
      non(new Error(e.killed ? `Trop long : arrêté après ${minutes} minutes.` : (erreurs || sortie || e.message).trim().split("\n").slice(-6).join("\n").slice(-900)));
    });
    if (journal) for (const flux of [p.stdout, p.stderr]) flux?.on("data", (b) => { journal.push(...String(b).split("\n").filter((x) => x.trim()).map((x) => x.slice(0, 200))); journal.splice(0, Math.max(0, journal.length - 80)); });
  });
}
const docker = (...args: string[]) => lancer("docker", args);
const sansBruit = (p: Promise<unknown>) => p.then(() => true, () => false);

/** La fiche vient du dossier hub/ du dépôt ; sinon on se contente du nom. Un lien symbolique ne passe pas. */
async function prendreFiche(slug: string, source: string) {
  const cible = join(JEUX, `.${slug}.neuf`); await rm(cible, { recursive: true, force: true }); await mkdir(cible, { recursive: true });
  const dossier = join(source, "hub");
  if (existsSync(join(dossier, "jeu.json"))) for (const f of await readdir(dossier)) {
    if (!/^(jeu\.json|pont\.js|vignette\.(webp|png|jpg|svg))$/.test(f)) continue;
    const s = await lstat(join(dossier, f)); if (s.isFile() && s.size < 3e6) await copyFile(join(dossier, f), join(cible, f));
  }
  let fiche: Fiche & Record<string, unknown> = {};
  if (existsSync(join(cible, "jeu.json"))) try { fiche = JSON.parse(await readFile(join(cible, "jeu.json"), "utf8")); } catch (e) { throw new Error(`hub/jeu.json n'est pas lisible : ${(e as Error).message}`); }
  else await writeFile(join(cible, "jeu.json"), JSON.stringify({ nom: slug.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase()) }));
  return { fiche, poser: async () => { const fini = join(JEUX, slug); await rm(fini, { recursive: true, force: true }); await rename(cible, fini); } };
}

// Son propre projet Compose : un deuxième hub sur la même machine ne se mélange pas avec celui-ci.
const etiquette = (nom: string) => docker("inspect", "-f", `{{index .Config.Labels "com.docker.compose.${nom}"}}`, env.HOSTNAME ?? "").catch(() => "");
const projet = await etiquette("project");
const leHub = async () => (await docker("ps", "-q", "--filter", "label=hub.role=hub", ...(projet ? ["--filter", `label=com.docker.compose.project=${projet}`] : []))).split("\n")[0];
async function brancherHub(slug: string) {
  const reseau = PREFIXE + slug, hub = await leHub(); if (!hub) return;
  const reseaux = Object.keys(JSON.parse(await docker("inspect", "-f", "{{json .NetworkSettings.Networks}}", hub)));
  if (!reseaux.includes(reseau)) await docker("network", "connect", reseau, hub);
}
/** Une image peut porter ses propres étiquettes : sans ça, un jeu se ferait passer pour le hub. */
const MASQUE = ["hub.role=jeu", "com.docker.compose.project=hub-jeux", "com.docker.compose.service=jeu"].flatMap((x) => ["--label", x]);
/** Ce que le jeu a le droit de faire : rien d'autre que répondre au hub. Pas d'Internet, pas de réseau local, pas de disque. */
function droits(slug: string, f: Fiche, souple: boolean) {
  const memoire = /^\d{2,4}m$/.test(f.memoire ?? "") ? `${Math.min(parseInt(f.memoire!), 1024)}m` : "512m", variables = Object.entries(f.env ?? {}).filter(([k, v]) => /^[A-Z][A-Z0-9_]{0,40}$/.test(k) && String(v).length < 500);
  return ["--restart", "unless-stopped", "--network", PREFIXE + slug, "--label", `hub.jeu=${slug}`, ...MASQUE, "--memory", memoire, "--memory-swap", memoire, "--cpus", "2", "--pids-limit", "256", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--log-opt", "max-size=5m", "--log-opt", "max-file=2", "--tmpfs", "/tmp:size=64m",
    ...(souple ? ["CHOWN", "SETUID", "SETGID", "DAC_OVERRIDE", "NET_BIND_SERVICE"].flatMap((c) => ["--cap-add", c]) : ["--read-only"]),
    ...(f.donnees === true ? ["-v", `hub-donnees-${slug}:/data`] : []),
    "-e", `PORT=${portDe(f)}`, "-e", "HOST=0.0.0.0", ...variables.flatMap(([k, v]) => ["-e", `${k}=${v}`])];
}
const portDe = (f: Fiche) => (Number.isInteger(f.port) && f.port! > 0 && f.port! < 65536 ? f.port! : 8080);
async function repond(conteneur: string, port: number) {
  const hub = await leHub(); if (!hub) throw new Error("Le hub n'est pas démarré.");
  for (let i = 0; i < 30; i++) {
    if ((await docker("inspect", "-f", "{{.State.Running}} {{.RestartCount}}", conteneur)) !== "true 0") return false;
    if (await sansBruit(docker("exec", hub, "node", "-e", `fetch("http://${conteneur}:${port}/",{signal:AbortSignal.timeout(2000)}).then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))`))) return true;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  return false;
}

/** Les dernières lignes d'un jeu, sorties normales et erreurs mêlées. */
const dernieresLignes = (nom: string) => new Promise<string>((ok) => execFile("docker", ["logs", "--tail", "12", nom], { timeout: 10_000 }, (_, a, b) => ok(`${b}${a}`.trim().slice(-900))));

async function installer(j: EtatJeu) {
  const { slug } = j, depot = join(ICI, "source", slug), source = join(depot, j.sous), nom = PREFIXE + slug, neuf = `${nom}-neuf`, image = `${nom}:neuf`;
  const etape = (e: string) => { j.etape = e; j.journal.push(`— ${e}`); };
  Object.assign(j, { etat: "travail", erreur: null, journal: [] });
  try {
    etape("Téléchargement");
    await rm(depot, { recursive: true, force: true }); await mkdir(join(ICI, "source"), { recursive: true });
    await lancer("git", ["-c", "core.symlinks=false", "clone", "--depth", "1", "--single-branch", ...(j.branche ? ["--branch", j.branche] : []), "--", j.git, depot], { minutes: 10, journal: j.journal });
    const [commit, sujet, date] = (await lancer("git", ["log", "-1", "--format=%H%x00%s%x00%cI"], { dossier: depot })).split("\0"), version = { commit, sujet: sujet.slice(0, 160), date };
    if (!existsSync(join(source, "Dockerfile"))) throw new Error(j.sous ? `Il n'y a pas de Dockerfile dans ${j.sous}.` : "Il n'y a pas de Dockerfile à la racine du dépôt.");
    const { fiche, poser } = await prendreFiche(slug, source), port = portDe(fiche);
    const { refus, conseils } = controler(source); if (refus.length) throw new Error(`Refusé, par sécurité : ${refus.join(" ; ")}.`);
    etape("Construction");
    // Chaque jeu a son propre cache, et la syntaxe officielle : il ne touche pas à ce que les autres construisent.
    await lancer("docker", ["build", "--pull", "--build-arg", `BUILDKIT_CACHE_MOUNT_NS=${slug}`, "--build-arg", "BUILDKIT_SYNTAX=docker/dockerfile:1", "--label", `hub.jeu=${slug}`, "-t", image, source], { minutes: 25, journal: j.journal });
    conseils.push(...controlerImage(JSON.parse(await docker("image", "inspect", "-f", "{{json .Config}}", image))));
    etape("Essai de la nouvelle version");
    // « isolated » : le jeu ne peut même pas joindre la machine elle-même. Docker avant la version 28 ne connaît pas.
    const reseau = ["network", "create", "--internal", "--label", `hub.jeu=${slug}`];
    if (!(await sansBruit(docker("network", "inspect", nom))) && !(await sansBruit(docker(...reseau, "-o", "com.docker.network.bridge.gateway_mode_ipv4=isolated", nom)))) await docker(...reseau, nom);
    await brancherHub(slug);
    // Au plus strict d'abord ; certaines images (nginx…) ont besoin d'écrire chez elles au démarrage.
    let debout = false, dit = "";
    for (const souple of [false, true]) {
      await sansBruit(docker("rm", "-f", "-v", neuf));
      await docker("run", "-d", "--name", neuf, ...droits(slug, fiche, souple), image);
      if ((debout = await repond(neuf, port))) { if (souple) conseils.push("il ne démarre pas avec les protections au maximum (disque en lecture seule, sans droits spéciaux)"); break; }
      dit = await dernieresLignes(neuf);
    }
    if (!debout) throw new Error(`La nouvelle version ne répond pas sur le port ${port}.${dit && ` Ce qu'elle a dit :\n${dit}`}`);
    etape("Remplacement");
    await docker("network", "disconnect", nom, neuf); await docker("network", "connect", "--alias", `jeu-${slug}`, nom, neuf);
    await sansBruit(docker("rm", "-f", "-v", nom)); await docker("rename", neuf, nom); await docker("tag", image, `${nom}:actuel`); await sansBruit(docker("rmi", image));
    await poser(); await rm(depot, { recursive: true, force: true });
    await sansBruit(docker("image", "prune", "-f", "--filter", `label=hub.jeu=${slug}`));
    Object.assign(j, { etat: "marche", etape: "", version, dispo: null, bascules: j.bascules + 1, conseils });
  } catch (e) {
    await sansBruit(docker("rm", "-f", "-v", neuf)); await rm(join(JEUX, `.${slug}.neuf`), { recursive: true, force: true });
    Object.assign(j, { etat: "erreur", etape: "", erreur: (e as Error).message });
  }
  await garder();
}
async function retirer(slug: string) {
  await rm(join(JEUX, slug), { recursive: true, force: true });
  await sansBruit(docker("rm", "-f", "-v", PREFIXE + slug));
  const hub = await leHub(); if (hub) await sansBruit(docker("network", "disconnect", PREFIXE + slug, hub));
  await sansBruit(docker("network", "rm", PREFIXE + slug)); await sansBruit(docker("rmi", `${PREFIXE + slug}:actuel`));
  jeux.delete(slug); await garder();
}

// --- Un travail à la fois : construire deux jeux en même temps ralentirait les parties.
let file: Promise<unknown> = Promise.resolve();
const enFile = (f: () => Promise<unknown>) => { file = file.then(f).catch((e) => console.error(e)); };
function mettreEnFile(j: EtatJeu) { Object.assign(j, { etat: "attente", etape: "En attente", erreur: null }); jeux.set(j.slug, j); enFile(() => (jeux.has(j.slug) ? installer(j) : Promise.resolve())); }
const nouveau = (slug: string, git: string, branche = "", sous = ""): EtatJeu => ({ slug, git, branche, sous, etat: "attente", etape: "", erreur: null, version: null, dispo: null, bascules: 0, journal: [], conseils: [] });

async function verifier(j: EtatJeu) {
  if (!j.version) return;
  const tete = (await lancer("git", ["ls-remote", "--", j.git, j.branche ? `refs/heads/${j.branche}` : "HEAD"]).catch(() => "")).split(/\s/)[0];
  if (/^[0-9a-f]{40}$/.test(tete)) j.dispo = tete === j.version.commit ? null : tete;
}
/** Le hub a pu être recréé, un conteneur avoir disparu : on remet en place. */
async function veiller() {
  for (const j of jeux.values()) if (j.version && j.etat !== "travail" && j.etat !== "attente") {
    if (!(await sansBruit(docker("inspect", PREFIXE + j.slug)))) { mettreEnFile(j); continue; }
    await brancherHub(j.slug).catch((e) => console.error(e.message));
  }
}

// --- Le hub lui-même, toujours depuis la branche main de son dépôt. Son dossier sur le serveur est monté ici.
const DEPOT = env.DEPOT ?? "/depot", MAJ = `${projet || "hub"}-maj`;
const lui: EtatHub = { etat: "marche", etape: "", erreur: null, version: null, dispo: null, journal: [] };
/** Git travaille au nom du propriétaire du dossier : rien n'y devient la propriété de root. */
const gitIci = async (...args: string[]) => { const { uid, gid } = await stat(DEPOT); return lancer("git", ["--no-optional-locks", ...args], { dossier: DEPOT, qui: { uid, gid }, minutes: 5 }); };
const adresseHub = async () => lireAdresse(await gitIci("remote", "get-url", "origin")).git;
async function verifierHub() {
  if (lui.etat === "travail") return;
  try {
    const [commit, sujet, date] = (await gitIci("log", "-1", "--format=%H%x00%s%x00%cI")).split("\0"); lui.version = { commit, sujet: sujet.slice(0, 160), date };
    const tete = (await lancer("git", ["ls-remote", "--", await adresseHub(), "refs/heads/main"])).split(/\s/)[0];
    if (/^[0-9a-f]{40}$/.test(tete)) lui.dispo = tete === commit || (await sansBruit(gitIci("merge-base", "--is-ancestor", tete, "HEAD"))) ? null : tete;
  } catch (e) { console.error("Version du hub :", (e as Error).message); }
}
async function majHub() {
  const source = join(ICI, "source", ".hub"), essai = `${MAJ}-essai`, etape = (e: string) => { lui.etape = e; lui.journal.push(`— ${e}`); };
  Object.assign(lui, { etat: "travail", erreur: null, journal: [] });
  try {
    etape("Vérification");
    const hote = await etiquette("project.working_dir"), hub = await leHub(); if (!hote || !hub) throw new Error("Le hub n'a pas été lancé avec Docker Compose : mets-le à jour sur le serveur.");
    const branche = await gitIci("rev-parse", "--abbrev-ref", "HEAD"); if (branche !== "main") throw new Error(`Sur le serveur, le dossier du hub est sur la branche « ${branche} » au lieu de main. Fais « git switch main » dans ce dossier.`);
    const touches = await gitIci("status", "--porcelain", "--untracked-files=no"); if (touches) throw new Error(`Des fichiers du hub ont été changés sur le serveur. Enregistre-les dans Git d'abord, pour ne pas les perdre :\n${touches}`);
    etape("Téléchargement");
    const adresse = await adresseHub(); await rm(source, { recursive: true, force: true }); await mkdir(join(ICI, "source"), { recursive: true });
    await lancer("git", ["-c", "core.symlinks=false", "clone", "--depth", "1", "--single-branch", "--branch", "main", "--", adresse, source], { minutes: 10, journal: lui.journal });
    const commit = await lancer("git", ["rev-parse", "HEAD"], { dossier: source }); await gitIci("fetch", "--", adresse, "main");
    if (!(await sansBruit(gitIci("merge-base", "--is-ancestor", "HEAD", commit)))) throw new Error("Le serveur a des changements qui ne sont pas sur main. Envoie-les d'abord sur GitHub.");
    etape("Construction");
    const images: [string, string][] = [["hub", await docker("inspect", "-f", "{{.Config.Image}}", hub)], ["atelier", await docker("inspect", "-f", "{{.Config.Image}}", env.HOSTNAME ?? "")]];
    for (const [cible, image] of images) await lancer("docker", ["build", "--pull", "--target", cible, "-t", `${image}:neuf`, source], { minutes: 25, journal: lui.journal });
    etape("Essai de la nouvelle version");
    await sansBruit(docker("rm", "-f", essai)); await docker("run", "-d", "--name", essai, "--network", "none", "--read-only", "--tmpfs", "/tmp", "--tmpfs", "/jeux", "-e", "BASE=/tmp/hub.db", `${images[0][1]}:neuf`);
    let debout = false; for (let i = 0; i < 20 && !debout; i++) { await new Promise((ok) => setTimeout(ok, 1000)); debout = await sansBruit(docker("exec", essai, "node", "-e", 'fetch("http://127.0.0.1:8080/sante").then(r=>process.exit(r.ok?0:1),()=>process.exit(1))')); }
    if (!debout) throw new Error(`La nouvelle version ne démarre pas. Ce qu'elle a dit :\n${await dernieresLignes(essai)}`);
    await docker("rm", "-f", essai);
    etape("Remplacement, le site revient dans quelques secondes");
    await gitIci("merge", "--ff-only", commit); for (const [, image] of images) await docker("tag", `${image}:neuf`, `${image}:latest`);
    // L'atelier va être remplacé lui aussi : c'est un conteneur à part qui finit le travail, sans mourir avec lui.
    await sansBruit(docker("rm", "-f", MAJ)); await docker("run", "-d", "--name", MAJ, "-v", "/var/run/docker.sock:/var/run/docker.sock", "-v", `${hote}:${hote}`, "-w", hote, `${images[1][1]}:neuf`, "docker", "compose", ...(projet ? ["-p", projet] : []), "up", "-d", "--no-build");
    if ((await lancer("docker", ["wait", MAJ], { minutes: 5 })) !== "0") throw new Error(`Le remplacement a échoué :\n${await dernieresLignes(MAJ)}`);
    Object.assign(lui, { etat: "marche", etape: "" });
  } catch (e) { await sansBruit(docker("rm", "-f", essai)); Object.assign(lui, { etat: "erreur", etape: "", erreur: (e as Error).message }); }
  await rm(source, { recursive: true, force: true }); if (lui.etat === "marche") await verifierHub();
}

const actions: Record<string, (m: any) => unknown> = {
  ajouter(m) {
    const { git, slug, branche, sous } = lireAdresse(m.url), deja = jeux.get(slug); if (slug.endsWith("-neuf")) throw new Error("Le nom d'un jeu ne peut pas finir par « neuf ».");
    if (deja && (deja.git !== git || deja.sous !== sous)) throw new Error(`Un autre jeu s'appelle déjà « ${slug} ».`);
    if (deja && (deja.etat === "travail" || deja.etat === "attente")) throw new Error("Ce jeu est déjà en cours d'installation.");
    mettreEnFile(deja ? Object.assign(deja, { branche }) : nouveau(slug, git, branche, sous)); return { slug };
  },
  maj(m) { const j = trouver(m); if (j.etat === "travail" || j.etat === "attente") throw new Error("C'est déjà en cours."); mettreEnFile(j); return {}; },
  retirer(m) { const j = trouver(m); if (j.etat === "travail") throw new Error("Attends la fin de l'installation."); enFile(() => retirer(j.slug)); return {}; },
  redemarrer(m) { const j = trouver(m); enFile(async () => { await docker("restart", "-t", "5", PREFIXE + j.slug); j.bascules++; await garder(); }); return {}; },
  async verifier() { await Promise.all([verifierHub(), ...[...jeux.values()].map(verifier)]); return {}; },
  "maj-hub"() { if (lui.etat === "travail") throw new Error("C'est déjà en cours."); Object.assign(lui, { etat: "travail", etape: "En attente", erreur: null, journal: [] }); enFile(majHub); return {}; },
};
const trouver = (m: any) => { const j = jeux.get(String(m?.slug)); if (!j) throw new Error("Jeu inconnu."); return j; };

createServer(async (req, res) => {
  const dire = (code: number, corps: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(corps)); };
  const dit = Buffer.from(String(req.headers.authorization ?? "")), attendu = Buffer.from(`Bearer ${cle}`);
  if (dit.length !== attendu.length || !timingSafeEqual(dit, attendu)) return dire(401, { erreur: "Refusé." });
  if (req.method === "GET") return dire(200, { jeux: [...jeux.values()], hub: lui });
  try {
    let corps = ""; for await (const b of req) { corps += b; if (corps.length > 4000) throw new Error("Trop long."); }
    const f = Object.hasOwn(actions, req.url!.slice(1)) ? actions[req.url!.slice(1)] : null; if (!f) return dire(404, { erreur: "Inconnu." });
    dire(200, await f(JSON.parse(corps)));
  } catch (e) { dire(400, { erreur: (e as Error).message }); }
}).listen(Number(env.PORT ?? 8090), () => console.log("Atelier prêt"));

if (premier && env.JEUX_INITIAUX !== "aucun") for (const [slug, git] of Object.entries(sources)) mettreEnFile(nouveau(slug, git));
// Le hub vient de recevoir un accès à GitHub : on retente ce qui n'a jamais pu s'installer.
if (jeton) for (const j of jeux.values()) if (!j.version && j.etat === "erreur") mettreEnFile(j);
await garder();
enFile(veiller); setInterval(() => enFile(veiller), 20_000);
setInterval(() => { void verifierHub(); for (const j of jeux.values()) void verifier(j); }, 5 * 60_000);
// Ce qu'une mise à jour du hub a laissé derrière elle, une fois finie.
void verifierHub(); setTimeout(() => void sansBruit(docker("rm", MAJ)), 60_000);
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => process.exit(0));
