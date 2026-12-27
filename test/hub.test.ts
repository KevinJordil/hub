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
  for (const [slug, f] of Object.entries({ faux: { nom: "Faux", joueurs: { min: 1, max: 3 }, options: [{ id: "robots", choix: ["0", "1"], defaut: "1" }] }, fermé: {}, tardif: { nom: "Tardif", enCours: false } })) {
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
  hub = await demarrer({ port: 0, jeux: join(dossier, "jeux"), base: join(dossier, "hub.db"), adresses: { faux: url, tardif: url }, codeAdmin: "ouvre-toi" });
  base = `http://localhost:${hub.port}`;
});
after(() => { hub.arreter(); jeu.close(); jeu.closeAllConnections(); rmSync(dossier, { recursive: true, force: true }); });

const poster = async (chemin: string, corps: unknown, cookie = "", origin = base) => { const r = await fetch(`${base}/api/${chemin}`, { method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(corps) }); return { code: r.status, corps: (await r.json()) as any, cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "", brut: r.headers.get("set-cookie") ?? "" }; };
class Ami {
  nom: string; cookie = ""; etat: any = null; fiche: any = null; recus: any[] = []; ws!: WebSocket; ferme = 0;
  constructor(nom: string) { this.nom = nom; }
  static async neuf(nom: string) { const a = new Ami(nom), r = await poster("inscrire", { nom, mdp: "motdepasse" }); assert.equal(r.code, 200, r.corps.erreur); a.cookie = r.cookie; await a.venir(); return a; }
  async venir() { this.etat = null; const ws = (this.ws = new WebSocket(`${base.replace("http", "ws")}/temps-reel`, { headers: { cookie: this.cookie, origin: base } })); ws.on("message", (d) => { const m = JSON.parse(String(d)); this.recus.push(m); if (m.t === "salle") this.etat = m; if (m.t === "fiche") this.fiche = m; }); ws.on("close", (c) => (this.ferme = c)); await attendre(() => this.etat); }
  dire(m: unknown) { this.ws.send(JSON.stringify(m)); }
  get table() { return this.etat.tables.find((t: any) => t.places.some((p: any) => p.id === this.etat.moi.id)); }
  /** Alt+F4 : la connexion meurt sans un mot. */
  tuer() { this.ws.terminate(); }
}
async function attendre<T>(f: () => T, quoi = f.toString()): Promise<T> { for (let i = 0; i < 200; i++) { const v = f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error(`Jamais arrivé : ${quoi}`); }

test("comptes : inscription, doublon, connexion, session, freins", async () => {
  const a = await poster("inscrire", { nom: "Zoé", mdp: "motdepasse" }); assert.equal(a.code, 200); assert.match(a.brut, /HttpOnly; SameSite=Lax/);
  assert.equal((await poster("inscrire", { nom: "zoé", mdp: "motdepasse" })).code, 409); assert.equal((await poster("inscrire", { nom: "Tom", mdp: "abc" })).code, 400);
  assert.equal((await poster("entrer", { nom: "Zoé", mdp: "faux" })).code, 401); assert.equal((await poster("entrer", { nom: "ZOÉ", mdp: "motdepasse" })).code, 200);
  assert.equal((await poster("entrer", { nom: "Zoé", mdp: "motdepasse" }, "", "https://ailleurs.example")).code, 403); assert.equal((await poster("entrer", { nom: "Zoé", mdp: "motdepasse" }, "", "null")).code, 403);
  const moi: any = await (await fetch(`${base}/api/moi`, { headers: { cookie: a.cookie } })).json(); assert.equal(moi.moi.nom, "Zoé");
  await poster("sortir", {}, a.cookie); assert.equal(((await (await fetch(`${base}/api/moi`, { headers: { cookie: a.cookie } })).json()) as any).moi, null);
  let dernier = 0; for (let i = 0; i < 14; i++) dernier = (await poster("entrer", { nom: "Inconnu", mdp: "xxxxxx" })).code; assert.equal(dernier, 429);
});

test("admin : le code ne sert qu'une fois, et tout est fermé aux autres", async () => {
  const a = await poster("inscrire", { nom: "Chef", mdp: "motdepasse" }), b = await poster("inscrire", { nom: "Autre", mdp: "motdepasse" });
  assert.equal((await fetch(`${base}/api/admin`, { headers: { cookie: b.cookie } })).status, 403); assert.equal((await poster("admin/jeu", { action: "ajouter", url: "https://x.y/a/b" }, b.cookie)).code, 403);
  assert.equal((await poster("admin", { code: "non" }, b.cookie)).code, 403); assert.equal((await poster("admin", { code: "ouvre-toi" }, a.cookie)).code, 200); assert.equal((await poster("admin", { code: "ouvre-toi" }, b.cookie)).code, 403);
  const vue: any = await (await fetch(`${base}/api/admin`, { headers: { cookie: a.cookie } })).json(), autre = vue.comptes.find((c: any) => c.nom === "Autre"), chef = vue.comptes.find((c: any) => c.nom === "Chef");
  assert.ok(!JSON.stringify(vue).includes("mdp")); assert.equal((await poster("admin/compte", { action: "admin", id: chef.id, v: false }, a.cookie)).code, 400);
  const r = await poster("admin/compte", { action: "mdp", id: autre.id }, a.cookie); assert.equal((await poster("entrer", { nom: "Autre", mdp: r.corps.mdp })).code, 200);
  assert.equal(((await (await fetch(`${base}/api/moi`, { headers: { cookie: b.cookie } })).json()) as any).moi, null, "l'ancienne session est fermée");
});

test("une partie complète : table, lancement, code, arrivée en cours, résultat, retour", async () => {
  const [a, b, c] = await Promise.all(["Ana", "Bob", "Cléo"].map(Ami.neuf));
  a.dire({ t: "ouvrir", slug: "faux" }); await attendre(() => a.table && b.etat.tables.length); assert.equal(a.table.options.robots, "1");
  b.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => b.table?.places.length === 2);
  b.dire({ t: "lancer" }); await attendre(() => b.recus.find((m) => m.t === "erreur" && /hôte/.test(m.texte)));
  a.dire({ t: "option", id: "robots", valeur: "0" }); a.dire({ t: "option", id: "robots", valeur: "99" }); a.dire({ t: "lancer" });
  await attendre(() => a.etat.partie && b.etat.partie); assert.equal(a.etat.partie.id, b.etat.partie.id); assert.equal(a.etat.partie.options.robots, "0"); assert.ok(a.etat.partie.hote && !b.etat.partie.hote); assert.equal(c.etat.partie, null);
  const partie = a.etat.partie.id; a.dire({ t: "code", partie, code: "K7X2" }); await attendre(() => b.etat.partie.code === "K7X2");
  b.dire({ t: "code", partie, code: "PIRATE" }); c.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => c.etat.partie); assert.equal(c.etat.partie.code, "K7X2"); assert.equal(c.etat.partie.joueurs.length, 3);
  for (const x of [a, b, c]) x.dire({ t: "fini", partie, manche: 1, resultats: [{ nom: "Bob", score: 9 }, { nom: "ana", score: 4 }, { nom: "Robot", score: 99 }, { nom: "Cléo", score: 1 }] });
  await attendre(() => a.table.bilan); assert.deepEqual(a.table.bilan.liste.map((r: any) => `${r.rang}${r.nom}`), ["1Bob", "2Ana", "3Cléo"]);
  const points = (n: string) => (hub.base.classement() as any[]).find((x) => x.nom === n); assert.deepEqual([points("Bob").points, points("Bob").parties, points("Bob").victoires], [2, 1, 1], "annoncé trois fois, compté une fois");
  a.dire({ t: "fini", partie, manche: 2, resultats: [{ nom: "Ana", score: 1 }, { nom: "Bob", score: 0 }] }); await attendre(() => points("Ana").parties === 2);
  a.dire({ t: "salle" }); await attendre(() => !a.etat.partie); assert.ok(a.table.enJeu); a.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => a.etat.partie?.id === partie);
  a.dire({ t: "arreter" }); await attendre(() => !a.etat.partie && !b.etat.partie && !c.etat.partie); assert.equal(a.table.places.length, 3);
  for (const x of [a, b, c]) x.tuer();
});

