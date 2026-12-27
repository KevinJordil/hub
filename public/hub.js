import { musique } from "/musique.js";
import { Personnages, dessiner, NOMS_CHAPEAUX } from "/salle.js";

const $ = (id) => document.getElementById(id);
export const e = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const garde = { lire: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, ecrire: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
export const api = async (chemin, corps) => {
  const r = await fetch(`/api/${chemin}`, corps ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) } : {}).catch(() => null);
  if (!r) throw new Error("Le serveur ne répond pas.");
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.erreur ?? "Ça n'a pas marché."), { code: r.status }); return j;
};
/** Ne touche à la page que si quelque chose a changé, et garde le curseur où il était. */
export function peindre(el, html) {
  if (el.dernier === html) return; el.dernier = html;
  const cle = el.contains(document.activeElement) ? document.activeElement.dataset.cle : null;
  el.innerHTML = html; if (cle) el.querySelector(`[data-cle="${CSS.escape(cle)}"]`)?.focus();
}
export function avis(texte) { const p = document.createElement("p"); p.textContent = texte; $("avis").append(p); setTimeout(() => p.remove(), 4500); while ($("avis").children.length > 3) $("avis").firstChild.remove(); }
export const demander = (texte, oui) => new Promise((ok) => {
  const d = $("question"), [non, si] = d.querySelectorAll("button"); d.querySelector("p").textContent = texte; si.textContent = oui;
  non.onclick = () => d.close(""); si.onclick = () => d.close("oui"); d.onclose = () => ok(d.returnValue === "oui"); d.returnValue = ""; d.showModal();
});

let moi = null, etat = null, choisi = null, ws = null, essais = 0, couleurs = [], chapeaux = [], sansAdmin = false, admin = null;
const gens = new Personnages($("gens"), $("piece"), $("sol"), $("bornes"));
const dire = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

// --- Le look : couleur et chapeau, avec le personnage en vrai
function look(boite, valeur, change) {
  boite.innerHTML = `<div class="apercu perso-apercu">${dessiner(valeur.couleur, valeur.chapeau)}</div><div>
    <fieldset><legend>Couleur</legend>${couleurs.map((c, i) => `<button type="button" class="pastille" style="--c:${c}" data-couleur="${c}" aria-label="Couleur ${i + 1}" aria-pressed="${c === valeur.couleur}"></button>`).join("")}</fieldset>
    <fieldset><legend>Chapeau</legend>${chapeaux.map((c) => `<button type="button" class="chapeau" data-chapeau="${c}" aria-pressed="${c === valeur.chapeau}">${NOMS_CHAPEAUX[c]}</button>`).join("")}</fieldset></div>`;
  boite.onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; Object.assign(valeur, b.dataset.couleur ? { couleur: b.dataset.couleur } : { chapeau: b.dataset.chapeau }); look(boite, valeur, change); change?.(valeur); };
}

// --- La porte
let mode = "entrer"; const neuf = { couleur: "", chapeau: "rien" };
function changerMode(m) {
  mode = m; const creer = m === "inscrire";
  for (const b of document.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed", b.dataset.mode === m);
  $("look-entree").hidden = !creer; $("valider").textContent = creer ? "Créer mon compte" : "Se connecter"; $("note-entree").hidden = creer; $("faute").textContent = "";
  $("entree").mdp.autocomplete = creer ? "new-password" : "current-password";
}
document.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => changerMode(b.dataset.mode)));
$("entree").onsubmit = async (ev) => {
  ev.preventDefault(); const f = ev.target; $("valider").disabled = true; $("faute").textContent = "";
  try { ({ moi } = await api(mode, { nom: f.nom.value, mdp: f.mdp.value, ...neuf })); f.reset(); if (garde.lire("musique", true)) { musique.mettre(true); majSon(); } connecter(); }
  catch (x) { $("faute").textContent = x.message; } finally { $("valider").disabled = false; }
};

