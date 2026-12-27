// Le hub en entier, sans Docker ni navigateur : de vrais joueurs (WebSocket) et un faux jeu.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { demarrer } from "../serveur/hub.ts";
import { ATTENTE, lireResultats } from "../serveur/salle.ts";
import { lireAdresse } from "../atelier/adresse.ts";

const dossier = mkdtempSync(join(tmpdir(), "hub-"));
let hub: Awaited<ReturnType<typeof demarrer>>, jeu: http.Server, base = "", vus: http.IncomingMessage[] = [];

before(async () => {
  for (const [slug, f] of Object.entries({ faux: { nom: "Faux", joueurs: { min: 1, max: 3 }, options: [{ id: "robots", choix: ["0", "1"], defaut: "1" }] }, fermé: {}, tardif: { nom: "Tardif", enCours: false }, tele: { nom: "Télé", ecran: "commun" } })) {
    mkdirSync(join(dossier, "jeux", slug), { recursive: true }); writeFileSync(join(dossier, "jeux", slug, "jeu.json"), JSON.stringify(f));
  }
  writeFileSync(join(dossier, "jeux", "faux", "pont.js"), "/* pont */"); writeFileSync(join(dossier, "jeux", "faux", "secret.txt"), "non");
  jeu = http.createServer((q, r) => {
    vus.push(q);
    if (q.url === "/saut") return r.writeHead(302, { location: "/ailleurs" }).end();
    if (q.url === "/x.js") return r.writeHead(200, { "content-type": "text/javascript", "set-cookie": "vole=1", "content-security-policy": "default-src *", "x-frame-options": "DENY" }).end("1");
    if (q.url === "/s.css") return r.writeHead(200, { "content-type": "text/css" }).end('a{b:url(/x.png) url("//y") url(z)}');
    r.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><html><head><title>é</title></head><body><script src=\"/a.js\"></script><img src=\"//cdn/b.png\"><img src=\"c.png\"></body></html>");
  });
  new WebSocketServer({ server: jeu }).on("connection", (s, q) => { vus.push(q); s.on("message", (m) => s.send(`echo ${m}`)); });
  await new Promise<void>((ok) => jeu.listen(0, ok));
  const url = `http://127.0.0.1:${(jeu.address() as any).port}`;
  hub = await demarrer({ port: 0, jeux: join(dossier, "jeux"), base: join(dossier, "hub.db"), adresses: { faux: url, tardif: url, tele: url }, codeAdmin: "ouvre-toi" });
  base = `http://localhost:${hub.port}`;
});
after(() => { hub.arreter(); jeu.close(); jeu.closeAllConnections(); rmSync(dossier, { recursive: true, force: true }); });

