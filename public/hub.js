import { musique } from "/musique.js";
import { Personnages } from "/salle.js";
import { auHasard, habiller } from "/ver.js";
import qrcode from "/qr.js";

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

/** « ecran » : cette page montre le salon à tout le monde, sans y jouer. */
let moi = null, etat = null, choisi = null, ws = null, essais = 0, salon = null, ecran = false, choix = null, estAdmin = false, admin = null;
const gens = new Personnages($("gens"), $("piece"), $("sol"), $("bornes"));
const dire = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

// --- Où on est : / l'accueil, /s/CODE un salon, /e/CODE le même sur un grand écran
const neuf = { look: null };
function aller(chemin) { if (location.pathname !== chemin) history.pushState(null, "", chemin); void situer(); }
addEventListener("popstate", () => void situer());
// Une page quittée peut rester en réserve dans le navigateur, connexion ouverte : on la ferme, et on repart à neuf si elle revient.
addEventListener("pagehide", () => { if (ws) { ws.onclose = null; ws.close(); } fermerCadre(); });
addEventListener("pageshow", (ev) => { if (ev.persisted) location.reload(); });
async function situer() {
  const [, quoi, code] = /^\/([se])\/([a-z]{4})$/i.exec(location.pathname) ?? [];
  deconnecter(); salon = code?.toUpperCase() ?? null; ecran = quoi === "e"; document.body.classList.toggle("grand", ecran);
  if (salon && !(await api(`salon?code=${salon}`).catch((x) => (avis(x.message), null)))) { history.replaceState(null, "", "/"); salon = null; ecran = false; document.body.classList.remove("grand"); }
  if (salon && (ecran || (moi && situer.pret === salon))) return connecter();
  accueil();
}
function accueil() {
  document.body.dataset.vue = "porte"; $("invite").hidden = !salon; $("invite").textContent = salon ? `On t'attend dans le salon ${salon}.` : "";
  $("valider").textContent = salon ? `Entrer dans le salon ${salon}` : "Créer un salon"; $("rejoindre").hidden = !!salon; $("faute").textContent = "";
  if (moi && !$("nom").value) $("nom").value = moi.nom; if (!moi) $("nom").focus({ preventScroll: true });
}
/** Le pseudo et le ver sont enregistrés, puis on entre. */
async function entrerDans(trouver) {
  const boutons = document.querySelectorAll(".entree button"); $("faute").textContent = "";
  if (!$("nom").value.trim()) { $("faute").textContent = "Choisis d'abord un pseudo."; return $("nom").focus(); }
  boutons.forEach((b) => (b.disabled = true));
  try { const code = await trouver(); ({ moi } = await api("moi", { nom: $("nom").value, look: neuf.look })); sonner(); situer.pret = code; garde.ecrire("salon", code); if (salon === code) connecter(); else aller(`/s/${code}`); }
  catch (x) { $("faute").textContent = x.message; } finally { boutons.forEach((b) => (b.disabled = false)); }
}
$("entree").onsubmit = (ev) => { ev.preventDefault(); void entrerDans(async () => salon ?? (await api("salon", {})).code); };
$("rejoindre").onsubmit = (ev) => { ev.preventDefault(); void entrerDans(async () => (await api(`salon?code=${encodeURIComponent($("code").value.trim())}`)).code); };
$("ouvrir-ecran").onclick = async () => { try { const { code } = await api("salon", {}); sonner(); aller(`/e/${code}`); } catch (x) { avis(x.message); } };
$("partir").onclick = async () => { if (ecran) return aller("/"); if (maTable()?.enJeu && !(await demander("Ta place dans la partie sera perdue.", "Quitter le salon"))) return; dire({ t: "partir" }); situer.pret = null; aller("/"); };