// --- Le temps réel
function connecter() {
  clearTimeout(connecter.plusTard); if (ws) { ws.onclose = null; ws.close(); }
  const u = new URL("/temps-reel", location.href); u.protocol = u.protocol.replace("http", "ws"); const s = (ws = new WebSocket(u));
  s.onopen = () => { essais = 0; coupure(null); };
  s.onmessage = (ev) => recevoir(JSON.parse(ev.data));
  s.onclose = async (ev) => {
    if (ws !== s) return; ws = null;
    if (ev.code === 4001) return ailleurs();
    if (ev.code === 4002) return coupure("La salle est pleine. Réessaie dans un moment.", true);
    // Le serveur a redémarré, ou la session n'est plus bonne ?
    const r = await api("moi").catch(() => null);
    if (r && !r.moi) return sortir();
    if (etat) coupure("Connexion perdue, on réessaie…"); connecter.plusTard = setTimeout(connecter, Math.min(8000, 400 * 2 ** essais++));
  };
}
function coupure(texte, bloque = false) { $("coupure").hidden = !texte; $("coupure").classList.toggle("legere", !bloque); $("coupure").querySelector("p").textContent = texte ?? ""; }
function ailleurs() { fermerCadre(); coupure("Tu as ouvert le Hub dans un autre onglet ou sur un autre appareil.", true); }
$("coupure").querySelector("button").onclick = () => { coupure(null); connecter(); };
function sortir() { moi = etat = null; if (ws) { ws.onclose = null; ws.close(); ws = null; } fermerCadre(); musique.mettre(false); $("compte").close(); $("admin").close(); coupure(null); document.body.dataset.vue = "porte"; }

function recevoir(m) {
  if (m.t === "salle") return montrer(m);
  if (m.t === "bouge") return gens.bouger(m.qui, m.x, m.y);
  if (m.t === "geste") return gens.gestuer(m.qui, m.quoi);
  if (m.t === "chat") { if (m.tout) { $("mots").replaceChildren(); m.tout.forEach(mot); } else { mot(m.mot); gens.parler(m.mot.qui, m.mot.texte); } return; }
  if (m.t === "fiche") return ouvrirCadre(m.partie, m.session);
  if (m.t === "erreur") return avis(m.texte);
  if (m.t === "admin") return admin?.rafraichir();
  if (m.t === "dehors") return sortir();
}

// --- La salle
const present = (id) => etat.gens.find((g) => g.id === id), jeuDe = (slug) => etat.jeux.find((j) => j.slug === slug), maTable = () => etat.tables.find((t) => t.places.some((p) => p.id === moi.id));
const image = (j) => (j.vignette ? `background-image:url(/jeux/${j.slug}/${j.vignette})` : "");
const noms = (t) => t.places.map((p) => present(p.id)?.nom).filter(Boolean).join(", ");
function montrer(m) {
  const avant = etat; etat = m; moi = m.moi;
  if (avant) {
    if (m.gens.length > avant.gens.length) musique.son("arrive"); else if (m.gens.length < avant.gens.length) musique.son("parti");
    const t = maTable(), v = t && avant.tables.find((x) => x.id === t.id);
    if (t && v) for (const p of t.places) if (p.id !== moi.id && !v.places.some((x) => x.id === p.id)) avis(`${present(p.id)?.nom} rejoint la table.`);
    if (t && v) for (const p of v.places) if (!t.places.some((x) => x.id === p.id)) { const parti = avant.gens.find((g) => g.id === p.id); if (parti) avis(`${parti.nom} a quitté la table.`); }
    if (avant.partie && !m.partie && !quitteExpres) avis(t ? "La partie est arrêtée. Vous voilà de retour dans la salle." : "La partie est terminée.");
  }
  quitteExpres = false;
  if (!m.partie) fermerCadre(); else if (cadre?.id !== m.partie.id) { if (attendue !== m.partie.id) { attendue = m.partie.id; dire({ t: "entrer" }); } } else majCadre(m.partie);
  document.body.dataset.vue = m.partie ? "jeu" : "salle"; musique.enJeu(!!m.partie);
  $("ouvrir-admin").hidden = !moi.admin;
  bornes(); gens.majour(m.gens, m.tables, moi.id); panneau();
  const cleScores = m.tables.map((t) => t.bilan?.cle).join(); if (cleScores !== montrer.scores || !avant) { montrer.scores = cleScores; scores(); }
}
function bornes() {
  peindre($("bornes"), etat.jeux.map((j, i) => {
    const t = etat.tables.filter((x) => x.slug === j.slug), n = t.reduce((s, x) => s + x.places.length, 0), joue = t.some((x) => x.enJeu);
    return `<button class="borne${joue ? " joue" : ""}${j.enLigne ? "" : " arret"}" data-slug="${j.slug}" data-cle="b-${j.slug}" style="--c:${j.couleur};--d:-${i * 1.3}s" aria-pressed="${choisi === j.slug}"><span class="enseigne">${e(j.nom)}</span><span class="ecran" style="${image(j)}">${j.vignette ? "" : e(j.nom[0])}</span><span class="boutons" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="monde">${!j.enLigne ? "En pause" : n ? `${n} ${joue ? (n > 1 ? "jouent" : "joue") : "à la table"}` : ""}</span></button>`;
  }).join("") + (moi.admin ? `<button class="borne ajout" id="ajout" data-cle="ajout">Ajouter un jeu</button>` : ""));
}
$("bornes").onclick = (ev) => { const b = ev.target.closest(".borne"); if (!b) return; if (b.id === "ajout") return ouvrirAdmin(); choisi = b.dataset.slug; bornes(); panneau(); scores(); if (innerWidth < 992) $("panneau").scrollIntoView({ behavior: "smooth", block: "nearest" }); };