const poster = async (chemin: string, corps: unknown, cookie = "", origin = base) => { const r = await fetch(`${base}/api/${chemin}`, { method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(corps) }); return { code: r.status, corps: (await r.json()) as any, cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "", brut: r.headers.get("set-cookie") ?? "" }; };
const moiDe = async (cookie: string): Promise<any> => (await fetch(`${base}/api/moi`, { headers: { cookie } })).json();
const salonNeuf = async () => (await poster("salon", {})).corps.code as string, salle = (code: string) => hub.salons.ouverts.get(code)!;
class Ami {
  nom: string; salon: string; cookie = ""; etat: any = null; fiche: any = null; recus: any[] = []; ws!: WebSocket; ferme = 0;
  constructor(nom: string, salon: string) { this.nom = nom; this.salon = salon; }
  static async neuf(nom: string, salon: string) { const a = new Ami(nom, salon), r = await poster("moi", { nom }); assert.equal(r.code, 200, r.corps.erreur); a.cookie = r.cookie; await a.venir(); return a; }
  /** Un grand écran : il regarde le salon sans être quelqu'un. */
  static async ecran(salon: string) { const e = new Ami("", salon); await e.venir("ecran"); return e; }
  async venir(quoi = "salon") { this.etat = null; const ws = (this.ws = new WebSocket(`${base.replace("http", "ws")}/temps-reel?${quoi}=${this.salon}`, { headers: { cookie: this.cookie, origin: base } })); ws.on("message", (d) => { const m = JSON.parse(String(d)); this.recus.push(m); if (m.t === "salle") this.etat = m; if (m.t === "fiche") this.fiche = m; }); ws.on("close", (c) => (this.ferme = c)); await attendre(() => this.etat, `${this.nom} dans ${this.salon}`); }
  dire(m: unknown) { this.ws.send(JSON.stringify(m)); }
  get table() { return this.etat.table; }
  get id() { return this.etat.moi.id; }
  refus(mot: RegExp) { return attendre(() => this.recus.find((m) => m.t === "erreur" && mot.test(m.texte)), `${this.nom} refusé : ${mot}`); }
  /** Alt+F4 : la connexion meurt sans un mot. */
  tuer() { this.ws.terminate(); }
}
/** Le premier choisit le jeu, tout le monde dit « Prêt », et ça part. */
async function jouer(slug: string, l: Ami[]) { l[0].dire({ t: "choisir", slug }); await attendre(() => l.every((x) => x.table?.slug === slug && !x.table.enJeu)); for (const x of l) x.dire({ t: "pret" }); await attendre(() => l.every((x) => x.etat.partie), `${slug} lancé`); return l[0].etat.partie.id as string; }
async function attendre<T>(f: () => T, quoi = f.toString()): Promise<T> { for (let i = 0; i < 200; i++) { const v = f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error(`Jamais arrivé : ${quoi}`); }

ATTENTE.hote = 60; // le temps qu'une page se recharge, en plus court
test("joueurs : un pseudo suffit, l'appareil se souvient, le lien personnel sert une fois", async () => {
  const a = await poster("moi", { nom: "  Zoé  ", look: { couleur: "#3d8bfd", chapeau: "pirate", lunettes: "<script>" } }); assert.equal(a.code, 200); assert.match(a.brut, /HttpOnly; SameSite=Lax/);
  assert.deepEqual([a.corps.moi.nom, a.corps.moi.look.couleur, a.corps.moi.look.chapeau, a.corps.moi.look.lunettes], ["Zoé", "#3d8bfd", "pirate", "rien"]);
  const zoe = await poster("moi", { nom: "Zoé" }); assert.notEqual(zoe.corps.moi.id, a.corps.moi.id, "le même pseudo ne donne pas la place d'un autre"); assert.equal((await poster("moi", { nom: " " })).code, 400);
  assert.equal((await poster("moi", { nom: "Zoé2" }, a.cookie)).corps.moi.id, a.corps.moi.id); assert.equal((await moiDe(a.cookie)).moi.nom, "Zoé2");
  for (const origin of ["https://ailleurs.example", "null"]) assert.equal((await poster("moi", { nom: "X" }, "", origin)).code, 403);
  assert.equal((await poster("lien", {})).code, 401); const { jeton } = (await poster("lien", {}, a.cookie)).corps; const b = await poster("reprendre", { jeton }); assert.equal((await moiDe(b.cookie)).moi.id, a.corps.moi.id); assert.equal((await poster("reprendre", { jeton })).code, 404);
  await poster("oublier", {}, b.cookie); assert.equal((await moiDe(b.cookie)).moi, null); assert.equal((await moiDe(a.cookie)).moi.nom, "Zoé2", "l'autre appareil n'est pas touché");
});

test("admin : un seul mot de passe, choisi avec le code, et tout est fermé aux autres", async () => {
  const joueur = await poster("moi", { nom: "Curieux" }), admin = (cookie: string) => fetch(`${base}/api/admin`, { headers: { cookie } });
  assert.equal((await admin(joueur.cookie)).status, 403); assert.equal((await poster("admin/jeu", { action: "ajouter", url: "https://x.y/a/b" }, joueur.cookie)).code, 403); assert.equal((await poster("admin/entrer", { mdp: "motdepasse" })).code, 401);
  assert.equal((await poster("admin/choisir", { code: "non", mdp: "motdepasse" })).code, 403); assert.equal((await poster("admin/choisir", { code: "ouvre-toi", mdp: "court" })).code, 400); assert.equal((await poster("admin/choisir", { code: "ouvre-toi", mdp: "x".repeat(21) })).code, 400);
  const a = await poster("admin/choisir", { code: "ouvre-toi", mdp: "motdepasse" }); assert.equal(a.code, 200); assert.match(a.brut, /HttpOnly; SameSite=Strict/); assert.equal((await poster("admin/choisir", { code: "ouvre-toi", mdp: "motdepasse2" })).code, 403, "le code ne sert qu'une fois");
  assert.equal((await admin(a.cookie)).status, 200); const b = await poster("admin/entrer", { mdp: "motdepasse" }); assert.equal(b.code, 200); assert.equal((await moiDe(b.cookie)).admin, true);
  const c = await poster("admin/choisir", { mdp: "vingt-caracteres-ok!" }, a.cookie); assert.equal(c.code, 200); assert.equal((await admin(b.cookie)).status, 403, "changer le mot de passe ferme les autres sessions");
  await poster("admin/sortir", {}, c.cookie); assert.equal((await admin(c.cookie)).status, 403);
  let dernier = 0; for (let i = 0; i < 17; i++) dernier = (await poster("admin/entrer", { mdp: "faux" })).code; assert.equal(dernier, 429);
});

test("salons : chacun le sien, un pseudo en double, on n'est que dans un à la fois, le lien reste bon", async () => {
  const [un, deux] = [await salonNeuf(), await salonNeuf()]; assert.match(un, /^[A-Z]{4}$/); assert.notEqual(un, deux);
  assert.equal((await fetch(`${base}/api/salon?code=${un.toLowerCase()}`)).status, 200); assert.equal((await fetch(`${base}/api/salon?code=ZZZZZ`)).status, 404); assert.equal((await fetch(`${base}/s/${un}`)).status, 200);
  const [a, b, c] = [await Ami.neuf("Kevin", un), await Ami.neuf("kevin", un), await Ami.neuf("Léa", deux)];
  assert.equal(b.etat.moi.nom, "kevin 2"); await attendre(() => a.etat.gens.length === 2); assert.equal(c.etat.gens.length, 1); c.dire({ t: "geste", quoi: "salut" }); await attendre(() => c.recus.find((m) => m.t === "geste")); assert.ok(!a.recus.some((m) => m.t === "geste"));
  await poster("moi", { nom: "Kevin", look: { chapeau: "chef" } }, b.cookie); await attendre(() => a.etat.gens.some((g: any) => g.nom === "Kevin 2" && g.look.chapeau === "chef"));
  assert.equal((await moiDe(b.cookie)).salon, un); b.salon = deux; await b.venir(); await attendre(() => a.etat.gens.length === 1 && c.etat.gens.length === 2); assert.equal(b.etat.moi.nom, "Kevin");
  b.dire({ t: "partir" }); await attendre(() => c.etat.gens.length === 1); assert.equal((await moiDe(b.cookie)).salon, null);
  for (const x of [a, b, c]) x.tuer(); await attendre(() => !salle(un).presents.get(a.etat.moi.id)!.lignes.size); salle(un).battre(Date.now() + ATTENTE.salle + 1000); hub.salons.balayer(Date.now() + 3600_000); assert.ok(!hub.salons.ouverts.has(un), "vide, il se ferme");
  a.salon = un; await a.venir(); assert.equal(a.etat.salon, un); a.tuer();
});

test("grand écran : il montre le salon, et porte les jeux à un seul écran", async () => {
  const code = await salonNeuf(), a = await Ami.neuf("Gus", code), b = await Ami.neuf("Ida", code);
  a.dire({ t: "choisir", slug: "tele" }); await attendre(() => b.table); assert.match(a.table.blocage, /grand écran/); for (const x of [a, b]) x.dire({ t: "pret" }); await attendre(() => a.table.prets.length === 2); assert.equal(a.etat.partie, null);
  let e = await Ami.ecran(code); assert.equal(e.etat.moi, null); assert.equal(e.etat.gens.length, 2);
  await attendre(() => a.etat.partie && b.etat.partie && e.etat.partie, "l'écran allumé, ça part tout seul"); assert.deepEqual([a.etat.partie.role, b.etat.partie.role, e.etat.partie.role], ["manette", "manette", "ecran"]); const partie = e.etat.partie.id; assert.equal(a.etat.partie.id, partie);
  e.dire({ t: "session", partie, session: { s: 1 } }); e.dire({ t: "code", partie, code: "ECRAN" }); await attendre(() => b.etat.partie.code === "ECRAN");
  e.tuer(); await attendre(() => a.etat.ecrans === 0); e = await Ami.ecran(code); assert.equal(e.etat.partie.id, partie, "l'écran rechargé reprend le jeu"); e.dire({ t: "entrer" }); await attendre(() => e.fiche); assert.deepEqual(e.fiche.session, { s: 1 });
  e.dire({ t: "fini", partie, manche: 1, resultats: [{ id: b.id, score: 5 }, { id: a.id, score: 2 }] }); await attendre(() => a.table.bilan); assert.equal(((await (await fetch(`${base}/api/classement?salon=${code}`)).json()) as any)[0].nom, "Ida"); assert.deepEqual(await (await fetch(`${base}/api/classement?salon=${await salonNeuf()}`)).json(), []);
  e.dire({ t: "geste", quoi: "salut" }); e.dire({ t: "arreter" }); await attendre(() => !a.etat.partie && !e.etat.partie);
  await jouer("faux", [a, b]); assert.equal(a.etat.partie.role, "joueur"); assert.equal(e.etat.partie, null, "pour un jeu chacun son écran, le grand écran garde le salon");
  assert.ok(!a.recus.some((m) => m.t === "geste"), "un écran ne fait pas de gestes"); for (const x of [a, b, e]) x.tuer();
});

test("une partie : le créateur choisit, chacun dit « Prêt » une fois, tout le salon joue", async () => {
  const code = await salonNeuf(), a = await Ami.neuf("Ana", code), b = await Ami.neuf("Bob", code); assert.equal(b.etat.chef, a.id);
  b.dire({ t: "pret" }); b.dire({ t: "choisir", slug: "faux" }); await b.refus(/maître du salon qui choisit/); assert.equal(b.table, null);
  a.dire({ t: "choisir", slug: "faux" }); await attendre(() => b.table); assert.equal(a.table.options.robots, "1");
  b.dire({ t: "option", id: "robots", valeur: "0" }); await b.refus(/réglages/); a.dire({ t: "option", id: "robots", valeur: "0" }); a.dire({ t: "option", id: "robots", valeur: "99" });
  b.dire({ t: "pret" }); b.dire({ t: "pret" }); await attendre(() => a.table.prets.length === 1); assert.deepEqual(a.table.prets, [b.id], "un deuxième clic ne change rien"); assert.equal(b.etat.partie, null, "on attend tout le monde");
  a.dire({ t: "pret" }); await attendre(() => a.etat.partie && b.etat.partie); assert.equal(a.etat.partie.id, b.etat.partie.id); assert.equal(a.etat.partie.options.robots, "0"); assert.ok(a.etat.partie.hote && !b.etat.partie.hote);
  const partie = a.etat.partie.id; a.dire({ t: "code", partie, code: "K7X2" }); await attendre(() => b.etat.partie.code === "K7X2"); b.dire({ t: "code", partie, code: "PIRATE" });
  const c = await Ami.neuf("Cléo", code); await attendre(() => c.etat.partie, "arrivée en cours, elle joue tout de suite"); assert.equal(c.etat.partie.code, "K7X2"); assert.equal(c.etat.partie.joueurs.length, 3);
  for (const x of [a, b, c]) x.dire({ t: "fini", partie, manche: 1, resultats: [{ nom: "Bob", score: 9 }, { nom: "ana", score: 4 }, { nom: "Robot", score: 99 }, { nom: "Cléo", score: 1 }] });
  await attendre(() => a.table.bilan); assert.deepEqual(a.table.bilan.liste.map((r: any) => `${r.rang}${r.nom}`), ["1Bob", "2Ana", "3Cléo"]);
  const points = (n: string) => (hub.base.classement(code) as any[]).find((x) => x.nom === n); assert.deepEqual([points("Bob").points, points("Bob").parties, points("Bob").victoires], [2, 1, 1], "annoncé trois fois, compté une fois");
  a.dire({ t: "fini", partie, manche: 2, resultats: [{ nom: "Ana", score: 1 }, { nom: "Bob", score: 0 }] }); await attendre(() => points("Ana").parties === 2);
  // Seul le créateur quitte le jeu. On revient au salon du jeu, et on attend de nouveau tout le monde.
  for (const t of ["arreter", "salle"]) b.dire({ t }); await b.refus(/arrêter le jeu/); await b.refus(/changer de jeu/); assert.ok(b.etat.partie);
  a.dire({ t: "arreter" }); await attendre(() => [a, b, c].every((x) => !x.etat.partie)); assert.equal(c.table.slug, "faux"); assert.ok(c.table.bilan); assert.deepEqual(c.table.prets, []);
  a.dire({ t: "pret" }); b.dire({ t: "pret" }); await attendre(() => c.table.prets.length === 2); assert.equal(a.etat.partie, null); c.dire({ t: "pret" }); await attendre(() => [a, b, c].every((x) => x.etat.partie)); assert.notEqual(a.etat.partie.id, partie);
  a.dire({ t: "salle" }); await attendre(() => [a, b, c].every((x) => !x.etat.partie && !x.table), "tous au salon général");
  for (const x of [a, b, c]) x.tuer();
});

test("Alt+F4 : la place attend, et on la retrouve depuis un autre appareil", async () => {
  const code = await salonNeuf(), a = await Ami.neuf("Dan", code), b = await Ami.neuf("Eva", code), partie = await jouer("faux", [a, b]);
  a.dire({ t: "code", partie, code: "ABCD" }); a.dire({ t: "session", partie, session: { siege: "secret-de-dan" } }); await attendre(() => b.etat.partie.code);
  a.tuer(); await attendre(() => b.table.places.some((p: any) => !p.la)); await attendre(() => b.etat.chef === b.id, "quelqu'un remplace le créateur absent"); salle(code).battre(Date.now() + ATTENTE.salle + 1000); assert.ok(salle(code).presents.has(a.id), "en partie, la place attend plus longtemps");
  const { jeton } = (await poster("lien", {}, a.cookie)).corps, repris = await poster("reprendre", { jeton }), ailleurs = new Ami("Dan", code); assert.equal(repris.corps.salon, code); ailleurs.cookie = repris.cookie; await ailleurs.venir();
  assert.equal(ailleurs.etat.chef, a.id, "il redevient celui qui choisit"); assert.equal(ailleurs.etat.partie.id, partie); ailleurs.dire({ t: "entrer" }); await attendre(() => ailleurs.fiche); assert.deepEqual(ailleurs.fiche.session, { siege: "secret-de-dan" }); assert.equal(ailleurs.fiche.partie.code, "ABCD");
  assert.ok(!JSON.stringify(b.recus).includes("secret-de-dan"), "personne d'autre ne voit sa session");
  // Deuxième onglet : le premier est prévenu et lâche la main, la partie continue.
  const deux = new Ami("Dan", code); deux.cookie = ailleurs.cookie; await deux.venir(); await attendre(() => ailleurs.ferme === 4001); assert.equal(deux.etat.partie.id, partie); assert.ok(deux.table.places.every((p: any) => p.la));
  // Le créateur s'en va pour de bon : quelqu'un d'autre prend le relais.
  deux.dire({ t: "partir" }); await attendre(() => b.etat.partie.hote && b.etat.chef === b.id);
  b.tuer(); await attendre(() => !salle(code).presents.get(b.id)!.lignes.size); salle(code).battre(Date.now() + ATTENTE.partie + 1000); assert.ok(!salle(code).presents.size); salle(code).battre(); assert.equal(salle(code).table, null, "vide, on repart de zéro");
  // Le même lien un autre jour : c'est toujours son salon, même s'il arrive en deuxième.
  await b.venir(); assert.equal(b.etat.chef, b.id); const retour = new Ami("Dan", code); retour.cookie = deux.cookie; await retour.venir(); await attendre(() => b.etat.chef === a.id); for (const x of [b, retour]) x.tuer();
});

test("salon du jeu : trop de monde, un absent, partie fermée en cours, créateur parti avant d'ouvrir, jeu mis à jour", async () => {
  const code = await salonNeuf(), l: Ami[] = []; for (const n of ["F1", "F2", "F3"]) l.push(await Ami.neuf(n, code)); const [a, b, c] = l;
  a.dire({ t: "choisir", slug: "faux" }); await attendre(() => c.table); for (const x of [a, b]) x.dire({ t: "pret" }); await attendre(() => a.table.prets.length === 2);
  // Une page qui se recharge ne fait pas partir les autres sans elle ; après un moment, on ne l'attend plus.
  c.tuer(); await attendre(() => a.etat.gens.some((g: any) => !g.la)); await new Promise((ok) => setTimeout(ok, 80)); assert.equal(a.etat.partie, null); salle(code).battre(Date.now() + ATTENTE.salle + 1000); await attendre(() => a.etat.partie && b.etat.partie);
  // Avant d'avoir ouvert la partie, l'hôte disparaît : elle se rouvre toute seule avec un autre.
  const avant = b.etat.partie.id; a.dire({ t: "partir" }); await attendre(() => b.etat.partie && b.etat.partie.id !== avant); assert.equal(b.etat.chef, b.id); assert.ok(b.etat.partie.hote); b.dire({ t: "arreter" }); await attendre(() => !b.etat.partie);
  await a.venir(); await c.venir(); const d = await Ami.neuf("F4", code); await attendre(() => a.etat.gens.length === 4); assert.match(a.table.blocage, /3 au maximum/); 
  d.dire({ t: "partir" }); await attendre(() => a.etat.gens.length === 3); await jouer("faux", [a, b, c]); hub.salons.vider("faux"); await attendre(() => !c.etat.partie && c.table);
  await jouer("tardif", [a, b, c]); await d.venir(); assert.match(d.table.fermee, /en cours/); assert.equal(d.etat.partie, null);
  a.dire({ t: "fermee", partie: a.etat.partie.id, v: false }); await attendre(() => d.etat.partie, "le jeu rouvre : il entre tout seul");
  d.dire({ t: "n'importe quoi" }); d.ws.send("pas du json"); d.ws.send("null"); d.dire({ t: "chat", texte: "plus de chat" }); await d.refus(/inconnue/); for (const x of [...l, d]) x.tuer();
});

test("commencer sans tout le monde : l'hôte n'attend pas un absent, qui peut encore rejoindre", async () => {
  const code = await salonNeuf(), l: Ami[] = []; for (const n of ["G1", "G2", "G3", "G4"]) l.push(await Ami.neuf(n, code)); const [a, b, c, d] = l;
  a.dire({ t: "choisir", slug: "faux" }); await attendre(() => d.table); for (const x of [a, b]) x.dire({ t: "pret" }); await attendre(() => a.table.prets.length === 2); assert.match(a.table.blocage, /3 au maximum/);
  b.dire({ t: "commencer" }); await b.refus(/maître/); a.dire({ t: "commencer" }); await attendre(() => a.etat.partie && b.etat.partie); assert.equal(a.etat.partie.joueurs.length, 2);
  await new Promise((ok) => setTimeout(ok, 80)); assert.equal(c.etat.partie, null, "la page oubliée reste dehors"); c.dire({ t: "pret" }); await attendre(() => c.etat.partie, "il revient et clique"); d.dire({ t: "pret" }); await attendre(() => d.table.fermee); assert.equal(d.etat.partie, null);
  a.dire({ t: "arreter" }); await attendre(() => !a.etat.partie); a.dire({ t: "choisir", slug: "tardif" }); await attendre(() => a.table.slug === "tardif"); a.dire({ t: "commencer" }); await attendre(() => a.etat.partie, "sans avoir dit prêt lui-même"); assert.equal(a.etat.partie.joueurs.length, 1); assert.equal(b.etat.partie, null); for (const x of l) x.tuer();
});

test("l'hôte s'en va : la partie continue avec un nouvel hôte, une page rechargée n'y change rien", async () => {
  const code = await salonNeuf(), l: Ami[] = []; for (const n of ["H1", "H2", "H3"]) l.push(await Ami.neuf(n, code)); const [a, b, c] = l, partie = await jouer("faux", l);
  a.dire({ t: "code", partie, code: "OUVERT" }); await attendre(() => b.etat.partie.code); a.tuer(); await attendre(() => b.table.places.some((p: any) => !p.la)); assert.equal(b.etat.chef, a.id, "il recharge peut-être sa page");
  await a.venir(); assert.equal(a.etat.chef, a.id); a.tuer(); await attendre(() => !b.etat.gens[0].la); await new Promise((ok) => setTimeout(ok, 90)); salle(code).battre(); await attendre(() => c.etat.chef === b.id && b.etat.partie.hote); assert.equal(c.etat.partie.id, partie, "la même partie continue"); assert.equal(c.etat.partie.code, "OUVERT");
  b.dire({ t: "partir" }); await attendre(() => c.etat.chef === c.id && c.etat.partie.hote); assert.equal(c.etat.partie.id, partie); c.dire({ t: "arreter" }); await attendre(() => !c.etat.partie); for (const x of l) x.tuer();
});

test("maître du salon : on vote, plus de la moitié et ça passe ; il donne sa place, et sort quelqu'un", async () => {
  const code = await salonNeuf(), l: Ami[] = []; for (const n of ["M1", "M2", "M3", "M4"]) l.push(await Ami.neuf(n, code)); const [a, b, c, d] = l, idD = d.id; await attendre(() => a.etat.gens.length === 4);
  b.dire({ t: "proposer", qui: c.id }); await attendre(() => a.etat.vote); assert.deepEqual([a.etat.vote.faut, a.etat.vote.oui], [3, [b.id]]); c.dire({ t: "proposer", qui: b.id }); await c.refus(/déjà en cours/);
  a.dire({ t: "voter", oui: false }); a.dire({ t: "voter", oui: true }); c.dire({ t: "voter", oui: true }); await attendre(() => a.etat.vote.oui.length === 2); assert.equal(a.etat.chef, a.id, "la moitié ne suffit pas"); d.dire({ t: "voter", oui: true }); await attendre(() => l.every((x) => x.etat.chef === c.id && !x.etat.vote));
  a.tuer(); await a.venir(); assert.equal(a.etat.chef, c.id, "le créateur qui revient ne reprend pas la place");
  a.dire({ t: "proposer", qui: a.id }); await attendre(() => c.etat.vote); for (const x of [b, c]) x.dire({ t: "voter", oui: false }); await attendre(() => a.recus.some((m) => m.t === "avis" && /M3 reste/.test(m.texte)) && !c.etat.vote, "deux non sur quatre : ça ne peut plus passer"); a.dire({ t: "proposer", qui: a.id }); await a.refus(/secondes/);
  b.dire({ t: "nommer", qui: b.id }); await b.refus(/donner sa place/); c.dire({ t: "nommer", qui: b.id }); await attendre(() => a.etat.chef === b.id);
  c.dire({ t: "sortir", qui: idD }); await c.refus(/sortir quelqu'un/); b.dire({ t: "sortir", qui: idD }); await attendre(() => a.etat.gens.length === 3 && d.recus.some((m) => m.t === "dehors" && m.par === "M2" && !m.bloque)); await d.venir(); await attendre(() => a.etat.gens.length === 4, "il peut revenir");
  b.dire({ t: "sortir", qui: idD, bloquer: true }); await attendre(() => b.etat.bloques.length === 1); assert.deepEqual(a.etat.bloques, []); d.ferme = 0; void d.venir().catch(() => {}); await attendre(() => d.ferme === 4003); assert.equal(a.etat.gens.length, 3);
  b.dire({ t: "debloquer", qui: idD }); await attendre(() => !b.etat.bloques.length); await d.venir(); await attendre(() => a.etat.gens.length === 4);
  // Un vote sans réponse s'arrête tout seul.
  d.dire({ t: "proposer", qui: d.id }); await attendre(() => a.etat.vote); salle(code).vote!.fin = 0; salle(code).battre(); await attendre(() => !a.etat.vote); assert.equal(a.etat.chef, b.id); for (const x of l) x.tuer();
});

test("envies, et celui qui regarde : un joueur de trop ne bloque plus personne", async () => {
  const code = await salonNeuf(), l: Ami[] = []; for (const n of ["E1", "E2", "E3", "E4"]) l.push(await Ami.neuf(n, code)); const [a, b, c, d] = l, envie = (x: Ami) => a.etat.gens.find((g: any) => g.id === x.id).envie;
  b.dire({ t: "envie", slug: "faux" }); c.dire({ t: "envie", slug: "pas un jeu" }); await attendre(() => envie(b) === "faux"); assert.equal(envie(c), null); b.dire({ t: "envie", slug: "faux" }); await attendre(() => envie(b) === null); b.dire({ t: "envie", slug: "faux" });
  b.dire({ t: "regarder", slug: "tardif" }); a.dire({ t: "regarder", slug: "faux" }); await attendre(() => b.etat.regarde === "faux");
  a.dire({ t: "choisir", slug: "faux" }); await attendre(() => d.table); for (const x of l) x.dire({ t: "pret" }); await attendre(() => a.table.prets.length === 4); assert.equal(a.etat.partie, null); assert.match(a.table.blocage, /Quelqu'un doit regarder/);
  // Même le maître du salon peut regarder : un autre ouvre la partie.
  a.dire({ t: "passer" }); await attendre(() => [b, c, d].every((x) => x.etat.partie)); assert.equal(a.etat.partie, null); assert.ok(b.etat.partie.hote); assert.equal(envie(b), null, "on joue : les envies repartent de zéro");
  await new Promise((ok) => setTimeout(ok, 80)); assert.equal(a.etat.partie, null); a.dire({ t: "choisir", slug: "tardif" }); await attendre(() => [a, b, c, d].every((x) => !x.etat.partie && x.table.slug === "tardif"), "changer de jeu en pleine partie emmène tout le monde"); assert.deepEqual(a.table.passe, []); for (const x of l) x.tuer();
});

test("relais : cadre isolé, page complétée, session jamais transmise", async () => {
  const lire = (u: string, headers: Record<string, string> = {}) => fetch(base + u, { redirect: "manual", headers: { cookie: "hub=secret-secret-secret-secret", ...headers } });
  const p = await lire("/g/faux/", { accept: "text/html" }), t = await p.text(); assert.match(t, /<head><script src="\/cadre.js"><\/script><script src="\/jeux\/faux\/pont.js"><\/script><script type="importmap">.*<\/script><title>é</); assert.match(t, /<script src="\/g\/faux\/a.js">.*<img src="\/\/cdn\/b.png"><img src="c.png">/);
  assert.equal(await (await lire("/g/faux/s.css")).text(), 'a{b:url(/g/faux/x.png) url("//y") url(z)}'); assert.match(p.headers.get("content-security-policy")!, /^sandbox (?!.*allow-same-origin)/); assert.equal(vus.at(-1)!.headers.cookie, undefined);
  const x = await lire("/g/faux/x.js"); assert.equal(x.headers.get("set-cookie"), null); assert.equal(x.headers.get("x-frame-options"), null); assert.match(x.headers.get("content-security-policy")!, /^sandbox/);
  assert.equal((await lire("/g/faux/saut")).headers.get("location"), "/g/faux/ailleurs"); assert.equal((await lire("/g/faux/", { "sec-fetch-dest": "document" })).headers.get("location"), "/"); assert.equal((await lire("/g/inconnu/")).status, 404);
  assert.equal((await lire("/jeux/faux/pont.js")).status, 200); assert.equal((await lire("/jeux/faux/secret.txt")).status, 404); assert.equal((await lire("/jeux/faux/jeu.json")).status, 404);
  const ws = (origin: string) => new Promise<string>((ok) => { const s = new WebSocket(`${base.replace("http", "ws")}/g/faux/ws`, { headers: { origin, cookie: "hub=secret-secret-secret-secret" } }); s.on("open", () => s.send("a")); s.on("message", (m) => { ok(String(m)); s.close(); }); s.on("error", () => ok("refusé")); });
  assert.equal(await ws("null"), "echo a"); assert.equal(vus.at(-1)!.headers.origin, base); assert.equal(vus.at(-1)!.headers.cookie, undefined); assert.equal(await ws("https://ailleurs.example"), "refusé");
  const direct = await new Promise((ok) => { const s = new WebSocket(`${base.replace("http", "ws")}/temps-reel?ecran=AAAA`, { headers: { origin: "null" } }); s.on("open", () => ok("ouvert")); s.on("error", () => ok("refusé")); }); assert.equal(direct, "refusé");
});

test("résultats et adresses Git", () => {
  const j = [{ id: "a", nom: "A" }, { id: "b", nom: "B" }]; assert.deepEqual(lireResultats([{ id: "b" }, { id: "a" }], j).map((r) => r.id + r.rang), ["b1", "a2"]); assert.deepEqual(lireResultats([{ id: "a", score: 3 }, { nom: "b", score: 3 }], j).map((r) => r.rang), [1, 1]); assert.deepEqual(lireResultats("x", j), []); assert.deepEqual(lireResultats([null, { id: "z" }], j), []);
  assert.deepEqual(lireAdresse("https://github.com/Moi/Mon_Jeu/tree/main"), { git: "https://github.com/Moi/Mon_Jeu.git", slug: "mon-jeu", branche: "main", sous: "" });
  assert.equal(lireAdresse("git@github.com:Moi/Mon-Jeu.git").git, "https://github.com/Moi/Mon-Jeu.git");
  assert.deepEqual(lireAdresse("https://github.com/Moi/hub/tree/main/jeux/modele-ecran"), { git: "https://github.com/Moi/hub.git", slug: "modele-ecran", branche: "main", sous: "jeux/modele-ecran" }); assert.equal(lireAdresse("https://git.moi.ch/a/b/c.git").git, "https://git.moi.ch/a/b/c.git");
  for (const non of ["git@ailleurs.ch:a/b.git", "git@github.com:-x", "file:///etc/passwd", "ext::sh -c id", "https://a:b@github.com/a/b", "http://github.com/a/b", "--upload-pack=x", "https://github.com/a", "https://github.com/a/b/tree/--x/y", "https://github.com/a/b/tree/main/..%2Fz", ""]) assert.throws(() => lireAdresse(non), non);
});
