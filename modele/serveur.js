// « Pile à l'heure » : un petit jeu complet, à copier pour commencer le tien.
// Le serveur garde une salle par partie du hub, décide de tout, et les navigateurs ne font qu'afficher.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { WebSocketServer } from "ws";

const PAGES = { "/": ["index.html", "text/html; charset=utf-8"], "/jeu.js": ["jeu.js", "text/javascript; charset=utf-8"] };
const salles = new Map();

const http = createServer(async (req, res) => {
  const page = PAGES[req.url.split("?")[0]];
  if (!page) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": page[1] }).end(await readFile(new URL(`public/${page[0]}`, import.meta.url)));
});

const dire = (salle, m) => { for (const j of salle.joueurs.values()) if (j.ws?.readyState === 1) j.ws.send(JSON.stringify(m)); };
const etat = (s) => dire(s, { t: "etat", phase: s.phase, manche: s.manche, manches: s.manches, cible: s.cible, joueurs: [...s.joueurs.values()].map(({ id, nom, couleur, points, ecart, ws }) => ({ id, nom, couleur, points, ecart: s.phase === "manche" ? null : ecart, joue: ecart !== null, la: !!ws })) });

function manche(s) {
  s.manche++; s.phase = "manche"; s.cible = 3 + Math.floor(Math.random() * 8); s.depart = Date.now() + 1500;
  for (const j of s.joueurs.values()) j.ecart = null;
  etat(s);
  s.minuteur = setTimeout(() => bilan(s), 1500 + s.cible * 1000 + 5000);
}
function bilan(s) {
  clearTimeout(s.minuteur); s.phase = "bilan";
  const ordre = [...s.joueurs.values()].filter((j) => j.ecart !== null).sort((a, b) => Math.abs(a.ecart) - Math.abs(b.ecart));
  ordre.forEach((j, i) => (j.points += Math.max(0, ordre.length - i)));
  if (s.manche >= s.manches) s.phase = "fin";
  etat(s);
  if (s.phase === "bilan") s.minuteur = setTimeout(() => manche(s), 4000);
}

new WebSocketServer({ server: http, maxPayload: 2048 }).on("connection", (ws) => {
  let s = null, moi = null;
  ws.on("message", (brut) => {
    let m; try { m = JSON.parse(brut); } catch { return; }
    // Rien que des textes et des nombres : le reste ne vient pas de la page du jeu.
    if (!m || Object.values(m).some((v) => v && typeof v === "object")) return;
    if (m.t === "entrer" && !s) {
      // hub.partie est le même pour tous : le premier arrivé ouvre la salle.
      const nom = String(m.salle ?? "").slice(0, 60), id = String(m.id ?? "").slice(0, 40), cle = String(m.cle ?? "").slice(0, 60);
      if (!nom || !id || !cle || (!salles.has(nom) && salles.size >= 200)) return;
      if (!salles.has(nom)) salles.set(nom, { nom, joueurs: new Map(), attendus: Math.min(16, Number(m.attendus) || 1), manches: Math.min(9, Number(m.manches) || 3), manche: 0, phase: "attente", cible: 0, depart: 0 });
      s = salles.get(nom);
      // Tout le salon connaît hub.moi.id : c'est la clé, connue de lui seul, qui rend sa place à quelqu'un.
      if (s.joueurs.has(id) && s.joueurs.get(id).cle !== cle) { s = null; return ws.close(); }
      moi = s.joueurs.get(id) ?? { id, cle, nom: String(m.nom ?? "Joueur").slice(0, 16), couleur: /^#[0-9a-f]{6}$/i.test(m.couleur) ? m.couleur : "#888888", points: 0, ecart: null };
      moi.ws = ws; s.joueurs.set(id, moi); clearTimeout(s.menage);
      if (s.phase === "attente" && !s.minuteur) s.minuteur = setTimeout(() => manche(s), 10_000); // on n'attend pas les absents indéfiniment
      if (s.phase === "attente" && s.joueurs.size >= s.attendus) { clearTimeout(s.minuteur); manche(s); } else etat(s);
    }
    if (m?.t === "top" && s?.phase === "manche" && moi.ecart === null && Date.now() > s.depart) {
      moi.ecart = Date.now() - s.depart - s.cible * 1000;
      if ([...s.joueurs.values()].every((j) => j.ecart !== null || !j.ws)) bilan(s); else etat(s);
    }
    if (m?.t === "encore" && s?.phase === "fin") { s.manche = 0; for (const j of s.joueurs.values()) j.points = 0; manche(s); }
  });
  ws.on("close", () => {
    if (!s || moi.ws !== ws) return;
    moi.ws = null;
    if ([...s.joueurs.values()].every((j) => !j.ws)) s.menage = setTimeout(() => { clearTimeout(s.minuteur); salles.delete(s.nom); }, 60_000);
  });
});

http.listen(Number(process.env.PORT ?? 8080), () => console.log("Pile à l'heure est prêt"));
process.on("SIGTERM", () => process.exit(0));
