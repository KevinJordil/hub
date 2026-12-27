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
  get table() { return this.etat.tables.find((t: any) => t.places.some((p: any) => p.id === this.etat.moi.id)); }
  /** Alt+F4 : la connexion meurt sans un mot. */
  tuer() { this.ws.terminate(); }
}
async function attendre<T>(f: () => T, quoi = f.toString()): Promise<T> { for (let i = 0; i < 200; i++) { const v = f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error(`Jamais arrivé : ${quoi}`); }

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
  assert.equal((await poster("admin/choisir", { code: "non", mdp: "motdepasse" })).code, 403); assert.equal((await poster("admin/choisir", { code: "ouvre-toi", mdp: "court" })).code, 400);
  const a = await poster("admin/choisir", { code: "ouvre-toi", mdp: "motdepasse" }); assert.equal(a.code, 200); assert.match(a.brut, /HttpOnly; SameSite=Strict/); assert.equal((await poster("admin/choisir", { code: "ouvre-toi", mdp: "motdepasse2" })).code, 403, "le code ne sert qu'une fois");
  assert.equal((await admin(a.cookie)).status, 200); const b = await poster("admin/entrer", { mdp: "motdepasse" }); assert.equal(b.code, 200); assert.equal((await moiDe(b.cookie)).admin, true);
  const c = await poster("admin/choisir", { mdp: "autre-mot" }, a.cookie); assert.equal(c.code, 200); assert.equal((await admin(b.cookie)).status, 403, "changer le mot de passe ferme les autres sessions");
  await poster("admin/sortir", {}, c.cookie); assert.equal((await admin(c.cookie)).status, 403);
  let dernier = 0; for (let i = 0; i < 17; i++) dernier = (await poster("admin/entrer", { mdp: "faux" })).code; assert.equal(dernier, 429);
});

test("salons : chacun le sien, un pseudo en double, on n'est que dans un à la fois, le lien reste bon", async () => {
  const [un, deux] = [await salonNeuf(), await salonNeuf()]; assert.match(un, /^[A-Z]{4}$/); assert.notEqual(un, deux);
  assert.equal((await fetch(`${base}/api/salon?code=${un.toLowerCase()}`)).status, 200); assert.equal((await fetch(`${base}/api/salon?code=ZZZZZ`)).status, 404); assert.equal((await fetch(`${base}/s/${un}`)).status, 200);
  const [a, b, c] = [await Ami.neuf("Kevin", un), await Ami.neuf("kevin", un), await Ami.neuf("Léa", deux)];
  assert.equal(b.etat.moi.nom, "kevin 2"); await attendre(() => a.etat.gens.length === 2); assert.equal(c.etat.gens.length, 1); c.dire({ t: "chat", texte: "psst" }); await attendre(() => c.recus.find((m) => m.mot?.texte === "psst")); assert.ok(!a.recus.some((m) => m.mot?.texte === "psst"));
  await poster("moi", { nom: "Kevin", look: { chapeau: "chef" } }, b.cookie); await attendre(() => a.etat.gens.some((g: any) => g.nom === "Kevin 2" && g.look.chapeau === "chef"));
  assert.equal((await moiDe(b.cookie)).salon, un); b.salon = deux; await b.venir(); await attendre(() => a.etat.gens.length === 1 && c.etat.gens.length === 2); assert.equal(b.etat.moi.nom, "Kevin");
  b.dire({ t: "partir" }); await attendre(() => c.etat.gens.length === 1); assert.equal((await moiDe(b.cookie)).salon, null);
  for (const x of [a, b, c]) x.tuer(); await attendre(() => !salle(un).presents.get(a.etat.moi.id)!.lignes.size); salle(un).battre(Date.now() + ATTENTE.salle + 1000); hub.salons.balayer(Date.now() + 3600_000); assert.ok(!hub.salons.ouverts.has(un), "vide, il se ferme");
  a.salon = un; await a.venir(); assert.equal(a.etat.salon, un); a.tuer();
});