const ligneTable = (t) => `<li><span class="point" style="--c:${jeuDe(t.slug)?.couleur ?? "#888"}"></span><span><b>${e(jeuDe(t.slug)?.nom ?? t.slug)}</b>${t.enJeu ? ", partie en cours" : ""}<br><span class="note">${e(noms(t))}</span></span>${t.fermee ? `<span class="note">${e(t.fermee)}</span>` : `<button class="fort" data-fait="rejoindre" data-table="${t.id}">${t.enJeu ? "Entrer en cours de partie" : "Rejoindre"}</button>`}</li>`;
const nbJoueurs = (j) => (j.min === j.max ? `${j.max} joueurs` : `${j.min} à ${j.max} joueurs`);
function panneau() {
  const t = maTable();
  if (t && (!choisi || choisi === t.slug)) {
    const j = jeuDe(t.slug), hote = t.hote === moi.id;
    const bilan = t.bilan && `<section><h3>Dernière manche</h3><ol class="assis">${t.bilan.liste.map((r) => `<li><span class="point" style="--c:${r.couleur}"></span><b>${r.rang}. ${e(r.nom)}</b>${r.score === null ? "" : `<span>${Math.round(r.score * 100) / 100}</span>`}</li>`).join("")}</ol></section>`;
    const mot = t.blocage ?? (!hote ? `${present(t.hote)?.nom} va lancer la partie.` : t.places.length < (j?.max ?? 0) ? "Les autres peuvent te rejoindre depuis la salle." : "");
    return peindre($("panneau"), `<div class="fiche" style="--c:${j?.couleur}"><div class="image" style="${j ? image(j) : ""}"></div><div><h2>${e(j?.nom ?? t.slug)}</h2><p>${t.enJeu ? "<b>La partie continue sans toi.</b> Ta place est gardée, reviens quand tu veux." : e(j?.description)}</p></div>
      <div class="faire">${t.enJeu ? `<button class="fort lancer" data-fait="rejoindre" data-table="${t.id}" data-cle="go">Revenir dans la partie</button>` : `${hote ? `<button class="fort lancer" data-fait="lancer" data-cle="go" ${t.blocage ? "disabled" : ""}>Lancer la partie</button>` : ""}<span class="note">${e(mot)}</span>`}<button class="danger" data-fait="quitter" data-cle="quitter">Quitter la table</button></div></div>
      <div class="deux"><ol class="assis">${t.places.map((p) => { const g = present(p.id); return `<li><span class="point" style="--c:${g?.couleur}"></span><b>${e(g?.nom)}</b><span class="note">${!p.la ? "déconnecté, sa place attend" : t.enJeu ? (p.dedans ? "en jeu" : "dans la salle") : p.id === t.hote ? "lance la partie" : "à la table"}</span></li>`; }).join("")}</ol>
      ${j?.options.length && !t.enJeu ? `<div class="reglages">${j.options.map((o) => `<label>${e(o.nom)}<select data-option="${e(o.id)}" data-cle="o-${e(o.id)}" ${hote ? "" : "disabled"}>${o.choix.map((c) => `<option value="${e(c.valeur)}" ${t.options[o.id] === c.valeur ? "selected" : ""}>${e(c.nom)}</option>`).join("")}</select></label>`).join("")}</div>` : ""}${bilan || ""}</div>`);
  }
  const j = choisi && jeuDe(choisi);
  if (!j) { choisi = null; return peindre($("panneau"), `<h2>${etat.tables.length ? "Tables ouvertes" : "À quoi on joue ?"}</h2>${etat.tables.length ? `<ol class="tables">${etat.tables.map(ligneTable).join("")}</ol>` : `<p>Choisis une borne pour ouvrir une table. Tout le monde la verra et pourra te rejoindre.</p>`}`); }
  const tables = etat.tables.filter((x) => x.slug === j.slug && x !== t);
  peindre($("panneau"), `<div class="fiche" style="--c:${j.couleur}"><div class="image" style="${image(j)}"></div><div><h2>${e(j.nom)}</h2><p>${e(j.description)}</p><p class="note">${nbJoueurs(j)}${j.duree ? `, ${e(j.duree)}` : ""}. ${j.enCours ? "On peut entrer en cours de partie." : "Il faut être là au lancement."}</p></div>
    <div class="faire"><button class="${tables.some((x) => !x.fermee) ? "" : "fort "}lancer" data-fait="ouvrir" data-cle="ouvrir" ${j.enLigne ? "" : "disabled"}>${j.enLigne ? "Ouvrir une table" : "Ce jeu redémarre…"}</button><button data-fait="fermer">Voir toutes les tables</button></div></div>
    ${tables.length ? `<ol class="tables">${tables.map(ligneTable).join("")}</ol>` : ""}`);
}
$("panneau").onclick = async (ev) => {
  const b = ev.target.closest("[data-fait]"); if (!b) return; const f = b.dataset.fait, t = maTable();
  if (f === "fermer") { choisi = null; bornes(); panneau(); scores(); return; }
  if (f === "ouvrir" || f === "rejoindre") { if (t?.enJeu && t.id !== b.dataset.table && !(await demander("Tu vas quitter ta partie en cours.", "Changer de table"))) return; musique.son("table"); if (f === "rejoindre") choisi = null; return dire(f === "ouvrir" ? { t: "ouvrir", slug: choisi } : { t: "rejoindre", table: b.dataset.table }); }
  if (f === "quitter" && t?.enJeu && !(await demander("Ta place dans la partie sera perdue.", "Quitter la table"))) return;
  dire({ t: f });
};
$("panneau").onchange = (ev) => { const s = ev.target.closest("[data-option]"); if (s) dire({ t: "option", id: s.dataset.option, valeur: s.value }); };
async function scores() {
  const j = choisi && jeuDe(choisi); $("titre-scores").textContent = j ? `Classement ${j.nom}` : "Classement général";
  const l = await api(`classement${j ? `?jeu=${j.slug}` : ""}`).catch(() => []);
  peindre($("scores"), l.length ? l.map((x) => `<li><span class="point" style="--c:${x.couleur}"></span><b>${e(x.nom)}</b><span>${x.points} pts</span></li>`).join("") : `<li class="note">Personne n'a encore joué${j ? " à ce jeu" : ""}. Un point par joueur battu.</li>`);
}
function mot(m) {
  const l = $("mots"), bas = l.scrollHeight - l.scrollTop - l.clientHeight < 60, li = document.createElement("li"); li.style.setProperty("--c", m.couleur);
  li.innerHTML = `<b>${e(m.nom)}</b> ${e(m.texte)}`; l.append(li); while (l.children.length > 80) l.firstChild.remove(); if (bas) l.scrollTop = l.scrollHeight;
}
$("dire").onsubmit = (ev) => { ev.preventDefault(); if ($("texte").value.trim()) dire({ t: "chat", texte: $("texte").value }); $("texte").value = ""; };
$("sol").onclick = (ev) => {
  if (maTable()) return avis("Quitte la table pour te promener.");
  const r = $("sol").getBoundingClientRect(), x = Math.min(100, Math.max(0, ((ev.clientX - r.left - 45) / (r.width - 90)) * 100)), y = Math.min(100, Math.max(0, ((ev.clientY - r.top - 46) / Math.max(8, r.height - 125)) * 100));
  gens.bouger(moi.id, x, y); dire({ t: "bouge", x, y });
};
document.querySelector(".gestes").onclick = (ev) => { const q = ev.target.dataset.geste; if (q) dire({ t: "geste", quoi: q }); };