test("Alt+F4 : la place attend, et on la retrouve depuis un autre appareil", async () => {
  const [a, b] = await Promise.all(["Dan", "Eva"].map(Ami.neuf));
  a.dire({ t: "ouvrir", slug: "faux" }); await attendre(() => a.table); b.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => a.table.places.length === 2); a.dire({ t: "lancer" }); await attendre(() => a.etat.partie && b.etat.partie);
  const partie = a.etat.partie.id; a.dire({ t: "code", partie, code: "ABCD" }); a.dire({ t: "session", partie, session: { siege: "secret-de-dan" } }); await attendre(() => b.etat.partie.code);
  a.tuer(); await attendre(() => b.table.places.some((p: any) => !p.la)); hub.salle.battre(Date.now() + ATTENTE.table + 1000); assert.ok(hub.salle.presents.has(a.etat.moi.id), "en partie, la place attend plus longtemps");
  const ailleurs = new Ami("Dan"); ailleurs.cookie = (await poster("entrer", { nom: "dan", mdp: "motdepasse" })).cookie; await ailleurs.venir();
  assert.equal(ailleurs.etat.partie.id, partie); ailleurs.dire({ t: "entrer" }); await attendre(() => ailleurs.fiche); assert.deepEqual(ailleurs.fiche.session, { siege: "secret-de-dan" }); assert.equal(ailleurs.fiche.partie.code, "ABCD");
  assert.ok(!JSON.stringify(b.recus).includes("secret-de-dan"), "personne d'autre ne voit sa session");
  // Deuxième onglet : le premier est prévenu et lâche la main, la partie continue.
  const deux = new Ami("Dan"); deux.cookie = ailleurs.cookie; await deux.venir(); await attendre(() => ailleurs.ferme === 4001); assert.equal(deux.etat.partie.id, partie); assert.ok(deux.table.places.every((p: any) => p.la));
  // L'hôte s'en va pour de bon : quelqu'un d'autre prend le relais.
  deux.dire({ t: "quitter" }); await attendre(() => b.etat.partie.hote); b.dire({ t: "quitter" }); await attendre(() => !b.etat.tables.length);
  b.tuer(); await attendre(() => !hub.salle.presents.get(b.etat.moi.id)!.lignes.size); hub.salle.battre(Date.now() + ATTENTE.salle + 1000); assert.ok(!hub.salle.presents.has(b.etat.moi.id)); deux.tuer();
});

