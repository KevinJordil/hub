// Assemble tout : le site, les comptes, le temps réel, et le relais vers les jeux.
import http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { WebSocketServer, type WebSocket } from "ws";
import { Atelier } from "./atelier.ts";
import { Base, CHAPEAUX, COULEURS, type Joueur } from "./base.ts";
import { Jeux } from "./jeux.ts";
import { Relais } from "./relais.ts";
import { Salle, type Ligne } from "./salle.ts";

const PUBLIC = join(import.meta.dirname, "..", "public");
const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", webp: "image/webp", png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml", woff2: "font/woff2" };
const SITE = ["index.html", "hub.css", "hub.js", "salle.js", "musique.js", "admin.js", "cadre.js", "icone.svg", "bricolage.woff2"];
const GARDE = {
  "content-security-policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "cache-control": "no-cache",
};
export const nettoyerNom = (v: unknown) => [...String(v ?? "").slice(0, 200).normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}<>&"]/gu, "").replace(/(\p{M}{2})\p{M}+/gu, "$1").replace(/\s+/g, " ").trim()].slice(0, 12).join("").trim();
const lireCookie = (req: http.IncomingMessage) => /(?:^|;\s*)hub=([\w-]{20,64})/.exec(req.headers.cookie ?? "")?.[1] ?? null;
class Refus extends Error { code: number; constructor(code: number, mot: string) { super(mot); this.code = code; } }

export type Reglages = { port: number; jeux: string; base: string; adresses?: Record<string, string>; atelier?: string | null; cleAtelier?: string; codeAdmin?: string };

