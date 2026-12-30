// Assemble tout : le site, les joueurs, les salons, l'admin, et le relais vers les jeux.
import http from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { WebSocketServer, type WebSocket } from "ws";
import { Atelier } from "./atelier.ts";
import { Base, LOOK, lireLook, type Joueur, mdpTrop } from "./base.ts";
import { Jeux } from "./jeux.ts";
import { Relais } from "./relais.ts";
import type { Ligne, Sortie } from "./salle.ts";
import { Salons } from "./salons.ts";
import { adresse } from "./visiteur.ts";

const PUBLIC = join(import.meta.dirname, "..", "public");
const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", webp: "image/webp", png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml", woff2: "font/woff2" };
const SITE = ["index.html", "hub.css", "hub.js", "vitrine.js", "ver.js", "qr.js", "musique.js", "admin.js", "cadre.js", "capteur.js", "icone.svg", "lexend.woff2"];
/** Ceux-là viennent de paquets npm. */
const PAQUETS: Record<string, string> = { "qr.js": "qrcode-generator", "lexend.woff2": "@fontsource-variable/lexend/files/lexend-latin-wght-normal.woff2" };
const GARDE = {
  "content-security-policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "cache-control": "private, no-cache",
};
/** Un fichier d'un jeu ouvert tout seul dans un onglet ne doit rien pouvoir lancer sur le domaine du hub (une image SVG peut contenir du code). */
const FICHIER_DE_JEU = { "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'" };
export const nettoyerNom = (v: unknown) => [...String(v ?? "").slice(0, 200).normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}<>&"]/gu, "").replace(/(\p{M}{2})\p{M}+/gu, "$1").replace(/\s+/g, " ").trim()].slice(0, 12).join("").trim();
const lireCookie = (req: http.IncomingMessage, nom: "hub" | "hub_admin") => new RegExp(`(?:^|;\\s*)${nom}=([\\w-]{20,64})`).exec(req.headers.cookie ?? "")?.[1] ?? null;
class Refus extends Error { code: number; constructor(code: number, mot: string) { super(mot); this.code = code; } }

export type Reglages = { port: number; jeux: string; base: string; adresses?: Record<string, string>; atelier?: string | null; cleAtelier?: string; codeAdmin?: string };