test("tables : complète, fermée en cours, hôte parti avant d'ouvrir, jeu mis à jour", async () => {
  const l = await Promise.all(["F1", "F2", "F3", "F4"].map(Ami.neuf)), [a, b, c, d] = l;
  a.dire({ t: "ouvrir", slug: "faux" }); await attendre(() => a.table); for (const x of [b, c]) x.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => a.table.places.length === 3);
  d.dire({ t: "rejoindre", table: a.table.id }); await attendre(() => d.recus.find((m) => m.t === "erreur" && /complète/.test(m.texte)));
  a.dire({ t: "lancer" }); await attendre(() => b.etat.partie); a.dire({ t: "quitter" }); await attendre(() => b.table && !b.etat.partie); assert.equal(b.table.hote, b.etat.moi.id, "personne ne reste bloqué devant une partie jamais ouverte");
  b.dire({ t: "lancer" }); await attendre(() => c.etat.partie); hub.salle.vider("faux"); await attendre(() => !c.etat.partie && c.table);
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
  const direct = await new Promise((ok) => { const s = new WebSocket(`${base.replace("http", "ws")}/temps-reel`, { headers: { origin: "null" } }); s.on("open", () => ok("ouvert")); s.on("error", () => ok("refusé")); }); assert.equal(direct, "refusé");
});

test("résultats et adresses Git", () => {
  const j = [{ id: "a", nom: "A" }, { id: "b", nom: "B" }]; assert.deepEqual(lireResultats([{ id: "b" }, { id: "a" }], j).map((r) => r.id + r.rang), ["b1", "a2"]); assert.deepEqual(lireResultats([{ id: "a", score: 3 }, { nom: "b", score: 3 }], j).map((r) => r.rang), [1, 1]); assert.deepEqual(lireResultats("x", j), []); assert.deepEqual(lireResultats([null, { id: "z" }], j), []);
  assert.deepEqual(lireAdresse("https://github.com/Moi/Mon_Jeu/tree/main"), { git: "https://github.com/Moi/Mon_Jeu.git", slug: "mon-jeu" });
  for (const non of ["git@github.com:a/b.git", "file:///etc/passwd", "ext::sh -c id", "https://a:b@github.com/a/b", "http://github.com/a/b", "--upload-pack=x", "https://github.com/a", ""]) assert.throws(() => lireAdresse(non), non);
});