// --- Inviter : le lien, le code, et un carré à scanner
const localement = /^(localhost|127\.|\[::1\])/.test(location.host);
function qr(texte) { const q = qrcode(0, "M"); q.addData(texte); q.make(); return `<div class="qr">${q.createSvgTag({ cellSize: 4, margin: 8, scalable: true })}</div>`; }
const lienSalon = () => `${location.origin}/s/${salon}`;
async function copier(texte, bouton) { try { await navigator.clipboard.writeText(texte); const avant = bouton.textContent; bouton.textContent = "Lien copié"; setTimeout(() => (bouton.textContent = avant), 1800); } catch { avis("Copie le lien à la main, juste au-dessus."); } }
$("inviter").onclick = () => {
  const d = $("invitation"), lien = lienSalon();
  d.innerHTML = `<div class="tete"><h2>Inviter dans le salon ${salon}</h2><button data-ferme>Fermer</button></div>
    <section><p>Envoie ce lien à tes amis. Il marche aussi les prochaines fois : gardez-le, c'est votre salon.</p><div class="colle"><input readonly value="${e(lien)}" aria-label="Lien du salon"><button class="fort" data-copie>Copier le lien</button></div>${navigator.share ? '<button data-partage>Partager…</button>' : ""}</section>
    <section class="scan">${qr(lien)}<div><h3>Sur place</h3><p>On scanne avec son téléphone, ou on tape <b>${salon}</b> sur ${e(location.host)}.</p>${localement ? '<p class="faute">Cette adresse ne marche que sur cet ordinateur. Ouvre le Hub avec son vrai nom pour inviter.</p>' : ""}</div></section>
    <section><h3>Sur une télé ou un beamer</h3><p>Le salon s'affiche en grand, avec le carré à scanner. C'est là que se jouent les jeux à un seul écran.</p><button data-ecran>Afficher sur grand écran</button></section>`;
  d.onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; if ("ferme" in b.dataset) d.close(); if ("copie" in b.dataset) void copier(lien, b); if ("partage" in b.dataset) navigator.share({ title: "Le Hub", text: `On joue dans le salon ${salon}`, url: lien }).catch(() => {}); if ("ecran" in b.dataset) { open(`/e/${salon}`, "_blank"); d.close(); } };
  d.showModal();
};

// --- Le temps réel
function deconnecter() { clearTimeout(connecter.plusTard); if (ws) { ws.onclose = null; ws.close(); ws = null; } etat = null; choisi = null; fermerCadre(); coupure(null); musique.enJeu(false); }
function connecter() {
  deconnecter(); const u = new URL(`/temps-reel?${ecran ? "ecran" : "salon"}=${salon}`, location.href); u.protocol = u.protocol.replace("http", "ws"); const s = (ws = new WebSocket(u));
  s.onopen = () => { essais = 0; coupure(null); };
  s.onmessage = (ev) => recevoir(JSON.parse(ev.data));
  s.onclose = async (ev) => {
    if (ws !== s) return; ws = null;
    if (ev.code === 4001) return ailleurs();
    if (ev.code === 4002) return coupure("Ce salon est plein. Réessaie dans un moment.", true);
    // Le serveur a redémarré, ou ce joueur n'existe plus ?
    const r = await api("moi").catch(() => null);
    if (r && !r.moi && !ecran) { moi = null; return void situer(); }
    coupure("Connexion perdue, on réessaie…"); connecter.plusTard = setTimeout(connecter, Math.min(8000, 400 * 2 ** essais++));
  };
}
function coupure(texte, bloque = false) { $("coupure").hidden = !texte; $("coupure").classList.toggle("legere", !bloque); $("coupure").querySelector("p").textContent = texte ?? ""; }
function ailleurs() { fermerCadre(); coupure("Tu as ouvert le Hub dans un autre onglet ou sur un autre appareil.", true); }
$("coupure").querySelector("button").onclick = () => { coupure(null); connecter(); };
function sortir() { situer.pret = null; aller("/"); }

function recevoir(m) {
  if (m.t === "salle") return montrer(m);
  if (m.t === "bouge") return gens.bouger(m.qui, m.x, m.y);
  if (m.t === "geste") return gens.gestuer(m.qui, m.quoi);
  if (m.t === "chat") { if (m.tout) { $("mots").replaceChildren(); m.tout.forEach(mot); } else { mot(m.mot); gens.parler(m.mot.qui, m.mot.texte); } return; }
  if (m.t === "fiche") return ouvrirCadre(m.partie, m.session);
  if (m.t === "erreur") return avis(m.texte);
  if (m.t === "dehors") return sortir();
}