// --- Le jeu, dans son cadre
let cadre = null, attendue = null, quitteExpres = false;
const BAC = "allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock allow-downloads";
function ouvrirCadre(p, session) {
  if (!p || etat.partie?.id !== p.id || cadre?.id === p.id) return;
  fermerCadre(); const f = document.createElement("iframe"), soi = p.joueurs.find((j) => j.id === moi.id);
  // Le nom de la fenêtre porte tout ce que le jeu doit savoir : il le lit avant même de charger (voir cadre.js).
  f.name = JSON.stringify({ partie: p.id, moi: soi, joueurs: p.joueurs, options: p.options, code: p.code, manche: p.manche, local: garde.lire(`jeu:${p.slug}`, {}), session });
  f.setAttribute("sandbox", BAC); f.allow = "autoplay *; fullscreen *; gamepad *; clipboard-write *; screen-wake-lock *; focus-without-user-activation *"; f.title = jeuDe(p.slug)?.nom ?? p.slug;
  f.src = `/g/${p.slug}/`; f.onload = () => f.focus();
  cadre = { id: p.id, slug: p.slug, f, code: p.code }; $("cadre").append(f); $("jeu").hidden = false; $("nom-jeu").textContent = f.title; $("manche").textContent = ""; majCadre(p);
}
function majCadre(p) {
  const t = maTable(); $("arreter").hidden = !p.hote;
  peindre($("joueurs-jeu"), t.places.map((x) => { const g = present(x.id); return `<span class="point${x.dedans && x.la ? "" : " absent"}" style="--c:${g?.couleur}" title="${e(g?.nom)}${x.dedans ? "" : ", dans la salle"}"></span>`; }).join(""));
  if (p.code && p.code !== cadre.code) { cadre.code = p.code; cadre.f.contentWindow?.postMessage({ hub: "code", code: p.code }, "*"); }
  if (t.bilan && t.bilan.cle !== cadre.bilan) { cadre.bilan = t.bilan.cle; $("manche").textContent = `Résultat noté. ${t.bilan.liste[0].nom} gagne.`; }
}
function fermerCadre() { attendue = null; if (!cadre) return; cadre.f.remove(); cadre = null; $("jeu").hidden = true; if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); }
addEventListener("message", (ev) => {
  if (!cadre || ev.source !== cadre.f.contentWindow || !ev.data || typeof ev.data !== "object") return;
  const m = ev.data, partie = cadre.id;
  if (m.hub === "stock") { if (JSON.stringify(m.local ?? {}).length < 300000) garde.ecrire(`jeu:${cadre.slug}`, m.local); dire({ t: "session", partie, session: m.session }); }
  if (m.hub === "code") dire({ t: "code", partie, code: String(m.code) });
  if (m.hub === "fini") dire({ t: "fini", partie, manche: m.manche, resultats: m.resultats });
  if (m.hub === "fermee") dire({ t: "fermee", partie, v: m.v });
  if (m.hub === "quitter") retour();
});
const retour = () => { quitteExpres = true; dire({ t: "salle" }); };
$("retour").onclick = retour;
$("arreter").onclick = async () => { if (await demander("La partie s'arrête pour tout le monde.", "Arrêter la partie")) dire({ t: "arreter" }); };
$("plein").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : $("jeu").requestFullscreen()).catch(() => avis("Plein écran indisponible ici."));