export async function demarrer(r: Reglages) {
  const base = new Base(r.base), jeux = new Jeux(r.jeux, r.adresses), relais = new Relais(jeux), salle = new Salle(base, jeux), atelier = new Atelier(r.atelier ?? null, r.cleAtelier ?? "");
  // Tant qu'il n'y a pas d'admin, ce code, visible seulement dans le journal du serveur, permet de le devenir.
  let codeAdmin = base.unAdmin ? null : (r.codeAdmin ?? randomBytes(5).toString("hex"));
  const site = new Map(SITE.map((nom) => { const corps = readFileSync(join(PUBLIC, nom)), type = TYPES[nom.split(".").pop()!]; return [`/${nom === "index.html" ? "" : nom}`, { corps, type, zip: /text|svg/.test(type) ? gzipSync(corps) : null }]; }));

  // --- Trop d'essais ratés : on attend cinq minutes. Large par adresse (toute une maison partage la même), serré par compte.
  const rates = new Map<string, number>(), oubli = setInterval(() => rates.clear(), 5 * 60_000).unref();
  const adresse = (req: http.IncomingMessage) => String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim() || req.socket.remoteAddress || "";
  const freiner = (...cles: string[]) => { if (cles.some((c) => (rates.get(c) ?? 0) >= (c.startsWith("c:") ? 12 : 60))) throw new Refus(429, "Trop d'essais. Réessaie dans cinq minutes."); };
  const rater = (...cles: string[]) => { for (const c of cles) rates.set(c, (rates.get(c) ?? 0) + 1); };

  const mdpValable = (v: unknown) => { if (typeof v !== "string" || v.length < 6 || v.length > 200) throw new Refus(400, "Le mot de passe doit faire au moins 6 caractères."); return v; };
  const couleur = (v: unknown) => (COULEURS.includes(v as string) ? (v as string) : COULEURS[0]), chapeau = (v: unknown) => (CHAPEAUX.includes(v as string) ? (v as string) : CHAPEAUX[0]);
  /** Un compte a changé : tout de suite visible dans la salle. */
  const rafraichir = (j: Partial<Joueur> & { id: string }) => { const p = salle.presents.get(j.id); if (p) Object.assign(p.joueur, j); salle.changer(); };

  type Rep = { corps: unknown; cookie?: string };
  const demandes: Record<string, (m: any, req: http.IncomingMessage, moi: Joueur | null, jeton: string | null) => Promise<Rep> | Rep> = {
    async inscrire(m, req) {
      const ip = `i:${adresse(req)}`; freiner(ip);
      const nom = nettoyerNom(m.nom); if (nom.length < 2) throw new Refus(400, "Choisis un pseudo d'au moins 2 lettres.");
      const mdp = mdpValable(m.mdp); rater(ip);
      const j = await base.creer(nom, mdp, couleur(m.couleur), chapeau(m.chapeau));
      if (!j) throw new Refus(409, "Ce pseudo est déjà pris. Si c'est le tien, connecte-toi.");
      return { corps: { moi: j }, cookie: base.ouvrirSession(j.id) };
    },
    async entrer(m, req) {
      const nom = nettoyerNom(m.nom), cles = [`e:${adresse(req)}`, `c:${nom.toLowerCase()}`]; freiner(...cles);
      const j = typeof m.mdp === "string" && m.mdp.length <= 200 ? await base.verifier(nom, m.mdp) : null;
      if (!j) { rater(...cles); throw new Refus(401, "Pseudo ou mot de passe incorrect."); }
      return { corps: { moi: j }, cookie: base.ouvrirSession(j.id) };
    },
    sortir(_, __, moi, jeton) { if (jeton) base.fermerSession(jeton); if (moi) salle.chasser(moi.id); return { corps: {}, cookie: "" }; },
    apparence(m, _, moi) { const j = { id: exiger(moi).id, couleur: couleur(m.couleur), chapeau: chapeau(m.chapeau) }; base.habiller(j.id, j.couleur, j.chapeau); rafraichir(j); return { corps: {} }; },
    async mdp(m, req, moi) {
      const j = exiger(moi), cle = `c:${j.nom.toLowerCase()}`; freiner(cle);
      if (typeof m.ancien !== "string" || !(await base.verifier(j.nom, m.ancien))) { rater(cle); throw new Refus(401, "L'ancien mot de passe n'est pas le bon."); }
      await base.changerMdp(j.id, mdpValable(m.neuf)); return { corps: {}, cookie: base.ouvrirSession(j.id) };
    },
    admin(m, req, moi) {
      const j = exiger(moi), ip = `a:${adresse(req)}`; freiner(ip);
      const dit = Buffer.from(String(m.code ?? "").trim()), attendu = Buffer.from(codeAdmin ?? "");
      if (!codeAdmin || dit.length !== attendu.length || !timingSafeEqual(dit, attendu)) { rater(ip); throw new Refus(403, "Ce n'est pas le bon code."); }
      base.nommerAdmin(j.id, true); codeAdmin = null; rafraichir({ id: j.id, admin: true }); return { corps: {} };
    },
    async "admin/jeu"(m, _, moi) {
      exigerAdmin(moi);
      if (!["ajouter", "maj", "retirer", "redemarrer", "verifier"].includes(m.action)) throw new Refus(400, "Action inconnue.");
      try { return { corps: await atelier.demander(m.action, { url: m.url, slug: m.slug }) }; } catch (e) { throw new Refus(400, (e as Error).message); }
    },
    async "admin/compte"(m, _, moi) {
      const j = exigerAdmin(moi), qui = String(m.id);
      switch (m.action) {
        case "mdp": { const neuf = randomBytes(5).toString("hex"); await base.changerMdp(qui, neuf); return { corps: { mdp: neuf } }; }
        case "admin": if (!base.nommerAdmin(qui, m.v === true)) throw new Refus(400, "Il faut garder au moins un admin."); rafraichir({ id: qui, admin: m.v === true }); return { corps: {} };
        case "supprimer": if (qui === j.id || !base.supprimer(qui)) throw new Refus(400, "Impossible de supprimer un admin."); salle.chasser(qui); return { corps: {} };
      }
      throw new Refus(400, "Action inconnue.");
    },
  };
  const exiger = (j: Joueur | null) => { if (!j) throw new Refus(401, "Connecte-toi d'abord."); return j; };
  const exigerAdmin = (j: Joueur | null) => { if (!exiger(j).admin) throw new Refus(403, "Réservé aux admins."); return j!; };
  const vueAdmin = () => ({ atelier: atelier.joignable, jeux: atelier.etats.map((e) => ({ ...e, joueurs: salle.jouentA(e.slug), enLigne: jeux.liste.get(e.slug)?.enLigne ?? false })), comptes: base.comptes() });

  const serveur = http.createServer(async (req, res) => {
    const repondre = (code: number, type: string, corps: string | Buffer, plus = {}) => { res.writeHead(code, { ...GARDE, "content-type": type, ...plus }); res.end(req.method === "HEAD" ? undefined : corps); };
    const json = (code: number, corps: unknown, plus = {}) => repondre(code, "application/json", JSON.stringify(corps), { "cache-control": "no-store", ...plus });
    try {
      if (relais.http(req, res)) return;
      const chemin = (req.url ?? "/").split("?")[0], jeton = lireCookie(req);
      if (req.method === "POST") {
        const f = chemin.startsWith("/api/") && Object.hasOwn(demandes, chemin.slice(5)) ? demandes[chemin.slice(5)] : null;
        if (!f) return json(404, { erreur: "Introuvable." });
        if (!memeSite(req)) return json(403, { erreur: "Demande refusée." });
        const { corps, cookie } = await f(JSON.parse((await lireCorps(req, 5000)) || "{}"), req, base.parSession(jeton), jeton);
        const sur = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
        return json(200, corps, cookie === undefined ? {} : { "set-cookie": `hub=${cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${cookie ? 31536000 : 0}${sur}` });
      }
      if (req.method !== "GET" && req.method !== "HEAD") return json(405, {});
      const page = site.get(chemin);
      if (page) {
        const zip = page.zip && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
        return repondre(200, page.type, zip ? page.zip! : page.corps, { vary: "accept-encoding", ...(zip && { "content-encoding": "gzip" }), ...(chemin.endsWith("woff2") && { "cache-control": "public, max-age=604800" }) });
      }
      if (chemin === "/sante") return json(200, { ok: true, joueurs: salle.presents.size, jeux: [...jeux.liste.values()].filter((j) => j.enLigne).length });
      if (chemin === "/api/moi") return json(200, { moi: base.parSession(jeton), couleurs: COULEURS, chapeaux: CHAPEAUX, sansAdmin: !base.unAdmin });
      if (chemin === "/api/classement") { exiger(base.parSession(jeton)); const jeu = new URL(req.url!, "http://x").searchParams.get("jeu"); return json(200, base.classement(jeu || null)); }
      if (chemin === "/api/admin") { exigerAdmin(base.parSession(jeton)); return json(200, vueAdmin()); }
      const deJeu = /^\/jeux\/([a-z0-9-]+)\/([a-z.]+)$/.exec(chemin), corps = deJeu && (await jeux.fichier(deJeu[1], deJeu[2]));
      if (corps) return repondre(200, TYPES[deJeu![2].split(".").pop()!], corps, /pont/.test(deJeu![2]) ? {} : { "cache-control": "public, max-age=300" });
      repondre(404, "text/plain; charset=utf-8", "Introuvable.");
    } catch (e) {
      if (res.headersSent) return void res.end();
      if (e instanceof Refus) return json(e.code, { erreur: e.message });
      if (!(e instanceof SyntaxError)) console.error(e);
      json(e instanceof SyntaxError ? 400 : 500, { erreur: "Le serveur n'a pas compris la demande." });
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 96 * 1024 });
  serveur.on("upgrade", (req, prise, tete) => {
    if (relais.ws(req, prise, tete)) return;
    prise.on("error", () => prise.destroy());
    const joueur = base.parSession(lireCookie(req));
    if (req.url !== "/temps-reel" || !joueur || !memeSite(req)) return void prise.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    wss.handleUpgrade(req, prise, tete, (ws) => brancher(ws, joueur));
  });
  function brancher(ws: WebSocket & { vivant?: boolean }, joueur: Joueur) {
    const l: Ligne = { joueur, envoyer: (m) => { if (ws.readyState === ws.OPEN && ws.bufferedAmount < 1e6) ws.send(JSON.stringify(m)); }, couper: () => ws.close(4001) };
    ws.vivant = true; ws.on("pong", () => (ws.vivant = true)); ws.on("error", () => ws.terminate());
    if (!salle.entrer(l)) return ws.close(4002);
    let credit = 60; const recharge = setInterval(() => (credit = Math.min(60, credit + 15)), 1000);
    ws.on("message", (brut) => {
      if (--credit < 0) return;
      let m: any; try { m = JSON.parse(String(brut)); } catch { return; }
      if (!m || typeof m !== "object") return;
      const erreur = salle.action(l, m); if (erreur) l.envoyer({ t: "erreur", texte: erreur });
    });
    ws.on("close", () => { clearInterval(recharge); salle.perdre(l); });
  }
  const pouls = setInterval(() => { for (const ws of wss.clients as Set<WebSocket & { vivant?: boolean }>) { if (!ws.vivant) ws.terminate(); else { ws.vivant = false; ws.ping(); } } }, 10_000).unref();

  jeux.surChangement = salle.changer;
  atelier.surBascule = (slug) => { salle.vider(slug); void jeux.relire(); };
  atelier.surChangement = () => { void jeux.relire(); for (const p of salle.presents.values()) if (p.joueur.admin) for (const l of p.lignes) l.envoyer({ t: "admin" }); };
  await jeux.demarrer(); atelier.demarrer();
  await new Promise<void>((ok) => serveur.listen(r.port, ok));
  return {
    base, jeux, salle, codeAdmin, port: (serveur.address() as any).port as number,
    arreter() { for (const v of [pouls, oubli]) clearInterval(v); jeux.arreter(); atelier.arreter(); salle.fermer(); for (const ws of wss.clients) ws.terminate(); serveur.close(); serveur.closeAllConnections(); base.fermer(); },
  };
}

/** La demande vient-elle d'une page du hub ? Un jeu isolé s'annonce « null ». */
function memeSite(req: http.IncomingMessage) {
  try { return new URL(req.headers.origin ?? "").host === (req.headers["x-forwarded-host"] ?? req.headers.host); } catch { return false; }
}
async function lireCorps(req: http.IncomingMessage, max: number) {
  let s = ""; for await (const b of req) { s += b; if (s.length > max) throw new SyntaxError("trop long"); } return s;
}