// --- La salle
const present = (id) => etat.gens.find((g) => g.id === id), jeuDe = (slug) => etat.jeux.find((j) => j.slug === slug), maTable = () => (ecran ? etat?.partie && etat.tables.find((t) => t.slug === etat.partie.slug && t.enJeu) : etat?.tables.find((t) => t.places.some((p) => p.id === moi.id)));
const image = (j) => (j.vignette ? `background-image:url(/jeux/${j.slug}/${j.vignette})` : "");
const noms = (t) => t.places.map((p) => present(p.id)?.nom).filter(Boolean).join(", ");
function montrer(m) {
  const avant = etat; etat = m; if (!ecran) moi = m.moi;
  if (avant) {
    if (m.gens.length > avant.gens.length) musique.son("arrive"); else if (m.gens.length < avant.gens.length) musique.son("parti");
    const t = maTable(), v = t && avant.tables.find((x) => x.id === t.id);
    if (t && v) for (const p of t.places) if (p.id !== moi?.id && !v.places.some((x) => x.id === p.id)) avis(`${present(p.id)?.nom} rejoint la table.`);
    if (t && v) for (const p of v.places) if (!t.places.some((x) => x.id === p.id)) { const parti = avant.gens.find((g) => g.id === p.id); if (parti) avis(`${parti.nom} a quitté la table.`); }
    if (avant.partie && !m.partie && !quitteExpres) avis(t ? "La partie est arrêtée. Vous voilà de retour dans la salle." : "La partie est terminée.");
  }
  quitteExpres = false;
  if (!m.partie) fermerCadre(); else if (cadre?.id !== m.partie.id) { if (attendue !== m.partie.id) { attendue = m.partie.id; dire({ t: "entrer" }); } } else majCadre(m.partie);
  document.body.dataset.vue = m.partie ? "jeu" : "salle"; musique.enJeu(!!m.partie);
  document.querySelectorAll("[data-code]").forEach((x) => (x.textContent = salon));
  bornes(); gens.majour(m.gens, m.tables, moi?.id); if (ecran) affiche(); else panneau();
  const cleScores = m.tables.map((t) => t.bilan?.cle).join(); if (cleScores !== montrer.scores || !avant) { montrer.scores = cleScores; scores(); }
}
function affiche() { const a = document.querySelector("[data-qr]"); if (a.dernier !== salon) { a.dernier = salon; a.innerHTML = qr(lienSalon()); document.querySelectorAll("[data-adresse]").forEach((x) => (x.textContent = location.host)); if (localement) avis("Ouvre le Hub avec son vrai nom, pas « localhost » : sinon les téléphones ne le trouveront pas."); } }
/** Les deux sortes de jeux, chacune dans son onglet. Le grand écran montre tout. */
let onglet = "chacun", tableVue = null;
function montrerOnglet(quoi) { onglet = quoi; document.querySelectorAll("[data-onglet]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.onglet === quoi)); }
document.querySelectorAll("[data-onglet]").forEach((b) => (b.onclick = () => { montrerOnglet(b.dataset.onglet); choisi = null; bornes(); gens.majour(etat.gens, etat.tables, moi?.id); panneau(); void scores(); }));
function bornes() {
  // Assis à une table, on voit sa borne.
  const mienne = maTable(); if (mienne?.id !== tableVue) { tableVue = mienne?.id; if (mienne) montrerOnglet(jeuDe(mienne.slug)?.ecran ?? "chacun"); }
  const jeux = etat.jeux.filter((j) => ecran || j.ecran === onglet);
  peindre($("bornes"), (jeux.length || onglet === "chacun" ? "" : `<p class="vide">Pas encore de jeu à un seul écran.</p>`) + jeux.map((j, i) => {
    const t = etat.tables.filter((x) => x.slug === j.slug), n = t.reduce((s, x) => s + x.places.length, 0), joue = t.some((x) => x.enJeu);
    return `<button class="borne${joue ? " joue" : ""}${j.enLigne ? "" : " arret"}" data-slug="${j.slug}" data-cle="b-${j.slug}" style="--c:${j.couleur};--d:-${i * 1.3}s" aria-pressed="${choisi === j.slug}"><span class="enseigne">${e(j.nom)}</span><span class="ecran" style="${image(j)}">${j.vignette ? "" : e(j.nom[0])}</span><span class="boutons" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="monde">${!j.enLigne ? "En pause" : n ? `${n} ${joue ? (n > 1 ? "jouent" : "joue") : "à la table"}` : ""}</span></button>`;
  }).join("") + (estAdmin && !ecran ? `<button class="borne ajout" id="ajout" data-cle="ajout">Ajouter un jeu</button>` : ""));
}
$("bornes").onclick = (ev) => { const b = ev.target.closest(".borne"); if (!b) return; if (ecran) return; if (b.id === "ajout") return ouvrirAdmin(); choisi = b.dataset.slug; bornes(); panneau(); scores(); if (innerWidth < 992) $("panneau").scrollIntoView({ behavior: "smooth", block: "nearest" }); };

const ligneTable = (t) => `<li><span class="point" style="--c:${jeuDe(t.slug)?.couleur ?? "#888"}"></span><span><b>${e(jeuDe(t.slug)?.nom ?? t.slug)}</b>${t.enJeu ? ", partie en cours" : ""}<br><span class="note">${e(noms(t))}</span></span>${t.fermee ? `<span class="note">${e(t.fermee)}</span>` : `<button class="fort" data-fait="rejoindre" data-table="${t.id}">${t.enJeu ? "Entrer en cours de partie" : "Rejoindre"}</button>`}</li>`;
const doigt = matchMedia("(pointer: coarse)").matches;
const comment = (j) => (j.ecran === "commun" ? "Un seul écran : le jeu est sur la télé, ton téléphone est la manette." : doigt && !j.telephone ? "Prévu pour un ordinateur, avec clavier et souris." : "Chacun joue sur son écran.");
const nbJoueurs = (j) => (j.min === j.max ? `${j.max} joueurs` : `${j.min} à ${j.max} joueurs`);
function panneau() {
  const t = maTable();
  if (t && (!choisi || choisi === t.slug)) {
    const j = jeuDe(t.slug), hote = t.hote === moi.id;
    const bilan = t.bilan && `<section><h3>Dernière manche</h3><ol class="assis">${t.bilan.liste.map((r) => `<li><span class="point" style="--c:${r.couleur}"></span><b>${r.rang}. ${e(r.nom)}</b>${r.score === null ? "" : `<span>${Math.round(r.score * 100) / 100}</span>`}</li>`).join("")}</ol></section>`;
    const mot = t.blocage ?? (!hote ? `${present(t.hote)?.nom} va lancer la partie.` : t.places.length < (j?.max ?? 0) ? "Les autres peuvent te rejoindre depuis la salle." : "");
    return peindre($("panneau"), `<div class="fiche" style="--c:${j?.couleur}"><div class="image" style="${j ? image(j) : ""}"></div><div><h2>${e(j?.nom ?? t.slug)}</h2><p>${t.enJeu ? "<b>La partie continue sans toi.</b> Ta place est gardée, reviens quand tu veux." : e(j?.description)}</p></div>
      <div class="faire">${t.enJeu ? `<button class="fort lancer" data-fait="rejoindre" data-table="${t.id}" data-cle="go">Revenir dans la partie</button>` : `${hote ? `<button class="fort lancer" data-fait="lancer" data-cle="go" ${t.blocage ? "disabled" : ""}>Lancer la partie</button>` : ""}<span class="note">${e(mot)}</span>`}<button class="danger" data-fait="quitter" data-cle="quitter">Quitter la table</button></div></div>
      <div class="deux"><ol class="assis">${t.places.map((p) => { const g = present(p.id); return `<li><span class="point" style="--c:${g?.look.couleur}"></span><b>${e(g?.nom)}</b><span class="note">${!p.la ? "déconnecté, sa place attend" : t.enJeu ? (p.dedans ? "en jeu" : "dans la salle") : p.id === t.hote ? "lance la partie" : "à la table"}</span></li>`; }).join("")}</ol>
      ${j?.options.length && !t.enJeu ? `<div class="reglages">${j.options.map((o) => `<label>${e(o.nom)}<select data-option="${e(o.id)}" data-cle="o-${e(o.id)}" ${hote ? "" : "disabled"}>${o.choix.map((c) => `<option value="${e(c.valeur)}" ${t.options[o.id] === c.valeur ? "selected" : ""}>${e(c.nom)}</option>`).join("")}</select></label>`).join("")}</div>` : ""}${bilan || ""}</div>`);
  }
  const j = choisi && jeuDe(choisi);
  if (!j) { choisi = null; return peindre($("panneau"), `<h2>${etat.tables.length ? "Tables ouvertes" : "À quoi on joue ?"}</h2>${etat.tables.length ? `<ol class="tables">${etat.tables.map(ligneTable).join("")}</ol>` : `<p>Choisis une borne pour ouvrir une table. Tout le salon la verra et pourra te rejoindre.</p>`}${etat.gens.length < 2 ? `<p class="rangee"><button data-fait="inviter">Inviter des amis</button></p>` : ""}`); }
  const tables = etat.tables.filter((x) => x.slug === j.slug && x !== t);
  peindre($("panneau"), `<div class="fiche" style="--c:${j.couleur}"><div class="image" style="${image(j)}"></div><div><h2>${e(j.nom)}</h2><p>${e(j.description)}</p><p class="note">${nbJoueurs(j)}${j.duree ? `, ${e(j.duree)}` : ""}. ${j.enCours ? "On peut entrer en cours de partie." : "Il faut être là au lancement."} ${comment(j)}</p></div>
    <div class="faire"><button class="${tables.some((x) => !x.fermee) ? "" : "fort "}lancer" data-fait="ouvrir" data-cle="ouvrir" ${j.enLigne ? "" : "disabled"}>${j.enLigne ? "Ouvrir une table" : "Ce jeu redémarre…"}</button><button data-fait="fermer">Voir toutes les tables</button></div></div>
    ${tables.length ? `<ol class="tables">${tables.map(ligneTable).join("")}</ol>` : ""}`);
}
$("panneau").onclick = async (ev) => {
  const b = ev.target.closest("[data-fait]"); if (!b) return; const f = b.dataset.fait, t = maTable();
  if (f === "inviter") return $("inviter").click();
  if (f === "fermer") { choisi = null; bornes(); panneau(); scores(); return; }
  if (f === "ouvrir" || f === "rejoindre") { if (t?.enJeu && t.id !== b.dataset.table && !(await demander("Tu vas quitter ta partie en cours.", "Changer de table"))) return; musique.son("table"); if (f === "rejoindre") choisi = null; return dire(f === "ouvrir" ? { t: "ouvrir", slug: choisi } : { t: "rejoindre", table: b.dataset.table }); }
  if (f === "quitter" && t?.enJeu && !(await demander("Ta place dans la partie sera perdue.", "Quitter la table"))) return;
  dire({ t: f });
};
$("panneau").onchange = (ev) => { const s = ev.target.closest("[data-option]"); if (s) dire({ t: "option", id: s.dataset.option, valeur: s.value }); };
async function scores() {
  const j = choisi && jeuDe(choisi); $("titre-scores").textContent = j ? `Classement ${j.nom}` : "Classement du salon";
  const l = await api(`classement?salon=${salon}${j ? `&jeu=${j.slug}` : ""}`).catch(() => []);
  peindre($("scores"), l.length ? l.map((x) => `<li><span class="point" style="--c:${x.couleur}"></span><b>${e(x.nom)}</b><span>${x.points} pts</span></li>`).join("") : `<li class="note">Personne n'a encore joué${j ? " à ce jeu" : ""}. Un point par joueur battu.</li>`);
}
function mot(m) {
  const l = $("mots"), bas = l.scrollHeight - l.scrollTop - l.clientHeight < 60, li = document.createElement("li"); li.style.setProperty("--c", m.couleur);
  li.innerHTML = `<b>${e(m.nom)}</b> ${e(m.texte)}`; l.append(li); while (l.children.length > 80) l.firstChild.remove(); if (bas) l.scrollTop = l.scrollHeight;
}
$("dire").onsubmit = (ev) => { ev.preventDefault(); if ($("texte").value.trim()) dire({ t: "chat", texte: $("texte").value }); $("texte").value = ""; };
$("sol").onclick = (ev) => {
  if (ecran) return;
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
  fermerCadre(); const f = document.createElement("iframe"), soi = p.role === "ecran" ? { id: "ecran", nom: "Grand écran", couleur: "#f0b429", hote: true } : p.joueurs.find((j) => j.id === moi.id);
  // Le nom de la fenêtre porte tout ce que le jeu doit savoir : il le lit avant même de charger (voir cadre.js).
  f.name = JSON.stringify({ partie: p.id, role: p.role, moi: soi, joueurs: p.joueurs, options: p.options, code: p.code, manche: p.manche, local: garde.lire(`jeu:${p.slug}`, {}), session });
  f.setAttribute("sandbox", BAC); f.allow = "autoplay *; fullscreen *; gamepad *; clipboard-write *; screen-wake-lock *; focus-without-user-activation *"; f.title = jeuDe(p.slug)?.nom ?? p.slug;
  f.src = `/g/${p.slug}/`; f.onload = () => f.focus();
  cadre = { id: p.id, slug: p.slug, f, code: p.code }; $("cadre").append(f); $("jeu").hidden = false; $("nom-jeu").textContent = f.title; $("manche").textContent = ""; majCadre(p);
}
function majCadre(p) {
  const t = maTable(); $("arreter").hidden = !p.hote; $("retour").hidden = ecran; $("sans-ecran").hidden = p.role !== "manette" || etat.ecrans > 0;
  peindre($("joueurs-jeu"), t.places.map((x) => { const g = present(x.id); return `<span class="point${x.dedans && x.la ? "" : " absent"}" style="--c:${g?.look.couleur}" title="${e(g?.nom)}${x.dedans ? "" : ", dans la salle"}"></span>`; }).join(""));
  if (p.code && p.code !== cadre.code) { cadre.code = p.code; cadre.f.contentWindow?.postMessage({ hub: "code", code: p.code }, "*"); }
  if (t.bilan && t.bilan.cle !== cadre.bilan) { cadre.bilan = t.bilan.cle; const premiers = t.bilan.liste.filter((r) => r.rang === 1); $("manche").textContent = `${premiers.length > 1 ? "Égalité" : `${premiers[0].nom} gagne`} ! C'est noté au classement.`; }
}
function fermerCadre() { attendue = null; if (!cadre) return; cadre.f.remove(); cadre = null; $("jeu").hidden = true; if (document.fullscreenElement && !ecran) void document.exitFullscreen().catch(() => {}); }
addEventListener("message", (ev) => {
  if (!cadre || ev.source !== cadre.f.contentWindow || !ev.data || typeof ev.data !== "object") return;
  const m = ev.data, partie = cadre.id;
  if (m.hub === "stock") { if (JSON.stringify(m.local ?? {}).length < 300000) garde.ecrire(`jeu:${cadre.slug}`, m.local); dire({ t: "session", partie, session: m.session }); }
  if (m.hub === "code") dire({ t: "code", partie, code: String(m.code) });
  if (m.hub === "fini") dire({ t: "fini", partie, manche: m.manche, resultats: m.resultats });
  if (m.hub === "fermee") dire({ t: "fermee", partie, v: m.v });
  if (m.hub === "quitter") { if (ecran) dire({ t: "arreter" }); else retour(); }
});
const retour = () => { quitteExpres = true; dire({ t: "salle" }); };
$("retour").onclick = retour;
$("arreter").onclick = async () => { if (await demander("La partie s'arrête pour tout le monde.", "Arrêter la partie")) dire({ t: "arreter" }); };
$("plein").onclick = $("plein-salle").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : (ecran ? document.documentElement : $("jeu")).requestFullscreen()).catch(() => avis("Plein écran indisponible ici."));

// --- Musique
$("volume").value = garde.lire("volume", 45); musique.volume($("volume").value / 100);
$("volume").oninput = (ev) => { musique.volume(ev.target.value / 100); garde.ecrire("volume", Number(ev.target.value)); };
const sonner = () => { if (garde.lire("musique", true) && !musique.active) { musique.mettre(true); majSon(); } };
const majSon = () => $("musique").setAttribute("aria-pressed", musique.active);
$("musique").onclick = () => { musique.mettre(!musique.active); garde.ecrire("musique", musique.active); majSon(); };
// Un navigateur ne laisse jouer du son qu'après un premier geste.
addEventListener("pointerdown", (ev) => { if (ev.target.id !== "musique") sonner(); }, { once: true, capture: true });

// --- Mon ver, et le retrouver ailleurs
$("ouvrir-ver").onclick = () => {
  const d = $("ver"), v = structuredClone(moi);
  d.innerHTML = `<div class="tete"><h2>Mon ver</h2><button data-ferme>Fermer</button></div><form class="colle"><input name="nom" maxlength="12" value="${e(moi.nom)}" aria-label="Pseudo" required><button>Changer de pseudo</button></form><div class="look"></div>
    <section><h3>Sur un autre appareil</h3><p>Ce navigateur se souvient de toi. Pour continuer ailleurs avec le même ver et ta place, fais un lien : il sert une fois, pendant un quart d'heure.</p><div class="ailleurs"><button data-lien>Faire un lien</button></div></section>
    <button class="danger" data-oublie>Ce n'est pas mon appareil : oublier ce ver</button>`;
  const envoyer = () => api("moi", { nom: v.nom, look: v.look }).catch((x) => avis(x.message));
  habiller(d.querySelector(".look"), choix, v.look, envoyer);
  d.querySelector("form").onsubmit = (ev) => { ev.preventDefault(); v.nom = ev.target.nom.value; void envoyer().then(() => avis("C'est changé. Une partie en cours garde l'ancien pseudo.")); };
  d.querySelector("[data-ferme]").onclick = () => d.close();
  d.querySelector("[data-lien]").onclick = async () => { try { const lien = `${location.origin}/#${(await api("lien", {})).jeton}`; d.querySelector(".ailleurs").innerHTML = `<div class="scan">${qr(lien)}<div><p>Scanne avec l'autre appareil, ou ouvre ce lien. Garde-le pour toi.</p><input readonly value="${e(lien)}" aria-label="Lien personnel"><button data-copie>Copier le lien</button></div></div>`; d.querySelector("[data-copie]").onclick = (ev) => copier(lien, ev.target); } catch (x) { avis(x.message); } };
  d.querySelector("[data-oublie]").onclick = async () => { if (!(await demander("Ton ver, ta place et tes points ne seront plus accessibles depuis cet appareil.", "Oublier ce ver"))) return; await api("oublier", {}).catch(() => {}); location.href = "/"; };
  d.showModal();
};

// --- Admin
async function ouvrirAdmin() { admin ??= (await import("/admin.js")).admin; admin.ouvrir({ dedans: estAdmin, pret: ouvrirAdmin.pret }); }
export function devenirAdmin(oui) { estAdmin = oui; ouvrirAdmin.pret = true; document.querySelectorAll("[data-admin]").forEach((b) => { b.textContent = oui ? "Gérer les jeux" : "Admin"; b.hidden = !oui && !b.closest("#porte"); }); if (etat) bornes(); }
document.querySelectorAll("[data-admin]").forEach((b) => (b.onclick = ouvrirAdmin));

// --- C'est parti
let debut = await api("moi").catch(() => null);
if (!debut) { coupure("Le serveur ne répond pas. Recharge la page dans un instant.", true); $("coupure").querySelector("button").onclick = () => location.reload(); }
else {
  const ancre = location.hash.slice(1), jeton = ancre === "admin" ? "" : ancre;
  if (jeton) {
    history.replaceState(null, "", "/");
    try { await api("reprendre", { jeton }); debut = await api("moi"); avis(`Re-bonjour ${debut.moi.nom} !`); } catch (x) { avis(x.message); }
  }
  ({ choix, moi } = debut); devenirAdmin(debut.admin); ouvrirAdmin.pret = debut.adminPret;
  neuf.look = moi ? structuredClone(moi.look) : auHasard({ ...choix, accessoire: ["rien"] }); habiller($("look-entree"), choix, neuf.look);
  // Page rouverte après une coupure : sa place l'attend, on y retourne tout de suite.
  if (debut.salon && !/^\/e\//.test(location.pathname)) { situer.pret = debut.salon; history.replaceState(null, "", `/s/${debut.salon}`); }
  // Le salon d'hier, sous la main.
  const hier = garde.lire("salon", null); if (hier && location.pathname === "/") $("code").value = hier;
  await situer();
  // Mot de passe admin oublié : /#admin redemande un code (voir README).
  if (ancre === "admin" && !estAdmin) { history.replaceState(null, "", location.pathname); ouvrirAdmin.pret = false; void ouvrirAdmin(); }
}