test("grand écran : il montre le salon, et porte les jeux à un seul écran", async () => {
  const code = await salonNeuf(), a = await Ami.neuf("Gus", code), b = await Ami.neuf("Ida", code);
  a.dire({ t: "ouvrir", slug: "tele" }); await attendre(() => a.table); assert.match(a.table.blocage, /grand écran/); b.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => b.table);
  let e = await Ami.ecran(code); assert.equal(e.etat.moi, null); assert.equal(e.etat.gens.length, 2); await attendre(() => !a.table.blocage); a.dire({ t: "lancer" });
  await attendre(() => a.etat.partie && b.etat.partie && e.etat.partie); assert.deepEqual([a.etat.partie.role, b.etat.partie.role, e.etat.partie.role], ["manette", "manette", "ecran"]); const partie = e.etat.partie.id; assert.equal(a.etat.partie.id, partie);
  e.dire({ t: "session", partie, session: { s: 1 } }); e.dire({ t: "code", partie, code: "ECRAN" }); await attendre(() => b.etat.partie.code === "ECRAN");
  e.tuer(); await attendre(() => a.etat.ecrans === 0); e = await Ami.ecran(code); assert.equal(e.etat.partie.id, partie, "l'écran rechargé reprend le jeu"); e.dire({ t: "entrer" }); await attendre(() => e.fiche); assert.deepEqual(e.fiche.session, { s: 1 });
  e.dire({ t: "fini", partie, manche: 1, resultats: [{ id: b.etat.moi.id, score: 5 }, { id: a.etat.moi.id, score: 2 }] }); await attendre(() => a.table.bilan); assert.equal(((await (await fetch(`${base}/api/classement?salon=${code}`)).json()) as any)[0].nom, "Ida"); assert.deepEqual(await (await fetch(`${base}/api/classement?salon=${await salonNeuf()}`)).json(), []);
  e.dire({ t: "chat", texte: "un écran ne parle pas" }); e.dire({ t: "arreter" }); await attendre(() => !a.etat.partie && !e.etat.partie);
  a.dire({ t: "quitter" }); await attendre(() => !a.table); a.dire({ t: "ouvrir", slug: "faux" }); await attendre(() => a.table && !a.table.blocage); a.dire({ t: "lancer" }); await attendre(() => a.etat.partie); assert.equal(a.etat.partie.role, "joueur"); assert.equal(e.etat.partie, null, "pour un jeu chacun son écran, le grand écran garde le salon");
  assert.ok(!a.recus.some((m) => m.mot)); for (const x of [a, b, e]) x.tuer();
});

test("une partie complète : table, lancement, code, arrivée en cours, résultat, retour", async () => {
  const code = await salonNeuf(), [a, b, c] = await Promise.all(["Ana", "Bob", "Cléo"].map((n) => Ami.neuf(n, code)));
  a.dire({ t: "ouvrir", slug: "faux" }); await attendre(() => a.table && b.etat.tables.length); assert.equal(a.table.options.robots, "1");
  b.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => b.table?.places.length === 2);
  b.dire({ t: "lancer" }); await attendre(() => b.recus.find((m) => m.t === "erreur" && /hôte/.test(m.texte)));
  a.dire({ t: "option", id: "robots", valeur: "0" }); a.dire({ t: "option", id: "robots", valeur: "99" }); a.dire({ t: "lancer" });
  await attendre(() => a.etat.partie && b.etat.partie); assert.equal(a.etat.partie.id, b.etat.partie.id); assert.equal(a.etat.partie.options.robots, "0"); assert.ok(a.etat.partie.hote && !b.etat.partie.hote); assert.equal(c.etat.partie, null);
  const partie = a.etat.partie.id; a.dire({ t: "code", partie, code: "K7X2" }); await attendre(() => b.etat.partie.code === "K7X2");
  b.dire({ t: "code", partie, code: "PIRATE" }); c.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => c.etat.partie); assert.equal(c.etat.partie.code, "K7X2"); assert.equal(c.etat.partie.joueurs.length, 3);
  for (const x of [a, b, c]) x.dire({ t: "fini", partie, manche: 1, resultats: [{ nom: "Bob", score: 9 }, { nom: "ana", score: 4 }, { nom: "Robot", score: 99 }, { nom: "Cléo", score: 1 }] });
  await attendre(() => a.table.bilan); assert.deepEqual(a.table.bilan.liste.map((r: any) => `${r.rang}${r.nom}`), ["1Bob", "2Ana", "3Cléo"]);
  const points = (n: string) => (hub.base.classement(code) as any[]).find((x) => x.nom === n); assert.deepEqual([points("Bob").points, points("Bob").parties, points("Bob").victoires], [2, 1, 1], "annoncé trois fois, compté une fois");
  a.dire({ t: "fini", partie, manche: 2, resultats: [{ nom: "Ana", score: 1 }, { nom: "Bob", score: 0 }] }); await attendre(() => points("Ana").parties === 2);
  a.dire({ t: "salle" }); await attendre(() => !a.etat.partie); assert.ok(a.table.enJeu); a.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => a.etat.partie?.id === partie);
  a.dire({ t: "arreter" }); await attendre(() => !a.etat.partie && !b.etat.partie && !c.etat.partie); assert.equal(a.table.places.length, 3);
  for (const x of [a, b, c]) x.tuer();
});

