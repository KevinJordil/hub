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
  // Sans attendre « close » : le navigateur le retient jusqu'à la prochaine image, et un jeu en 3D peut la faire attendre.
  non.onclick = () => { ok(false); d.close(); }; si.onclick = () => { ok(true); d.close(); }; d.onclose = () => d.open || ok(false); d.showModal();
});

/** « ecran » : cette page montre le salon à tout le monde, sans y jouer. */
let moi = null, etat = null, ws = null, essais = 0, salon = null, ecran = false, choix = null, estAdmin = false, admin = null, debut = null;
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
  if (salon && (ecran || moi)) return connecter();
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
  try { const code = await trouver(); ({ moi } = await api("moi", { nom: $("nom").value, look: neuf.look })); sonner(); garde.ecrire("salon", code); if (salon === code) connecter(); else aller(`/s/${code}`); }
  catch (x) { $("faute").textContent = x.message; } finally { boutons.forEach((b) => (b.disabled = false)); }
}
$("entree").onsubmit = (ev) => { ev.preventDefault(); void entrerDans(async () => salon ?? (await api("salon", {})).code); };
$("rejoindre").onsubmit = (ev) => { ev.preventDefault(); void entrerDans(async () => (await api(`salon?code=${encodeURIComponent($("code").value.trim())}`)).code); };
$("ouvrir-ecran").onclick = async () => { try { const { code } = await api("salon", {}); sonner(); aller(`/e/${code}`); } catch (x) { avis(x.message); } };
$("partir").onclick = () => { if (ecran) return aller("/"); dire({ t: "partir" }); aller("/"); };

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
function deconnecter() { clearTimeout(connecter.plusTard); if (ws) { ws.onclose = null; ws.close(); ws = null; } etat = null; fermerCadre(); coupure(null); musique.enJeu(false); }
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
function sortir() { aller("/"); }

/** Le hub a été mis à jour pendant que la page était ouverte : on la recharge (une seule fois par version). */
export function perimee(version) { if (!version || !debut?.version || version === debut.version) return false; try { if (sessionStorage.getItem("version") === version) return false; sessionStorage.setItem("version", version); } catch { return false; } return true; }
function recevoir(m) {
  if (m.t === "salle") return perimee(m.version) ? location.reload() : montrer(m);
  if (m.t === "bouge") return gens.bouger(m.qui, m.x, m.y);
  if (m.t === "geste") return gens.gestuer(m.qui, m.quoi);
  if (m.t === "fiche") return ouvrirCadre(m.partie, m.session);
  if (m.t === "erreur") return avis(m.texte);
  if (m.t === "dehors") return sortir();
}

