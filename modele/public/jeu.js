const $ = (id) => document.getElementById(id);

// window.hub est donné par le hub. Sans lui (jeu ouvert tout seul), on joue en solo.
const hub = window.hub ?? { partie: Math.random().toString(36), moi: { id: "moi", nom: "Toi", couleur: "#ffd23e" }, joueurs: [0], options: {}, fini() {} };

// Toujours une adresse relative : le jeu est servi dans un sous-dossier du hub.
const adresse = new URL("ws", location.href);
adresse.protocol = adresse.protocol.replace("http", "ws");
// Une clé au hasard, gardée par le hub le temps de la partie : on retrouve sa place après un plantage.
const cle = (sessionStorage.cle ??= crypto.getRandomValues(new Uint32Array(4)).join("-"));
let ws;
function connecter() {
  ws = new WebSocket(adresse);
  ws.onopen = () => dire({ t: "entrer", salle: hub.partie, attendus: hub.joueurs.length, manches: hub.options.manches, cle, ...hub.moi });
  ws.onmessage = (e) => afficher(JSON.parse(e.data));
  ws.onclose = () => setTimeout(connecter, 1000);
}
const dire = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));

let phase = "";
function afficher(m) {
  const moi = m.joueurs.find((j) => j.id === hub.moi.id);
  $("titre").textContent = { attente: "On attend tout le monde…", manche: moi?.joue ? "C'est noté !" : `Appuie dans ${m.cible} secondes`, bilan: `C'était ${m.cible} secondes`, fin: "Partie finie" }[m.phase];
  $("top").disabled = m.phase !== "manche" || moi?.joue;
  $("encore").hidden = m.phase !== "fin";
  $("liste").replaceChildren(...m.joueurs.sort((a, b) => b.points - a.points).map((j) => {
    const li = document.createElement("li"), nom = document.createElement("b"), quoi = document.createElement("span");
    li.style.setProperty("--c", j.couleur); nom.textContent = j.nom;
    quoi.textContent = `${j.ecart === null ? "" : `${j.ecart > 0 ? "+" : ""}${(j.ecart / 1000).toFixed(2)} s, `}${j.points} pts`;
    li.append(nom, quoi); return li;
  }));
  // Une fois par partie, on donne le classement au hub.
  if (m.phase === "fin" && phase !== "fin") hub.fini(m.joueurs.map((j) => ({ id: j.id, score: j.points })));
  phase = m.phase;
}
$("top").onclick = () => dire({ t: "top" });
$("encore").onclick = () => dire({ t: "encore" });
addEventListener("keydown", (e) => { if (e.code === "Space" && !e.repeat && document.activeElement !== $("top")) { e.preventDefault(); dire({ t: "top" }); } });
connecter();