test("Alt+F4 : la place attend, et on la retrouve depuis un autre appareil", async () => {
  const code = await salonNeuf(), [a, b] = await Promise.all(["Dan", "Eva"].map((n) => Ami.neuf(n, code)));
  a.dire({ t: "ouvrir", slug: "faux" }); await attendre(() => a.table); b.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => a.table.places.length === 2); a.dire({ t: "lancer" }); await attendre(() => a.etat.partie && b.etat.partie);
  const partie = a.etat.partie.id; a.dire({ t: "code", partie, code: "ABCD" }); a.dire({ t: "session", partie, session: { siege: "secret-de-dan" } }); await attendre(() => b.etat.partie.code);
  a.tuer(); await attendre(() => b.table.places.some((p: any) => !p.la)); salle(code).battre(Date.now() + ATTENTE.table + 1000); assert.ok(salle(code).presents.has(a.etat.moi.id), "en partie, la place attend plus longtemps");
  const { jeton } = (await poster("lien", {}, a.cookie)).corps, repris = await poster("reprendre", { jeton }), ailleurs = new Ami("Dan", code); assert.equal(repris.corps.salon, code); ailleurs.cookie = repris.cookie; await ailleurs.venir();
  assert.equal(ailleurs.etat.partie.id, partie); ailleurs.dire({ t: "entrer" }); await attendre(() => ailleurs.fiche); assert.deepEqual(ailleurs.fiche.session, { siege: "secret-de-dan" }); assert.equal(ailleurs.fiche.partie.code, "ABCD");
  assert.ok(!JSON.stringify(b.recus).includes("secret-de-dan"), "personne d'autre ne voit sa session");
  // Deuxième onglet : le premier est prévenu et lâche la main, la partie continue.
  const deux = new Ami("Dan", code); deux.cookie = ailleurs.cookie; await deux.venir(); await attendre(() => ailleurs.ferme === 4001); assert.equal(deux.etat.partie.id, partie); assert.ok(deux.table.places.every((p: any) => p.la));
  // L'hôte s'en va pour de bon : quelqu'un d'autre prend le relais.
  deux.dire({ t: "quitter" }); await attendre(() => b.etat.partie.hote); b.dire({ t: "quitter" }); await attendre(() => !b.etat.tables.length);
  b.tuer(); await attendre(() => !salle(code).presents.get(b.etat.moi.id)!.lignes.size); salle(code).battre(Date.now() + ATTENTE.salle + 1000); assert.ok(!salle(code).presents.has(b.etat.moi.id)); deux.tuer();
});

test("tables : complète, fermée en cours, hôte parti avant d'ouvrir, jeu mis à jour", async () => {
  const code = await salonNeuf(), l = await Promise.all(["F1", "F2", "F3", "F4"].map((n) => Ami.neuf(n, code))), [a, b, c, d] = l;
  a.dire({ t: "ouvrir", slug: "faux" }); await attendre(() => a.table); for (const x of [b, c]) x.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => a.table.places.length === 3);
  d.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => d.recus.find((m) => m.t === "erreur" && /complète/.test(m.texte)));
  a.dire({ t: "lancer" }); await attendre(() => b.etat.partie); a.dire({ t: "quitter" }); await attendre(() => b.table && !b.etat.partie); assert.equal(b.table.hote, b.etat.moi.id, "personne ne reste bloqué devant une partie jamais ouverte");
  b.dire({ t: "lancer" }); await attendre(() => c.etat.partie); hub.salons.vider("faux"); await attendre(() => !c.etat.partie && c.table);
  d.dire({ t: "ouvrir", slug: "tardif" }); await attendre(() => d.table); d.dire({ t: "lancer" }); await attendre(() => d.etat.partie); a.dire({ t: "rejoindre", table: d.table.id }); await attendre(() => a.recus.find((m) => m.t === "erreur" && /en cours/.test(m.texte)));
  d.dire({ t: "n'importe quoi" }); d.ws.send("pas du json"); d.ws.send("null"); d.dire({ t: "chat", texte: " coucou " }); await attendre(() => a.recus.find((m) => m.t === "chat" && m.mot?.texte === "coucou")); for (const x of l) x.tuer();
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