export async function demarrer(r: Reglages) {
  if (r.codeAdmin && r.codeAdmin.length < 12) throw new Error("CODE_ADMIN doit faire au moins 12 caractères : c'est lui qui donne le mot de passe admin.");
  const base = new Base(r.base), jeux = new Jeux(r.jeux, r.adresses), relais = new Relais(jeux), atelier = new Atelier(r.atelier ?? null, r.cleAtelier ?? "");
  // Le mot de passe admin se choisit avec ce code : écrit dans le journal au premier démarrage, ou fixé dans .env (utile aussi si on l'a oublié).
  // Il ne sert qu'une fois : resté dans .env, il ne redonne pas l'admin au redémarrage suivant.
  let codeAdmin = r.codeAdmin && !base.codeUse(r.codeAdmin) ? r.codeAdmin : base.adminPret ? null : randomBytes(5).toString("hex");
  const lus = new Map(SITE.map((nom) => [nom, readFileSync(PAQUETS[nom] ? fileURLToPath(import.meta.resolve(PAQUETS[nom])) : join(PUBLIC, nom))]));
  // Change avec le site : une page ouverte avant une mise à jour sait qu'elle doit se recharger.
  const empreinte = createHash("sha256"); for (const [nom, corps] of lus) empreinte.update(nom).update(corps);
  const version = empreinte.digest("hex").slice(0, 12), salons = new Salons(base, jeux, version);
  // Chaque fichier est appelé avec la version (« /hub.js?v=… ») : une copie d'avant la mise à jour, gardée en route ou par le navigateur, ne peut plus servir.
  const dater = (nom: string, corps: Buffer) => (/\.(html|js|css)$/.test(nom) && !PAQUETS[nom] ? Buffer.from(corps.toString().replace(/(["'(])\/([a-z0-9]+\.(?:js|css|woff2))(?=["')])/g, (tout, avant, f) => (lus.has(f) ? `${avant}/${f}?v=${version}` : tout))) : corps);
  const site = new Map([...lus].map(([nom, lu]) => { const corps = dater(nom, lu), type = TYPES[nom.split(".").pop()!]; return [`/${nom === "index.html" ? "" : nom}`, { corps, type, zip: /text|svg/.test(type) ? gzipSync(corps) : null }]; }));

  // --- Trop d'essais ratés : on attend cinq minutes. Large, car toute une maison partage la même adresse.
  const rates = new Map<string, number>(), oubli = setInterval(() => rates.clear(), 5 * 60_000).unref(), menage = setInterval(() => { for (const code of salons.ouverts.keys()) base.salon(code); base.nettoyer(); }, 24 * 3600_000).unref();
  const freiner = (cle: string, max: number) => { if ((rates.get(cle) ?? 0) >= max) throw new Refus(429, "Trop d'essais. Réessaie dans cinq minutes."); };
  const compter = (cle: string) => rates.set(cle, (rates.get(cle) ?? 0) + 1);
  /** Une limite par adresse, et une pour tout le monde : changer d'adresse à chaque essai ne suffit pas. */
  const limiter = (quoi: string, req: http.IncomingMessage, max: number, tous: number) => { const cle = `${quoi}:${adresse(req)}`; freiner(cle, max); freiner(quoi, tous); return () => { compter(cle); compter(quoi); }; };
  const salonOu = (code: unknown, req: http.IncomingMessage) => {
    const cle = `s:${adresse(req)}`; freiner(cle, 60); const s = salons.trouver(code);
    if (!s) { compter(cle); throw new Refus(404, "Ce salon n'existe pas. Vérifie les quatre lettres."); } return s;
  };
  const mdpValable = (v: unknown) => { const mal = mdpTrop(typeof v === "string" ? v : ""); if (mal) throw new Refus(400, mal); return v as string; };
  /** Pour retrouver son ver sur un autre appareil : un lien qui sert une fois, pendant un quart d'heure. */
  const liens = new Map<string, { qui: string; fin: number }>();

  type Demande = { m: any; req: http.IncomingMessage; moi: Joueur | null; jeton: string | null; admin: string | null };
  type Rep = { corps: unknown; hub?: string; hub_admin?: string };
  const demandes: Record<string, (d: Demande) => Promise<Rep> | Rep> = {
    /** Choisir ou changer son pseudo et son ver. */
    moi({ m, req, moi }) {
      const nom = nettoyerNom(m.nom), look = lireLook(m.look); if (!nom) throw new Refus(400, "Choisis un pseudo.");
      if (moi) { base.changer(moi.id, nom, look); salons.ouEst(moi.id)?.rhabiller({ id: moi.id, nom, look }); return { corps: { moi: { id: moi.id, nom, look } } }; }
      limiter("j", req, 100, 1500)();
      const neuf = base.creer(nom, look); return { corps: { moi: neuf }, hub: base.relier(neuf.id) };
    },
    salon({ req }) { limiter("c", req, 30, 300)(); return { corps: { code: salons.creer().code } }; },
    lien({ moi }) {
      const qui = exiger(moi).id, t = Date.now(); for (const [k, l] of liens) if (l.fin < t || l.qui === qui) liens.delete(k);
      const jeton = randomBytes(12).toString("base64url"); liens.set(jeton, { qui, fin: t + 15 * 60_000 }); return { corps: { jeton } };
    },
    reprendre({ m, req, jeton }) {
      const cle = `l:${adresse(req)}`; freiner(cle, 60); const l = liens.get(String(m.jeton));
      if (!l || l.fin < Date.now()) { compter(cle); throw new Refus(404, "Ce lien a déjà servi, ou il est trop vieux. Fais-en un nouveau depuis l'autre appareil."); }
      liens.delete(String(m.jeton)); if (jeton) base.delier(jeton); return { corps: { salon: salons.ouEst(l.qui)?.code ?? null }, hub: base.relier(l.qui) };
    },
    oublier({ moi, jeton }) { if (jeton) base.delier(jeton); if (moi) salons.ouEst(moi.id)?.chasser(moi.id); return { corps: {}, hub: "" }; },

    async "admin/entrer"({ m, req }) {
      limiter("a", req, 15, 150)();
      if (typeof m.mdp !== "string" || m.mdp.length > 200 || !(await base.verifierMdp(m.mdp))) throw new Refus(401, "Ce n'est pas le bon mot de passe.");
      rates.delete(`a:${adresse(req)}`); return { corps: {}, hub_admin: base.ouvrirAdmin() };
    },
    async "admin/choisir"({ m, req, admin }) {
      const rate = limiter("a", req, 15, 150);
      // Choisi entre-temps avec mot-de-passe.sh : le code du journal ne sert plus.
      if (!r.codeAdmin && base.adminPret) codeAdmin = null;
      const dit = Buffer.from(String(m.code ?? "").trim()), attendu = Buffer.from(codeAdmin ?? "");
      if (!admin && (!codeAdmin || dit.length !== attendu.length || !timingSafeEqual(dit, attendu))) { rate(); throw new Refus(403, "Ce n'est pas le bon code."); }
      await base.changerMdp(mdpValable(m.mdp)); if (codeAdmin) base.userCode(codeAdmin); codeAdmin = null; return { corps: {}, hub_admin: base.ouvrirAdmin() };
    },
    "admin/sortir"({ admin }) { if (admin) base.fermerAdmin(admin); return { corps: {}, hub_admin: "" }; },
    async "admin/jeu"({ m, admin }) {
      exigerAdmin(admin);
      if (!["ajouter", "maj", "retirer", "redemarrer", "verifier", "maj-hub"].includes(m.action)) throw new Refus(400, "Action inconnue.");
      try { return { corps: await atelier.demander(m.action, { url: m.url, slug: m.slug }) }; } catch (e) { throw new Refus(400, (e as Error).message); }
    },
  };
  const exiger = (j: Joueur | null) => { if (!j) throw new Refus(401, "Choisis d'abord un pseudo."); return j; };
  const exigerAdmin = (admin: string | null) => { if (!admin) throw new Refus(403, "Réservé à l'admin."); };

  const serveur = http.createServer(async (req, res) => {
    const repondre = (code: number, type: string, corps: string | Buffer, plus = {}) => { res.writeHead(code, { ...GARDE, "content-type": type, ...plus }); res.end(req.method === "HEAD" ? undefined : corps); };
    const json = (code: number, corps: unknown, plus = {}) => repondre(code, "application/json", JSON.stringify(corps), { "cache-control": "no-store", ...plus });
    try {
      if (relais.http(req, res)) return;
      const url = lireUrl(req); if (!url) return json(400, { erreur: "Adresse invalide." });
      const chemin = url.pathname, jeton = lireCookie(req, "hub"), moi = base.parAppareil(jeton), cleAdmin = lireCookie(req, "hub_admin"), admin = base.estAdmin(cleAdmin) ? cleAdmin : null;
      if (req.method === "POST") {
        const f = chemin.startsWith("/api/") && Object.hasOwn(demandes, chemin.slice(5)) ? demandes[chemin.slice(5)] : null;
        if (!f) return json(404, { erreur: "Introuvable." });
        if (!memeSite(req)) return json(403, { erreur: "Demande refusée." });
        const m = JSON.parse((await lireCorps(req, 5000)) || "{}"); if (!m || typeof m !== "object") throw new SyntaxError("pas un objet");
        const { corps, ...cookies } = await f({ m: simple(m), req, moi, jeton, admin });
        const sur = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
        return json(200, corps, { "set-cookie": Object.entries(cookies).map(([nom, v]) => `${nom}=${v}; Path=/; HttpOnly; SameSite=${nom === "hub" ? "Lax" : "Strict"}; Max-Age=${!v ? 0 : nom === "hub" ? 31536000 : 2592000}${sur}`) });
      }
      if (req.method !== "GET" && req.method !== "HEAD") return json(405, {});
      // /s/CODE : le salon ; /e/CODE : le même sur un grand écran ; /admin : la page admin. La page s'y retrouve toute seule.
      const page = site.get(/^\/([se]\/[a-z]{4}|admin(\/(jeux|reglages))?)$/i.test(chemin) ? "/" : chemin);
      if (page) {
        const zip = page.zip && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
        return repondre(200, page.type, zip ? page.zip! : page.corps, { vary: "accept-encoding", ...(zip && { "content-encoding": "gzip" }), ...(url.searchParams.get("v") === version && { "cache-control": "public, max-age=31536000, immutable" }) });
      }
      if (chemin === "/sante") return json(200, { ok: true, salons: salons.ouverts.size, jeux: [...jeux.liste.values()].filter((j) => j.enLigne).length });
      if (chemin === "/api/moi") return json(200, { moi, choix: LOOK, salon: moi && (salons.ouEst(moi.id)?.code ?? null), admin: !!admin, adminPret: base.adminPret, version });
      if (chemin === "/api/salon") return json(200, { code: salonOu(url.searchParams.get("code"), req).code });
      if (chemin === "/api/jeu") { const j = jeux.liste.get(url.searchParams.get("slug") ?? ""); if (!j) throw new Refus(404, "Ce jeu a été retiré."); return json(200, { regles: j.regles, commandes: j.commandes }); }
      if (chemin === "/api/classement") limiter("k", req, 400, 4000)();
      if (chemin === "/api/classement") return json(200, base.classement(salonOu(url.searchParams.get("salon"), req).code, url.searchParams.get("jeu") || null));
      if (chemin === "/api/admin") { exigerAdmin(admin); return json(200, { version, hub: atelier.hub, atelier: atelier.joignable, salons: [...salons.ouverts.values()].map((x) => x.resume()).filter((x) => x.gens.length || x.ecrans).sort((a, b) => b.gens.length - a.gens.length), jeux: atelier.etats.map((e) => ({ ...e, joueurs: salons.jouentA(e.slug), enLigne: jeux.liste.get(e.slug)?.enLigne ?? false, manque: jeux.liste.get(e.slug)?.manque ?? [], nom: jeux.liste.get(e.slug)?.nom ?? e.slug, vignette: jeux.liste.get(e.slug)?.vignette ?? null })) }); }
      const deJeu = /^\/jeux\/([a-z0-9-]+)\/([a-z.]+)$/.exec(chemin), corps = deJeu && (await jeux.fichier(deJeu[1], deJeu[2]));
      if (corps) return repondre(200, TYPES[deJeu![2].split(".").pop()!], corps, { ...FICHIER_DE_JEU, ...(!/pont/.test(deJeu![2]) && { "cache-control": "public, max-age=300" }) });
      repondre(404, "text/plain; charset=utf-8", "Introuvable.");
    } catch (e) {
      if (res.headersSent) return void res.end();
      if (e instanceof Refus) return json(e.code, { erreur: e.message });
      if (!(e instanceof SyntaxError)) console.error(e);
      json(e instanceof SyntaxError ? 400 : 500, { erreur: "Le serveur n'a pas compris la demande." });
    }
  });

  const branches = new Map<string, number>(), wss = new WebSocketServer({ noServer: true, maxPayload: 96 * 1024 });
  serveur.on("upgrade", (req, prise, tete) => {
    prise.on("error", () => prise.destroy());
    const non = (code: string) => void prise.end(`HTTP/1.1 ${code}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    const url = lireUrl(req); if (!url) return non("400 Bad Request"); if (relais.ws(req, prise, tete)) return;
    const ecran = url.searchParams.get("ecran"), joueur = ecran ? null : base.parAppareil(lireCookie(req, "hub"));
    if (url.pathname !== "/temps-reel" || !memeSite(req) || (!ecran && !joueur)) return non("403 Forbidden");
    let salle; try { salle = salonOu(ecran ?? url.searchParams.get("salon"), req); } catch { return non("404 Not Found"); }
    // Large pour une maison pleine, trop court pour quelqu'un qui en ouvrirait des milliers.
    const ici = adresse(req), n = branches.get(ici) ?? 0; if (n >= 100) return non("429 Too Many Requests");
    branches.set(ici, n + 1); prise.on("close", () => { const reste = branches.get(ici)! - 1; if (reste) branches.set(ici, reste); else branches.delete(ici); });
    wss.handleUpgrade(req, prise, tete, (ws) => brancher(ws, salle, joueur, url.searchParams.has("doigt")));
  });
  function brancher(ws: WebSocket & { vivant?: boolean }, salle: ReturnType<typeof salonOu>, joueur: Joueur | null, tel: boolean) {
    const sortie: Sortie = { envoyer: (m) => { if (ws.readyState === ws.OPEN && ws.bufferedAmount < 1e6) ws.send(JSON.stringify(m)); }, couper: (code = 4001) => ws.close(code) };
    const l: Ligne | null = joueur && { ...sortie, joueur, tel };
    ws.vivant = true; ws.on("pong", () => (ws.vivant = true)); ws.on("error", () => ws.terminate());
    const refus = salle.refus(l?.joueur.id ?? null); if (refus) return ws.close(refus);
    // On n'est que dans un salon à la fois.
    if (l) for (const autre of salons.ouverts.values()) if (autre !== salle) autre.chasser(l.joueur.id);
    if (l) salle.entrer(l); else salle.allumer(sortie);
    let credit = 60; const recharge = setInterval(() => (credit = Math.min(60, credit + 15)), 1000);
    ws.on("message", (brut) => {
      if (--credit < 0) return;
      // Rien de ce qu'envoie un inconnu ne doit pouvoir arrêter le hub pour les autres.
      try {
        const m = JSON.parse(String(brut)); if (!m || typeof m !== "object") return;
        simple(m); if (!l) return salle.actionEcran(sortie, m);
        const erreur = salle.action(l, m); if (erreur) l.envoyer({ t: "erreur", texte: erreur });
      } catch (e) { if (!(e instanceof SyntaxError)) console.error("Message refusé :", (e as Error).message); ws.close(1008); }
    });
    ws.on("close", () => { clearInterval(recharge); if (l) salle.perdre(l); else salle.eteindre(sortie); });
  }
  const pouls = setInterval(() => { for (const ws of wss.clients as Set<WebSocket & { vivant?: boolean }>) { if (!ws.vivant) ws.terminate(); else { ws.vivant = false; ws.ping(); } } }, 10_000).unref();

  jeux.surChangement = salons.changer;
  atelier.surBascule = (slug) => { salons.vider(slug); void jeux.relire(); };
  atelier.surChangement = () => void jeux.relire();
  await jeux.demarrer(); atelier.demarrer();
  await new Promise<void>((ok) => serveur.listen(r.port, ok));
  return {
    base, jeux, salons, codeAdmin, port: (serveur.address() as any).port as number,
    arreter() { for (const v of [pouls, oubli, menage]) clearInterval(v); jeux.arreter(); atelier.arreter(); salons.fermer(); for (const ws of wss.clients) ws.terminate(); serveur.close(); serveur.closeAllConnections(); base.fermer(); },
  };
}

const lireUrl = (req: http.IncomingMessage) => { try { return new URL(req.url ?? "/", "http://hub"); } catch { return null; } };
/** Un message n'a que des textes, des nombres et des oui/non, à part ce qu'un jeu garde et ses résultats. */
const simple = (m: any) => { for (const k of Object.keys(m)) if (m[k] && typeof m[k] === "object" && !["look", "session", "resultats"].includes(k)) delete m[k]; return m; };
/** La demande vient-elle d'une page du hub ? Un jeu isolé s'annonce « null ». */
function memeSite(req: http.IncomingMessage) {
  try { return new URL(req.headers.origin ?? "").host === (req.headers["x-forwarded-host"] ?? req.headers.host); } catch { return false; }
}
async function lireCorps(req: http.IncomingMessage, max: number) {
  let s = ""; for await (const b of req) { s += b; if (s.length > max) throw new SyntaxError("trop long"); } return s;
}