// --- Musique
$("volume").value = garde.lire("volume", 45); musique.volume($("volume").value / 100);
$("volume").oninput = (ev) => { musique.volume(ev.target.value / 100); garde.ecrire("volume", Number(ev.target.value)); };
const majSon = () => $("musique").setAttribute("aria-pressed", musique.active);
$("musique").onclick = () => { musique.mettre(!musique.active); garde.ecrire("musique", musique.active); majSon(); };
// Un navigateur ne laisse jouer du son qu'après un premier geste.
addEventListener("pointerdown", (ev) => { if (moi && !musique.active && garde.lire("musique", true) && ev.target.id !== "musique") { musique.mettre(true); majSon(); } }, { once: true, capture: true });

// --- Mon compte
$("ouvrir-compte").onclick = () => {
  const d = $("compte");
  d.innerHTML = `<div class="tete"><h2>${e(moi.nom)}</h2><button data-ferme>Fermer</button></div><div class="look"></div>
    <form class="mdp"><section><h3>Changer de mot de passe</h3><label>Mot de passe actuel<input name="ancien" type="password" autocomplete="current-password" required></label><label>Nouveau mot de passe<input name="neuf" type="password" minlength="6" autocomplete="new-password" required></label><button>Changer le mot de passe</button></section></form>
    ${sansAdmin && !moi.admin ? `<form class="code"><section><h3>Devenir admin</h3><p class="note">Le code est dans le journal du serveur : <code>docker compose logs hub</code></p><div class="colle"><input name="code" autocomplete="off" aria-label="Code admin" required><button>Valider</button></div></section></form>` : ""}
    <button class="danger" data-sortir>Se déconnecter</button>`;
  look(d.querySelector(".look"), { couleur: moi.couleur, chapeau: moi.chapeau }, (v) => api("apparence", v).catch((x) => avis(x.message)));
  d.querySelector("[data-ferme]").onclick = () => d.close(); d.querySelector("[data-sortir]").onclick = async () => { await api("sortir", {}).catch(() => {}); sortir(); };
  d.querySelector(".mdp").onsubmit = async (ev) => { ev.preventDefault(); const f = ev.target; try { await api("mdp", { ancien: f.ancien.value, neuf: f.neuf.value }); f.reset(); avis("Mot de passe changé."); } catch (x) { avis(x.message); } };
  const c = d.querySelector(".code"); if (c) c.onsubmit = async (ev) => { ev.preventDefault(); try { await api("admin", { code: c.code.value }); sansAdmin = false; d.close(); avis("Tu es admin. Le bouton « Gérer les jeux » est en haut."); } catch (x) { avis(x.message); } };
  d.showModal();
};
async function ouvrirAdmin() { admin ??= (await import("/admin.js")).admin; admin.ouvrir(); }
$("ouvrir-admin").onclick = ouvrirAdmin;

// --- C'est parti
const debut = await api("moi").catch(() => null);
if (!debut) { coupure("Le serveur ne répond pas. Recharge la page dans un instant.", true); $("coupure").querySelector("button").onclick = () => location.reload(); }
else {
  ({ couleurs, chapeaux, sansAdmin } = debut); neuf.couleur = couleurs[Math.floor(Math.random() * couleurs.length)]; look($("look-entree"), neuf);
  if (debut.moi) { moi = debut.moi; connecter(); } else { document.body.dataset.vue = "porte"; if (sansAdmin) changerMode("inscrire"); $("entree").nom.focus(); }
}