// --- La salle
const present = (id) => etat.gens.find((g) => g.id === id), jeuDe = (slug) => etat.jeux.find((j) => j.slug === slug), suisChef = () => !ecran && etat?.chef === moi?.id, nomChef = () => present(etat.chef)?.nom ?? "l'hôte", badge = (id) => (id === etat.chef ? ` <span class="hote">👑 hôte</span>` : "");
const image = (j) => (j.vignette ? `background-image:url(/jeux/${j.slug}/${j.vignette})` : "");
function montrer(m) {
  const avant = etat; etat = m; if (!ecran) moi = m.moi;
  if (avant) {
    if (m.gens.length > avant.gens.length) musique.son("arrive"); else if (m.gens.length < avant.gens.length) musique.son("parti");
    if (m.table && m.table.slug !== avant.table?.slug && !m.table.enJeu) musique.son("table");
    if (avant.chef && m.chef && avant.chef !== m.chef) avis(suisChef() ? `👑 Tu es maintenant l'hôte ! ${m.partie ? "La partie continue." : "C'est toi qui choisis le jeu."}` : `👑 ${nomChef()} est maintenant l'hôte.${m.partie ? " La partie continue." : ""}`);
    if (avant.partie && !m.partie && !quitteExpres) avis(m.table ? "La partie est terminée. Clique sur « Prêt » pour rejouer !" : `La partie est terminée. ${nomChef()} choisit un autre jeu.`);
  }
  quitteExpres = false;
  if (!m.partie) fermerCadre(); else if (cadre?.id !== m.partie.id) { if (attendue !== m.partie.id) { attendue = m.partie.id; dire({ t: "entrer" }); } } else majCadre(m.partie);
  document.body.dataset.vue = m.partie ? "jeu" : "salle"; document.body.classList.toggle("choisi", !!m.table); musique.enJeu(!!m.partie);
  document.querySelectorAll("[data-code]").forEach((x) => (x.textContent = salon));
  bornes(); placer(); document.querySelectorAll("[data-hote]").forEach((x) => { x.textContent = !m.chef ? "" : suisChef() ? "👑 Tu es l'hôte" : `👑 Hôte : ${nomChef()}`; x.classList.toggle("moi", suisChef()); }); if (ecran) affiche(); else panneau();
  const cleScores = `${m.table?.slug} ${m.table?.bilan?.cle}`; if (cleScores !== montrer.scores || !avant) { montrer.scores = cleScores; scores(); }
}
/** Ceux qui sont prêts attendent devant la borne. */
function placer() { const t = etat.table; gens.majour(etat.gens, t ? [{ id: t.slug, slug: t.slug, places: t.enJeu ? t.places : t.prets.map((id) => ({ id })) }] : [], moi?.id, etat.chef); }
function affiche() { const a = document.querySelector("[data-qr]"); if (a.dernier !== salon) { a.dernier = salon; a.innerHTML = qr(lienSalon()); document.querySelectorAll("[data-adresse]").forEach((x) => (x.textContent = location.host)); if (localement) avis("Ouvre le Hub avec son vrai nom, pas « localhost » : sinon les téléphones ne le trouveront pas."); } }
/** Les deux sortes de jeux, chacune dans son onglet. Le grand écran montre tout. */
let onglet = "chacun", jeuVu = null;
function montrerOnglet(quoi) { onglet = quoi; document.querySelectorAll("[data-onglet]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.onglet === quoi)); }
document.querySelectorAll("[data-onglet]").forEach((b) => (b.onclick = () => { montrerOnglet(b.dataset.onglet); bornes(); placer(); }));
function bornes() {
  // Le jeu choisi se montre dans son onglet.
  const t = etat.table; if (t?.slug !== jeuVu) { jeuVu = t?.slug; if (t) montrerOnglet(jeuDe(t.slug)?.ecran ?? "chacun"); }
  const jeux = etat.jeux.filter((j) => ecran || j.ecran === onglet);
  peindre($("bornes"), (jeux.length || onglet === "chacun" ? "" : `<p class="vide">Pas encore de jeu à un seul écran.</p>`) + jeux.map((j, i) => {
    const ici = t?.slug === j.slug, joue = ici && t.enJeu, n = ici ? (joue ? t.places : t.prets).length : 0;
    return `<button class="borne${joue ? " joue" : ""}${j.enLigne ? "" : " arret"}" data-slug="${j.slug}" data-cle="b-${j.slug}" style="--c:${j.couleur};--d:-${i * 1.3}s" aria-pressed="${ici}"><span class="enseigne">${e(j.nom)}</span><span class="ecran" style="${image(j)}">${j.vignette ? "" : e(j.nom[0])}</span><span class="boutons" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="monde">${!j.enLigne ? "En pause" : joue ? `${n} ${n > 1 ? "jouent" : "joue"}` : ici ? `${n} sur ${etat.gens.length} prêt${n > 1 ? "s" : ""}` : ""}</span></button>`;
  }).join("") + (estAdmin && !ecran ? `<button class="borne ajout" id="ajout" data-cle="ajout">Ajouter un jeu</button>` : ""));
}
$("bornes").onclick = (ev) => {
  const b = ev.target.closest(".borne"); if (!b || ecran) return; if (b.id === "ajout") return ouvrirAdmin();
  if (!suisChef()) return avis(`C'est l'hôte, ${nomChef()}, qui choisit le jeu.`);
  dire({ t: "choisir", slug: b.dataset.slug }); scrollTo(0, 0);
};

const doigt = matchMedia("(pointer: coarse)").matches;
const comment = (j) => (j.ecran === "commun" ? "Un seul écran : le jeu est sur la télé, ton téléphone est la manette." : doigt && !j.telephone ? "Prévu pour un ordinateur, avec clavier et souris." : "Chacun joue sur son écran.");
function panneau() {
  const t = etat.table, chef = suisChef(), seul = etat.gens.length < 2, inviter = `<button data-fait="inviter"${chef && seul && !t ? ' class="fort"' : ""}>Inviter des amis</button>`;
  if (!t) return peindre($("panneau"), chef ? `<h2>Choisis un jeu</h2><p>Tu es l'hôte. Clique sur une borne : tout le salon y jouera.</p><p class="rangee">${inviter}</p>` : `<h2>${e(nomChef())} choisit le jeu</h2><p>${e(nomChef())} est l'hôte du salon. Attends un instant, tu n'as rien à faire.</p>`);
  const j = jeuDe(t.slug), pret = t.prets.includes(moi.id), attendus = etat.gens.filter((g) => !t.prets.includes(g.id) && g.id !== moi.id).map((g) => g.nom);
  const bilan = t.bilan ? `<section><h3>Dernière manche</h3><ol class="assis">${t.bilan.liste.map((r) => `<li><span class="point" style="--c:${r.couleur}"></span><b>${r.rang}. ${e(r.nom)}</b>${r.score === null ? "" : `<span>${Math.round(r.score * 100) / 100}</span>`}</li>`).join("")}</ol></section>` : "";
  const faire = t.enJeu ? `<b>Partie en cours</b>${t.fermee ? `<span class="note">${e(t.fermee)} Tu joueras la prochaine.</span>` : `<button class="fort lancer" data-fait="pret" data-cle="pret">Rejoindre la partie</button>`}`
    : `${pret ? `<p class="pret">Tu es prêt !</p>` : `<button class="fort lancer" data-fait="pret" data-cle="pret">${seul && !t.blocage ? "Jouer tout seul" : "Prêt"}</button>`}<span class="note">${e(t.blocage ?? (attendus.length ? `On attend ${attendus.join(", ")}.` : seul ? "Tes amis arrivent ? Attends-les avant de cliquer." : pret ? "C'est parti…" : "On n'attend plus que toi !"))}</span>${chef && pret && attendus.length ? `<button data-fait="commencer">Commencer sans ${attendus.length > 2 ? `les ${attendus.length} autres` : e(attendus.join(" et "))}</button>` : ""}${seul ? inviter : ""}`, changer = chef ? `<button data-fait="salle">Changer de jeu</button>` : "";
  peindre($("panneau"), `<div class="fiche" style="--c:${j?.couleur}"><div class="image" style="${j ? image(j) : ""}"></div><div><h2>${e(j?.nom ?? t.slug)}</h2><p>${e(j?.description)}</p>${j ? `<p class="note">${j.max > 1 ? `Jusqu'à ${j.max} joueurs` : "1 joueur"}${j.duree ? `, ${e(j.duree)}` : ""}. ${comment(j)}</p>` : ""}</div><div class="faire">${faire}${changer}</div></div>
    <div class="deux"><ol class="assis">${etat.gens.map((g) => `<li><span class="point" style="--c:${g.look.couleur}"></span><b>${e(g.nom)}${badge(g.id)}</b><span class="note">${!g.la ? "déconnecté" : t.enJeu ? (t.places.some((p) => p.id === g.id) ? "en jeu" : "dans la salle") : t.prets.includes(g.id) ? "prêt" : "pas encore prêt"}</span></li>`).join("")}</ol>
    ${j?.options.length && !t.enJeu ? `<div class="reglages">${j.options.map((o) => `<label>${e(o.nom)}<select data-option="${e(o.id)}" data-cle="o-${e(o.id)}" ${chef ? "" : "disabled"}>${o.choix.map((c) => `<option value="${e(c.valeur)}" ${t.options[o.id] === c.valeur ? "selected" : ""}>${e(c.nom)}</option>`).join("")}</select></label>`).join("")}</div>` : ""}${bilan}</div>`);
}
$("panneau").onclick = (ev) => {
  const f = ev.target.closest("[data-fait]")?.dataset.fait; if (!f) return;
  if (f === "inviter") return $("inviter").click();
  if (f === "salle") return etat.table?.enJeu ? void sortirDuJeu("salle") : dire({ t: "salle" });
  musique.son("table"); dire({ t: f });
};
$("panneau").onchange = (ev) => { const s = ev.target.closest("[data-option]"); if (s) dire({ t: "option", id: s.dataset.option, valeur: s.value }); };
async function scores() {
  const j = etat?.table && jeuDe(etat.table.slug); $("titre-scores").textContent = j ? `Classement ${j.nom}` : "Classement du salon";
  const l = await api(`classement?salon=${salon}${j ? `&jeu=${j.slug}` : ""}`).catch(() => []);
  peindre($("scores"), l.length ? l.map((x) => `<li><span class="point" style="--c:${x.couleur}"></span><b>${e(x.nom)}</b><span>${x.points} pts</span></li>`).join("") : `<li class="note">Personne n'a encore joué${j ? " à ce jeu" : ""}. Un point par joueur battu.</li>`);
}
$("sol").onclick = (ev) => {
  if (ecran) return;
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
  const t = etat.table; $("retour").hidden = !ecran && !suisChef(); $("rejouer").hidden = $("retour").hidden; $("sortir").hidden = ecran || !suisChef(); $("sans-ecran").hidden = p.role !== "manette" || etat.ecrans > 0;
  peindre($("joueurs-jeu"), t.places.map((x) => { const g = present(x.id); return `<span class="point${x.la ? "" : " absent"}" style="--c:${g?.look.couleur}" title="${e(g?.nom)}"></span>`; }).join(""));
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
  if (m.hub === "quitter") void sortirDuJeu("arreter");
});
/** Seul le créateur du salon quitte le jeu, et il emmène tout le monde. « arreter » : au salon du jeu, pour rejouer ; « salle » : au salon général. */
async function sortirDuJeu(quoi) {
  if (!ecran && !suisChef()) return avis(`Seul l'hôte, ${nomChef()}, peut quitter le jeu.`);
  if (!etat.table?.bilan && !(await demander("La partie en cours s'arrête pour tout le monde.", quoi === "salle" ? "Changer de jeu" : "Arrêter la partie"))) return;
  quitteExpres = true; dire({ t: quoi });
}
$("retour").onclick = () => void sortirDuJeu("salle"); $("rejouer").onclick = () => void sortirDuJeu("arreter");
/** L'hôte s'en va seul : la partie continue avec un autre. */
$("sortir").onclick = async () => { if (await demander(etat.gens.some((g) => g.la && g.id !== moi.id) ? "Tu quittes le salon. La partie continue sans toi, avec un nouvel hôte." : "Tu quittes le salon, et la partie s'arrête.", "Quitter")) { dire({ t: "partir" }); aller("/"); } };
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
debut = await api("moi").catch(() => null);
if (!debut) { coupure("Le serveur ne répond pas. Recharge la page dans un instant.", true); $("coupure").querySelector("button").onclick = () => location.reload(); }
else {
  const ancre = location.hash.slice(1), jeton = ancre === "admin" ? "" : ancre;
  if (jeton) {
    history.replaceState(null, "", "/");
    try { await api("reprendre", { jeton }); debut = await api("moi"); avis(`Re-bonjour ${debut.moi.nom} !`); } catch (x) { avis(x.message); }
  }
  ({ choix, moi } = debut); devenirAdmin(debut.admin); ouvrirAdmin.pret = debut.adminPret;
  neuf.look = moi ? structuredClone(moi.look) : auHasard({ ...choix, accessoire: ["rien"] }); habiller($("look-entree"), choix, neuf.look);
  // Page rouverte après une coupure : sa place l'attend, on y retourne tout de suite. Mais un lien de salon passe avant : on change de salon.
  if (debut.salon && !/^\/[se]\//.test(location.pathname)) { history.replaceState(null, "", `/s/${debut.salon}`); }
  // Le salon d'hier, sous la main.
  const hier = garde.lire("salon", null); if (hier && location.pathname === "/") $("code").value = hier;
  await situer();
  // Mot de passe admin oublié : /#admin redemande un code (voir README).
  if (ancre === "admin" && !estAdmin) { history.replaceState(null, "", location.pathname); ouvrirAdmin.pret = false; void ouvrirAdmin(); }
}
