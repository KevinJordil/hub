import { musique } from "/musique.js";
import { auHasard, dessiner, habiller } from "/ver.js";
import qrcode from "/qr.js";
import { vitrine } from "/vitrine.js";

const $ = (id) => document.getElementById(id), doigt = matchMedia("(pointer: coarse)").matches;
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
/** Chaque bouton dit ce qu'il fait : « oui » reprend le mot sur lequel on vient de cliquer, « sinon » dit ce qui se passe si on renonce. */
export const demander = (texte, oui, titre = "", sinon = "Annuler") => new Promise((ok) => {
  const d = $("question"), [non, si] = d.querySelectorAll("button"); $("titre-question").textContent = titre; $("titre-question").hidden = !titre; d.querySelector("p").textContent = texte; si.textContent = oui; non.textContent = sinon;
  // Sans attendre « close » : le navigateur le retient jusqu'à la prochaine image, et un jeu en 3D peut la faire attendre.
  non.onclick = () => { ok(false); d.close(); }; si.onclick = () => { ok(true); d.close(); }; d.onclose = () => d.open || ok(false); d.showModal();
});

/** « ecran » : cette page montre le salon à tout le monde, sans y jouer. */
const PAGE_ADMIN = /^\/admin(?:\/(jeux|reglages))?$/;
let moi = null, etat = null, ws = null, essais = 0, salon = null, ecran = false, choix = null, estAdmin = false, admin = null, debut = null;
const dire = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

// --- Où on est : / l'accueil, /s/CODE un salon, /e/CODE le même sur un grand écran, /admin la page admin
const neuf = { look: null };
export function aller(chemin) { if (location.pathname !== chemin) history.pushState(null, "", chemin); void situer(); }
addEventListener("popstate", () => void situer());
// Une page quittée peut rester en réserve dans le navigateur, connexion ouverte : on la ferme, et on repart à neuf si elle revient.
addEventListener("pagehide", () => { if (ws) { ws.onclose = null; ws.close(); } fermerCadre(); });
addEventListener("pageshow", (ev) => { if (ev.persisted) location.reload(); });
const grandEcran = () => document.documentElement.classList.toggle("tele", ecran);
async function situer() {
  if (PAGE_ADMIN.test(location.pathname)) return void montrerAdmin(); // sans l'attendre : admin.js attend lui-même la fin de ce fichier
  const [, quoi, code] = /^\/([se])\/([a-z]{4})$/i.exec(location.pathname) ?? [];
  // On revient de l'admin : le salon et le jeu n'ont pas bougé, derrière.
  if (cacherAdmin() && etat && code?.toUpperCase() === salon && (quoi === "e") === ecran) return void cadre?.f.focus();
  deconnecter(); salon = code?.toUpperCase() ?? null; ecran = quoi === "e"; grandEcran();
  if (salon && !(await api(`salon?code=${salon}`).catch((x) => (avis(x.message), null)))) { history.replaceState(null, "", "/"); salon = null; ecran = false; grandEcran(); }
  if (salon && (ecran || moi)) return connecter();
  accueil();
}
function accueil() {
  document.body.dataset.vue = "porte"; $("titre-porte").textContent = salon ? "On t'attend !" : "On joue à quoi ?"; $("invite").textContent = salon ? `Tu arrives dans le salon ${salon}. Dis-nous juste ton nom.` : "Crée un salon, invite tes amis, et choisissez un jeu ensemble.";
  $("valider").textContent = salon ? "Entrer dans le salon" : "Créer un salon"; $("rejoindre").hidden = !!salon; document.querySelector(".portes").hidden = !!salon; $("faute").textContent = "";
  if (moi && !$("nom").value) $("nom").value = moi.nom; if (!moi) $("nom").focus({ preventScroll: true });
}
/** Le pseudo et le ver sont enregistrés, puis on entre. */
async function entrerDans(trouver) {
  const boutons = document.querySelectorAll("#porte button"); $("faute").textContent = "";
  if (!$("nom").value.trim()) { $("faute").textContent = "Écris d'abord ton nom, juste au-dessus."; return $("nom").focus(); }
  boutons.forEach((b) => (b.disabled = true));
  try { const code = await trouver(); ({ moi } = await api("moi", { nom: $("nom").value, look: neuf.look })); sonner(); garde.ecrire("salon", code); if (salon === code) connecter(); else aller(`/s/${code}`); }
  catch (x) { $("faute").textContent = x.message; } finally { boutons.forEach((b) => (b.disabled = false)); }
}
$("entree").onsubmit = (ev) => { ev.preventDefault(); void entrerDans(async () => salon ?? (await api("salon", {})).code); };
$("rejoindre").onsubmit = (ev) => { ev.preventDefault(); void entrerDans(async () => (await api(`salon?code=${encodeURIComponent($("code").value.trim())}`)).code); };
$("ouvrir-ecran").onclick = async () => { try { const { code } = await api("salon", {}); sonner(); aller(`/e/${code}`); } catch (x) { avis(x.message); } };

// --- Inviter : le lien, le code, et un carré à scanner
const localement = /^(localhost|127\.|\[::1\])/.test(location.host);
function qr(texte) { const q = qrcode(0, "M"); q.addData(texte); q.make(); return `<div class="qr">${q.createSvgTag({ cellSize: 4, margin: 8, scalable: true })}</div>`; }
const lienSalon = () => `${location.origin}/s/${salon}`;
async function copier(texte, bouton) { try { await navigator.clipboard.writeText(texte); const avant = bouton.textContent; bouton.textContent = "Lien copié"; setTimeout(() => (bouton.textContent = avant), 1800); } catch { avis("Copie le lien à la main, juste à côté."); } }
$("inviter").onclick = () => {
  const d = $("invitation"), lien = lienSalon();
  d.innerHTML = `<div class="tete"><h2>Inviter dans le salon ${salon}</h2><button data-ferme>Fermer</button></div>
    <section><p>Envoie ce lien à tes amis. Il marche aussi les prochaines fois : gardez-le, c'est votre salon.</p><div class="colle"><input readonly value="${e(lien)}" aria-label="Lien du salon"><button class="fort" data-copie>Copier le lien</button></div>${navigator.share ? '<button data-partage>Partager…</button>' : ""}</section>
    <section class="scan">${qr(lien)}<div><h3>Sur place</h3><p>On scanne avec son téléphone, ou on tape <b>${salon}</b> sur ${e(location.host)}.</p>${localement ? '<p class="faute">Cette adresse ne marche que sur cet ordinateur. Ouvre le Hub avec son vrai nom pour inviter.</p>' : ""}</div></section>
    <section><h3>Sur une télé ou un beamer</h3><p>Le salon s'affiche en grand, avec le carré à scanner. C'est là que se jouent les jeux à un seul écran.</p><button data-ecran>Afficher sur une télé</button></section>`;
  d.onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; if ("ferme" in b.dataset) d.close(); if ("copie" in b.dataset) void copier(lien, b); if ("partage" in b.dataset) navigator.share({ title: "Le Hub", text: `On joue dans le salon ${salon}`, url: lien }).catch(() => {}); if ("ecran" in b.dataset) { open(`/e/${salon}`, "_blank"); d.close(); } };
  d.showModal();
};

// --- Le temps réel
function deconnecter() { clearTimeout(connecter.plusTard); if (ws) { ws.onclose = null; ws.close(); ws = null; } etat = null; fermerCadre(); coupure(null); musique.enJeu(false); $("vote").hidden = true; document.body.removeAttribute("style"); if ($("menu").open) $("menu").close(); }
function connecter() {
  deconnecter(); const u = new URL(`/temps-reel?${ecran ? "ecran" : "salon"}=${salon}${doigt && !ecran ? "&doigt" : ""}`, location.href); u.protocol = u.protocol.replace("http", "ws"); const s = (ws = new WebSocket(u));
  s.onopen = () => { essais = 0; coupure(null); };
  s.onmessage = (ev) => recevoir(JSON.parse(ev.data));
  s.onclose = async (ev) => {
    if (ws !== s) return; ws = null;
    if (ev.code === 4001) return ailleurs();
    if (ev.code === 4003) { sortir(); return avis("Tu ne peux plus entrer dans ce salon : demande au maître du salon."); }
    if (ev.code === 4004) { sortir(); return avis("Ce salon est fermé. Demande au maître du salon de l'ouvrir, dans son menu."); }
    if (ev.code === 4005) { sortir(); return avis("Le maître du salon a éteint les télés."); }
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
  if (m.t === "geste") return gestuer(m.qui, m.quoi);
  if (m.t === "fiche") return ouvrirCadre(m.partie, m.session);
  if (m.t === "erreur" || m.t === "avis") return avis(m.texte);
  if (m.t === "dehors") { sortir(); if (m.par) avis(`${m.par} t'a sorti du salon.${m.bloque ? "" : " Tu peux revenir avec le code."}`); }
}

// --- Le salon
const present = (id) => etat.gens.find((g) => g.id === id), jeuDe = (slug) => etat.jeux.find((j) => j.slug === slug), suisChef = () => !ecran && etat?.chef === moi?.id, nomChef = () => present(etat.chef)?.nom ?? "Quelqu'un";
export const COURONNE = '<svg class="couronne" viewBox="0 0 20 16" role="img" aria-label="maître du salon"><path d="M2 14V3l4.500 4L10 1l3.500 6L18 3v11z"/></svg>', COCHE = '<svg class="coche" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10.500l5 5L17 5"/></svg>';
/** « Léo, Mamie et Tom ». Au-delà de trois, on compte. */
const liste = (noms) => { const l = noms.length > 3 ? [...noms.slice(0, 2), `${noms.length - 2} autres`] : noms; return l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} et ${l.at(-1)}`; };
const gagnants = (b) => { const l = b.liste.filter((r) => r.rang === 1).map((r) => r.nom); return l.length > 1 ? `Égalité entre ${liste(l)} !` : `${l[0]} gagne !`; };
/** La couleur du jeu, un peu plus vive, puis assombrie juste ce qu'il faut pour que le texte blanc se lise toujours. */
function teinte(hex, clair) {
  let c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255); const gris = Math.min(...c) * 0.7; c = c.map((v) => v - gris); const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), lum = () => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  while (lum() > clair) for (let i = 0; i < 3; i++) c[i] *= 0.96;
  return `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;
}
const image = (j) => (j.vignette ? `background-image:url(/jeux/${j.slug}/${j.vignette})` : "");
const ver = (g, plus = "") => `<span class="ver${g.la ? "" : " absent"}" data-ver="${g.id}">${dessiner(g.look)}${plus}</span>`;

/** Le jeu qu'on regarde : le sien si on a touché une image, sinon celui du maître du salon. */
let vise = null;
function regarde() {
  if (etat.table) return jeuDe(etat.table.slug) ?? null;
  const j = jeuDe(vise ?? etat.regarde), l = ranger(); return l.includes(j) ? j : (l[0] ?? null);
}
/** On peut passer vite d'un jeu à l'autre : le salon n'apprend que celui où on s'arrête. */
function viser(slug) { if (vise === slug) return; vise = slug; clearTimeout(viser.dire); viser.dire = setTimeout(() => { if (vise === slug && etat && suisChef() && !etat.table) dire({ t: "regarder", slug }); }, 160); afficher(); }

function montrer(m) {
  const avant = etat; etat = m; if (!ecran) moi = m.moi;
  if (avant) {
    if (m.gens.length > avant.gens.length) musique.son("arrive"); else if (m.gens.length < avant.gens.length) musique.son("parti");
    if (m.table && m.table.slug !== avant.table?.slug && !m.table.enJeu) musique.son("table");
    if (avant.chef && m.chef && avant.chef !== m.chef) avis(suisChef() ? `Tu es maintenant le maître du salon. ${m.partie ? "La partie continue." : "C'est toi qui choisis le jeu."}` : `${nomChef()} est maintenant le maître du salon.${m.partie ? " La partie continue." : ""}`);
    if (avant.partie && avant.partie.id !== m.partie?.id) {
      // La question portait sur une partie qui n'existe plus.
      if ($("question").open) $("question").close();
      const nom = jeuDe(avant.table.slug)?.nom ?? "le jeu", expres = quittee === avant.partie.id;
      avis(m.partie ? "Nouvelle partie !" : m.table && m.table.slug !== avant.table.slug ? `On passe à ${jeuDe(m.table.slug)?.nom} !` : expres ? `Tu as quitté ${nom}. Te voilà au salon.` : m.table?.enJeu ? "La partie continue sans toi." : m.table ? "La partie est terminée." : suisChef() || ecran ? `${nom} est arrêté : retour au salon.` : `${nomChef()} a arrêté ${nom} : tout le monde revient au salon.`);
    }
  }
  // Un jeu vient d'être choisi ou quitté : on oublie ce qu'on regardait de son côté.
  if (avant?.table?.slug !== m.table?.slug) { regle = null; vise = m.table?.slug && suisChef() ? m.table.slug : null; }
  if (!vise && m.regarde && m.regarde !== avant?.regarde && !ranger().some((j) => j.slug === m.regarde)) rayon = "tout";
  if ($("mur").open && (avant?.table?.slug !== m.table?.slug || !avant?.partie !== !m.partie)) $("mur").close();
  if (!m.partie) fermerCadre(); else if (cadre?.id !== m.partie.id) { if (attendue !== m.partie.id) { attendue = m.partie.id; dire({ t: "entrer" }); } } else majCadre(m.partie);
  document.body.dataset.vue = m.partie ? "jeu" : "salle"; musique.enJeu(!!m.partie);
  afficher(); voter(); if ($("menu").open) menu();
}
function afficher() {
  const t = etat.table, j = regarde(), hall = $("hall"), vide = ecran && !etat.gens.length;
  hall.classList.toggle("choisi", !!t); hall.classList.toggle("vide", vide); hall.classList.toggle("sans", !etat.jeux.length);
  document.body.style.setProperty("--fond", vide || !j ? "" : teinte(j.couleur, 0.05)); document.body.style.setProperty("--vif", vide || !j ? "" : teinte(j.couleur, 0.115));
  document.querySelectorAll("[data-code]").forEach((x) => (x.textContent = salon)); document.querySelectorAll("[data-adresse]").forEach((x) => (x.textContent = location.host));
  peindre($("image"), t && j ? `<div style="${image(j)}">${j.vignette ? "" : e(j.nom[0])}</div>` : "");
  peindre($("qui"), vide ? "" : t ? e(j?.nom ?? t.slug) : `${COURONNE}<span>${suisChef() ? "À toi de choisir le jeu" : `${e(nomChef())} choisit le jeu`}</span>`);
  peindre($("tetes"), etat.gens.slice(0, 6).map((g) => dessiner(g.look)).join(""));
  if (ecran) { const q = document.querySelector("[data-qr]"); if (q.dernier !== salon) { q.dernier = salon; q.innerHTML = qr(lienSalon()); if (localement) avis("Ouvre le Hub avec son vrai nom, pas « localhost » : sinon les téléphones ne le trouveront pas."); } }
  peindre($("texte"), vide ? `<h1>Prenez vos téléphones</h1><p>Scannez le carré avec l'appareil photo, ou allez sur <b>${e(location.host)}</b> et tapez le code. Le premier arrivé choisit le jeu.</p>` : t ? preparer(t, j) : choisir(j));
  if (t) peindre($("bande"), bande(t)); else if (!vide) roue(j); if ($("mur").open) mur();
  // Le premier jeu montré ne change plus sous les yeux du maître du salon quand quelqu'un arrive.
  if (suisChef() && !t && !etat.regarde && j) dire({ t: "regarder", slug: j.slug });
}

const entre = (x, y) => (x === y ? `${x}` : `${x} à ${y}`), majuscule = (x) => x[0].toUpperCase() + x.slice(1);
const NIVEAU = { facile: "On comprend tout de suite", moyen: "Une partie pour apprendre", exigeant: "Quelques parties pour apprendre" }, CAMPS = { chacun: "Chacun pour soi", equipes: "En équipes", ensemble: "Tous ensemble" };
const surQuoi = (j) => (j.ecran === "commun" ? "Télé et téléphones" : j.telephone ? "Ordinateur ou téléphone" : "Ordinateur");
/** Ce qu'on veut savoir avant de choisir : à combien, combien de temps, si c'est dur, et sur quoi. */
const faits = (j) => `<dl class="reperes"><div><dt>Joueurs</dt><dd>${entre(j.min, j.max)}</dd></div>${j.duree ? `<div><dt>Minute${j.duree.max > 1 ? "s" : ""}</dt><dd>${entre(j.duree.min, j.duree.max)}</dd></div>` : ""}${j.niveau ? `<div><dt>Niveau</dt><dd>${majuscule(j.niveau)}</dd></div>` : ""}<div><dt>Se joue sur</dt><dd>${surQuoi(j)}</dd></div></dl>`;
/** Ceux qui sont sur un téléphone alors que le jeu demande un ordinateur. */
const sansClavier = (j) => (j.ecran === "chacun" && !j.telephone ? etat.gens.filter((g) => g.tel) : []);
const dedans = (x, n) => !!x && n >= x.min && n <= x.max;

// --- Les rayons : de quoi trouver parmi beaucoup de jeux. Un rayon vide, ou qui contiendrait tout, ne se montre pas.
const RAYONS = { tout: ["Tous", () => true], envies: ["Envies", (j) => etat.gens.some((g) => g.envie === j.slug)], court: ["Vite fait", (j) => j.duree?.max <= 10], facile: ["Faciles", (j) => j.niveau === "facile"], tel: ["Téléphone", (j) => j.telephone && j.ecran === "chacun"], tele: ["Télé", (j) => j.ecran === "commun"] };
let rayon = "tout";
const dansRayon = (r) => RAYONS[r]?.[1] ?? ((j) => j.genres.includes(r.slice(2)));
function rayons() {
  const genres = [...new Set(etat.jeux.flatMap((j) => j.genres))].sort((a, b) => a.localeCompare(b, "fr")).map((g) => [`g:${g}`, majuscule(g)]);
  return [...Object.entries(RAYONS).map(([r, [nom]]) => [r, nom]), ...genres].map(([r, nom]) => ({ r, nom, n: etat.jeux.filter(dansRayon(r)).length })).filter((x) => x.r === "tout" || x.r === rayon || (x.n && x.n < etat.jeux.length));
}
const puces = () => { const l = rayons(); return l.length < 2 ? "" : l.map((x) => `<button data-rayon="${e(x.r)}" data-cle="r-${e(x.r)}" aria-pressed="${rayon === x.r}">${e(x.nom)} <small>${x.n}</small></button>`).join(""); };
function changerRayon(r) { rayon = r; $("chercher").value = ""; const l = ranger(), j = jeuDe(vise ?? etat.regarde); if (!etat.table && !l.includes(j)) viser(l[0].slug); else afficher(); }
for (const id of ["filtres", "filtres-mur"]) $(id).onclick = (ev) => { const b = ev.target.closest("[data-rayon]"); if (b) changerRayon(b.dataset.rayon); };

// --- L'ordre des jeux. « Pour vous » met devant ceux qui vont au nombre de gens et à leurs appareils.
const TRIS = { vous: "Pour vous", court: "Les plus courts", simple: "Les plus simples", nombreux: "Les plus nombreux", nom: "De A à Z" };
let tri = "vous"; $("tri").innerHTML = Object.entries(TRIS).map(([v, n]) => `<option value="${v}">${n}</option>`).join("");
function ranger(r = rayon) {
  if (r !== "tout" && !etat.jeux.some(dansRayon(r))) r = rayon = "tout";
  const n = etat.gens.length, note = (j) => (j.enLigne ? 0 : 100) + (dedans(j, n) ? 0 : 40) + (sansClavier(j).length ? 20 : 0) + (j.ecran === "commun" && !etat.ecrans ? 10 : 0) + (dedans(j.ideal, n) ? 0 : 2);
  const cle = { court: (j) => j.duree?.max ?? 999, simple: (j) => (Object.keys(NIVEAU).indexOf(j.niveau) + 4) % 4, nombreux: (j) => -j.max, nom: () => 0 }[tri] ?? note;
  return etat.jeux.filter(dansRayon(r)).sort((a, b) => cle(a) - cle(b) || (tri === "nom" ? 0 : (a.duree?.max ?? 999) - (b.duree?.max ?? 999)) || a.nom.localeCompare(b.nom, "fr"));
}
$("tri").onchange = (ev) => { tri = ev.target.value; afficher(); };
/** « serre » : un nom long tient sur deux lignes. */
const titre = (x, serre = false) => `<h1 style="--n:${x.length < 17 ? Math.max(9, x.length) : Math.max(serre ? 0.64 * x.length : 0, 1.35 * Math.max(8, ...x.split(" ").map((m) => m.length)))}">${e(x).replace(/ ([?!:])/g, "\u00a0$1")}</h1>`;
/** Ce qui peut coincer avec ce jeu, dit avant de le choisir. */
function souci(j) {
  const n = etat.gens.length;
  if (!j.enLigne) return "Ce jeu redémarre, un instant.";
  if (j.ecran === "commun" && !etat.ecrans) return "Il lui faut une télé ou un beamer : ouvre le menu, puis « Montrer sur une télé ».";
  if (n < j.min) return `Il faut être au moins ${j.min}.${suisChef() && n < 2 ? " Invite quelqu'un !" : ""}`;
  if (n > j.max) return `Vous êtes ${n} : ${n - j.max > 1 ? `${n - j.max} personnes devront` : "quelqu'un devra"} regarder.`;
  const l = sansClavier(j), moiAussi = l.some((g) => g.id === moi?.id); if (l.length) return moiAussi ? "Tu es sur un téléphone : ce jeu demande un ordinateur." : `${liste(l.map((g) => g.nom))} ${l.length > 1 ? "sont" : "est"} sur un téléphone : ce jeu demande un ordinateur.`;
  return doigt && !ecran && j.paysage ? "Tourne ton téléphone sur le côté pour jouer." : "";
}
const COMMENT = '<button data-fait="fiche" data-cle="fiche">Comment on joue ?</button>';
/** On n'a pas encore de jeu : le maître du salon choisit, les autres disent leur envie. */
function choisir(j) {
  if (!j) return `<div class="dit">${titre("Aucun jeu")}<p>${estAdmin ? "Ajoute le premier depuis le menu, « Admin »." : "L'admin doit d'abord en ajouter un."}</p></div>`;
  const s = souci(j), envie = !ecran && present(moi.id)?.envie === j.slug;
  return `<div class="dit">${titre(j.nom, true)}<p>${e(j.description)}</p></div><div class="agir">${faits(j)}${s ? `<p class="souci">${s}</p>` : ""}${ecran ? "" : `<div class="rangee">${suisChef() ? `<button class="fort" data-fait="choisir" data-cle="agir" ${j.enLigne ? "" : "disabled"}>Jouer à ${j.nom.length > 20 ? "ce jeu" : e(j.nom)}</button>` : `<button class="fort" data-fait="envie" data-cle="agir" aria-pressed="${envie}">${envie ? "Je n'ai plus envie de celui-ci" : "J'ai envie de celui-ci"}</button>`}${COMMENT}</div>${suisChef() || (s && !envie) ? "" : `<p class="note">${envie ? `${e(nomChef())} voit ton ver posé sur ce jeu.` : `Fais tourner les jeux pour les découvrir. ${e(nomChef())} décide.`}</p>`}`}</div>`;
}
/** Le jeu dont le maître du salon a ouvert les réglages. */
let regle = null;
/** Le jeu est choisi : une phrase dit ce qu'on attend, et de qui. */
function preparer(t, j) {
  const chef = suisChef(), la = ecran ? null : moi.id, pret = t.prets.includes(la), passe = t.passe.includes(la), attendus = etat.gens.filter((g) => !t.prets.includes(g.id) && !t.passe.includes(g.id)), autres = attendus.filter((g) => g.id !== la).map((g) => g.nom), moiAussi = attendus.some((g) => g.id === la), seul = etat.gens.length < 2;
  const changer = chef ? `<button data-fait="salle" data-cle="salle">${t.enJeu ? "Arrêter la partie" : "Changer de jeu"}</button>` : "", jouent = t.places.map((p) => present(p.id)?.nom).filter(Boolean);
  if (t.enJeu) return `${titre("La partie est en cours")}<p>${ecran ? `Pour jouer aussi, scanne le carré.` : t.fermee ? `${e(t.fermee)} Tu joueras la prochaine.` : `${e(liste(jouent))} ${jouent.length > 1 ? "jouent" : "joue"} en ce moment. Tu peux entrer quand tu veux.`}</p>${ecran ? "" : `<div class="rangee">${t.fermee ? "" : '<button class="fort" data-fait="pret" data-cle="agir">Rejoindre la partie</button>'}${changer}</div>`}`;
  const bilan = t.bilan && !t.prets.length, phrase = t.blocage && !moiAussi ? (etat.gens.length - t.passe.length > j?.max ? "Qui regarde cette fois ?" : "Pas encore possible") : bilan ? gagnants(t.bilan) : !attendus.length ? "C'est parti…" : moiAussi ? (autres.length && t.prets.length ? `On n'attend plus que toi et ${autres.length > 2 ? `${autres.length} autres` : liste(autres)}` : t.prets.length ? "On n'attend plus que toi" : "Prêt à jouer ?") : `On attend ${liste(autres)}`;
  const suite = t.blocage ? `<p class="souci">${e(t.blocage)}</p>` : `<p>${bilan ? "Pour rejouer, dites que vous êtes prêts." : passe ? "Tu regardes cette fois. Tu peux changer d'avis." : pret ? "Tu es prêt. Ça démarre tout seul quand tout le monde l'est." : seul && !ecran ? "Tu peux jouer seul, ou attendre tes amis." : "Ça démarre tout seul quand tout le monde est prêt."}</p>`;
  const options = j?.options.length ? (chef && regle === j.slug ? `<div class="reglages">${j.options.map((o) => `<label>${e(o.nom)}<select data-option="${e(o.id)}" data-cle="o-${e(o.id)}">${o.choix.map((c) => `<option value="${e(c.valeur)}" ${t.options[o.id] === c.valeur ? "selected" : ""}>${e(c.nom)}</option>`).join("")}</select></label>`).join("")}</div>` : `<p class="faits">${j.options.map((o) => `${e(o.nom)}\u00a0: ${e(o.choix.find((c) => c.valeur === t.options[o.id])?.nom)}`).join(", ")}${chef ? ' <button data-fait="regler" data-cle="regler">Changer les réglages</button>' : ""}</p>`) : "";
  return `${titre(phrase)}${suite}${!bilan && j && regle !== j.slug ? `<p class="but">${j.but ? `<b>Le but</b> ${e(j.but)}` : e(j.description)}${ecran ? "" : ` ${COMMENT}`}</p>` : ""}${options}${ecran ? "" : `<div class="rangee">${pret ? "" : `<button class="fort" data-fait="pret" data-cle="agir">${bilan ? "Rejouer" : passe ? "Finalement, je joue" : seul && !t.blocage ? "Jouer tout seul" : "Je suis prêt"}</button>`}${seul ? '<button data-fait="inviter">Inviter des amis</button>' : passe ? "" : '<button data-fait="passer" data-cle="passer">Je regarde cette fois</button>'}${chef && t.prets.length && autres.length ? `<button data-fait="commencer">Commencer sans ${autres.length > 2 ? `les ${autres.length} autres` : e(liste(autres))}</button>` : ""}${changer}</div>`}`;
}
/** Les vers du salon, en rang : grands quand ils sont prêts. */
function bande(t) {
  const rang = (g) => (t.bilan && !t.prets.length ? t.bilan.liste.find((r) => r.id === g.id) : null), etatDe = (g) => { const r = rang(g); return !g.la ? ["loin", "déconnecté"] : t.enJeu ? (t.places.some((p) => p.id === g.id) ? ["pret", "joue"] : ["", "ne joue pas"]) : t.passe.includes(g.id) ? ["", "regarde"] : t.prets.includes(g.id) ? ["pret", `${COCHE}prêt`] : r ? [r.rang === 1 ? "pret" : "", `${r.rang === 1 ? "1er" : `${r.rang}e`}${r.score === null ? "" : `, ${Math.round(r.score * 100) / 100}`}`] : ["", "pas encore"]; };
  return etat.gens.map((g) => { const [c, mot] = etatDe(g); return `<button class="${c}" data-gens="${g.id}" data-cle="g-${g.id}"><b>${g.id === etat.chef ? COURONNE : ""}${e(g.nom)}</b><small>${mot}</small>${ver(g)}</button>`; }).join("");
}
/** La fiche complète d'un jeu : tout vient de son hub/jeu.json. */
async function ouvrirFiche(j) {
  if (!j) return; const f = $("fiche"), detail = await api(`jeu?slug=${j.slug}`).catch((x) => (avis(x.message), null)); if (!detail) return;
  const tactile = doigt && detail.commandes.some((c) => c.telephone), touche = (c) => (tactile ? c.telephone : c.ordinateur), commandes = detail.commandes.filter(touche);
  const ligne = (nom, quoi, plus = "") => (quoi ? `<div><dt>${nom}</dt><dd>${quoi}${plus ? `<small>${plus}</small>` : ""}</dd></div>` : "");
  f.style.setProperty("--vif", teinte(j.couleur, 0.115)); f.innerHTML = `<header><div class="image-fiche" style="${image(j)}">${j.vignette ? "" : e(j.nom[0])}</div><div><h2>${e(j.nom)}</h2><p>${e(j.description)}</p></div><button data-ferme>Fermer</button></header>
    <dl class="carte-id">${ligne("Joueurs", entre(j.min, j.max), [j.ideal && `mieux à ${entre(j.ideal.min, j.ideal.max)}`, j.robots && "robots pour compléter"].filter(Boolean).join(", "))}${ligne("Durée", j.duree && `${entre(j.duree.min, j.duree.max)} min`)}${ligne("Niveau", j.niveau && majuscule(j.niveau), NIVEAU[j.niveau])}${ligne("Genre", j.genres.length && majuscule(j.genres.join(", ")), CAMPS[j.camps])}${ligne("Se joue sur", surQuoi(j), j.paysage ? "téléphone couché" : "")}${ligne("En retard ?", j.enCours ? "On peut entrer" : "Trop tard", j.enCours ? "même quand c'est commencé" : "il faut être là au début")}</dl>
    ${j.but ? `<p class="le-but"><b>Le but</b> ${e(j.but)}</p>` : ""}
    <div class="colonnes">${detail.regles.length ? `<section><h3>Les règles</h3><ul>${detail.regles.map((x) => `<li>${e(x)}</li>`).join("")}</ul></section>` : ""}${commandes.length ? `<section><h3>${tactile ? "Avec les doigts" : "Les touches"}</h3><dl class="touches">${commandes.map((c) => `<div><dt>${e(c.action)}</dt><dd>${e(touche(c))}</dd></div>`).join("")}</dl></section>` : ""}</div>`;
  if (!f.open) f.showModal(); f.scrollTop = 0;
}
$("fiche").onclick = (ev) => { if (ev.target === $("fiche") || ev.target.closest("[data-ferme]")) $("fiche").close(); };
/** Les vers posés sur le jeu qui leur fait envie. */
const poses = (j) => { const l = etat.gens.filter((g) => g.envie === j.slug); return l.slice(0, 5).map((g) => ver(g)).join("") + (l.length > 5 ? `<b>+${l.length - 5}</b>` : ""); };
const enviesDe = (j) => { const l = etat.gens.filter((g) => g.envie === j.slug).map((g) => g.nom); return l.length ? `, envie de ${liste(l)}` : ""; };
const temps = (j) => `${j.duree ? `${entre(j.duree.min, j.duree.max)} min, ` : ""}${entre(j.min, j.max)} joueur${j.max > 1 ? "s" : ""}`;
/** La roue : le jeu qu'on regarde au milieu, les suivants et les précédents de chaque côté. */
const scene = vitrine($("jeux"), { arrive: viser });
function roue(ici) {
  const l = ranger(); peindre($("filtres"), puces()); $("scene").classList.toggle("seul", l.length < 2); $("hasard").hidden = $("tout-voir").hidden = etat.jeux.length < 2; $("combien").textContent = etat.jeux.length;
  scene.montrer(l, ici?.slug, (j) => `<button class="carte-jeu" data-slug="${j.slug}" data-image="${j.vignette ? `/jeux/${j.slug}/${j.vignette}` : ""}"><span class="poses"></span><span class="vignette" style="--c:${teinte(j.couleur, 0.115)}">${j.vignette ? "" : e(j.nom[0])}</span><span class="nom">${e(j.nom)}</span></button>`);
  for (const j of l) { const b = scene.carte(j.slug), milieu = j === ici; b.classList.toggle("hors", !j.enLigne || !dedans(j, etat.gens.length)); b.setAttribute("aria-pressed", milieu); b.tabIndex = milieu ? 0 : -1; b.setAttribute("aria-label", `${j.nom}${enviesDe(j)}${milieu ? ", comment on joue ?" : ""}`); peindre(b.querySelector(".poses"), poses(j)); }
}
$("avant").onclick = () => scene.pas(-1); $("apres").onclick = () => scene.pas(1);
$("jeux").onclick = (ev) => {
  const b = ev.target.closest("[data-slug]"); if (!b || ecran) return;
  // Au clavier ou à la télécommande : une fois pour regarder, une deuxième pour choisir. À la souris ou au doigt, celui du milieu ouvre sa fiche.
  if (regarde()?.slug !== b.dataset.slug) return viser(b.dataset.slug); if (ev.detail) void ouvrirFiche(regarde()); else document.querySelector("#texte [data-cle=agir]")?.click();
};
// Les flèches passent d'un jeu à l'autre.
addEventListener("keydown", (ev) => {
  const sens = { ArrowLeft: -1, ArrowRight: 1 }[ev.key]; if (!sens || ecran || document.body.dataset.vue !== "salle" || etat?.table || document.querySelector("dialog[open]") || ev.target.matches?.("input, select")) return;
  ev.preventDefault(); scene.pas(sens); scene.carte(regarde()?.slug)?.focus({ preventScroll: true });
});
/** On ne sait pas quoi prendre : la roue tourne, et s'arrête sur un jeu qui va aux gens présents. */
$("hasard").onclick = async () => {
  const ici = regarde(), autres = ranger().filter((j) => j !== ici && j.enLigne), bons = autres.filter((j) => dedans(j, etat.gens.length) && !sansClavier(j).length && (j.ecran === "chacun" || etat.ecrans)), l = bons.length ? bons : autres; if (!l.length || scene.occupee) return;
  const { slug } = l[Math.floor(Math.random() * l.length)]; $("hall").classList.add("tourne"); const arrive = await scene.tourner(slug); $("hall").classList.remove("tourne"); if (arrive && etat && !etat.table && jeuDe(slug)) { musique.son("table"); viser(slug); }
};

// --- Le mur : tous les jeux d'un coup, avec les mêmes rayons, un tri, et de quoi chercher un nom
const plat = (x) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function mur() {
  const mots = plat($("chercher").value).split(/\s+/).filter(Boolean), ici = regarde(), l = ranger().filter((j) => { const t = plat(`${j.nom} ${j.genres.join(" ")} ${j.description}`); return mots.every((m) => t.includes(m)); }); $("tri").value = tri;
  peindre($("filtres-mur"), puces());
  peindre($("tous"), (l.map((j) => `<button class="tuile${j.enLigne && dedans(j, etat.gens.length) ? "" : " hors"}" data-slug="${j.slug}" data-cle="t-${j.slug}" aria-pressed="${ici === j}" aria-label="${e(`${j.nom}, ${temps(j)}${enviesDe(j)}`)}"><span class="vignette" style="--c:${teinte(j.couleur, 0.115)}">${j.vignette ? `<img src="/jeux/${j.slug}/${j.vignette}" alt="" loading="lazy">` : e(j.nom[0])}</span><span class="poses">${poses(j)}</span><b>${e(j.nom)}</b><small>${temps(j)}</small></button>`).join("") || `<p>Aucun jeu trouvé pour « ${e($("chercher").value)} ».</p>`) + (estAdmin && !mots.length && !ecran ? '<button class="tuile ajout" data-ajout data-cle="ajout"><span class="vignette">+</span><b>Ajouter un jeu</b></button>' : ""));
}
function ouvrirMur() { $("chercher").value = ""; mur(); $("mur").showModal(); $("mur").scrollTop = 0; if (doigt) $("fermer-mur").focus(); else $("chercher").focus(); $("tous").querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest" }); }
$("tout-voir").onclick = ouvrirMur; $("fermer-mur").onclick = () => $("mur").close();
$("chercher").oninput = () => { if ($("chercher").value) rayon = "tout"; mur(); }; $("mur").addEventListener("close", () => { if (etat) afficher(); });
$("chercher").onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); $("tous").querySelector("[data-slug]")?.click(); } };
$("tous").onclick = (ev) => {
  const b = ev.target.closest("button"); if (!b) return; if ("ajout" in b.dataset) { $("mur").close(); return void ouvrirAdmin("jeux"); }
  const { slug } = b.dataset; if (etat.partie) { $("mur").close(); return void sortirDuJeu("choisir", slug); }
  const aller = () => { $("mur").close(); viser(slug); };
  // L'image touchée s'envole vers le milieu de la roue.
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return aller();
  const depart = b.querySelector(".vignette"); depart.style.viewTransitionName = "couverture"; let arrivee;
  const vol = document.startViewTransition(() => { depart.style.viewTransitionName = ""; aller(); scene.poser(); arrivee = scene.carte(slug)?.querySelector(".vignette"); if (arrivee) arrivee.style.viewTransitionName = "couverture"; });
  vol.finished.finally(() => { if (arrivee) arrivee.style.viewTransitionName = ""; });
};
$("texte").onclick = (ev) => {
  const f = ev.target.closest("[data-fait]")?.dataset.fait, j = regarde(); if (!f) return;
  if (f === "inviter") return $("inviter").click(); if (f === "regler") { regle = j.slug; afficher(); return document.querySelector("[data-option]").focus(); }
  if (f === "fiche") return ouvrirFiche(j); if (f === "salle") return etat.table?.enJeu ? void sortirDuJeu("quitter") : dire({ t: "salle" });
  musique.son("table"); dire(f === "choisir" || f === "envie" ? { t: f, slug: j.slug } : { t: f });
};
$("texte").onchange = (ev) => { const s = ev.target.closest("[data-option]"); if (s) dire({ t: "option", id: s.dataset.option, valeur: s.value }); };

// Toucher son ver le fait bouger, chez tout le monde. Toucher celui d'un autre ouvre sa ligne dans le menu.
const GESTES = { salut: "👋", rire: "😂", coeur: "❤️", danse: "", saute: "" };
$("bande").onclick = (ev) => { const q = ev.target.closest("[data-gens]")?.dataset.gens; if (!q || ecran) return; if (q !== moi.id) { ouvert = q; return ouvrirMenu(); } const l = Object.keys(GESTES); dire({ t: "geste", quoi: l[Math.floor(Math.random() * l.length)] }); };
function gestuer(qui, quoi) {
  if (!(Object.hasOwn(GESTES, quoi))) return;
  for (const v of document.querySelectorAll(`#hall [data-ver="${qui}"]`)) { const c = GESTES[quoi] ? "saute" : quoi; v.classList.remove("saute", "danse"); void v.offsetWidth; v.classList.add(c); if (GESTES[quoi]) { const b = document.createElement("i"); b.className = "bulle"; b.textContent = GESTES[quoi]; v.append(b); setTimeout(() => b.remove(), 1800); } setTimeout(() => v.classList.remove(c), quoi === "danse" ? 3000 : 700); }
}

// --- Le menu : le même partout, avant et pendant le jeu
let ouvert = null;
function menu() {
  const chef = suisChef(), enJeu = !!etat.partie, j = jeuDe(etat.table?.slug); $("continuer").textContent = enJeu && !ecran ? "Continuer à jouer" : "Fermer";
  if (moi && !ecran) { peindre($("moi-ver"), dessiner(moi.look)); $("moi-nom").textContent = moi.nom; }
  const suivants = ranger("tout").filter((x) => x !== j && x.enLigne);
  // Les mêmes mots et les mêmes images que dans la barre du haut, dans le même ordre.
  const geste = (m, comme, nom, suite, plus = "") => `<button class="ligne imagee ${plus}" data-m="${m}">${$(comme).querySelector("svg").outerHTML}<b>${nom}</b><span>${suite}</span></button>`;
  peindre($("menu-jeu"), (enJeu ? geste("quitter", "retour", "Quitter le jeu", suiteDeQuitter(), "quitter-jeu") : "") + (enJeu && (chef || ecran) ? geste("rejouer", "rejouer", finie() ? "Rejouer" : "Recommencer", `${e(j.nom)} repart tout de suite depuis le début, pour tout le monde.`) : "") + (enJeu && j && !ecran ? geste("fiche", "aide-jeu", "Comment on joue ?", "Le but, les règles et les touches.") : "") + (enJeu && (chef || ecran) ? `${chef && suivants.length ? `<section class="passer"><h2>Passer à un autre jeu</h2><div>${suivants.slice(0, 6).map((x) => `<button data-m="suivant" data-slug="${x.slug}"><span class="vignette" style="--c:${teinte(x.couleur, 0.115)};${image(x)}">${x.vignette ? "" : e(x.nom[0])}</span>${e(x.nom)}</button>`).join("")}</div>${suivants.length > 6 ? '<button data-m="mur">Voir tous les jeux</button>' : ""}</section>` : ""}` : enJeu ? `<p class="note">Seul le maître du salon, ${e(nomChef())}, peut recommencer ou changer de jeu pour tout le monde.</p>` : ""));
  peindre($("menu-gens"), (!ecran && etat.gens.length > 1 ? `<p class="note">Touche un nom pour ${chef ? "lui donner ta place de maître, ou le sortir du salon" : "le proposer comme maître du salon"}.</p>` : "") + etat.gens.map((g) => {
    const lui = g.id !== moi?.id, sur = ouvert === g.id && lui && !ecran;
    return `<div class="personne${sur ? " sur" : ""}"><button data-m="ouvrir" data-qui="${g.id}" data-cle="p-${g.id}" ${lui && !ecran ? `aria-expanded="${sur}"` : "disabled"}>${ver(g)}<b>${e(g.nom)}${lui ? "" : " (toi)"}</b>${g.id === etat.chef ? `<span class="maitre">${COURONNE}maître</span>` : g.la ? "" : '<span class="note">déconnecté</span>'}</button>
      ${sur ? (chef ? `<button data-m="nommer" data-qui="${g.id}">Donner le rôle de maître à ${e(g.nom)}</button><button class="rouge" data-m="sortir" data-qui="${g.id}">Sortir ${e(g.nom)} du salon</button><label class="case"><input type="checkbox" id="bloquer">Ne plus laisser revenir ${e(g.nom)}</label>` : g.id === etat.chef ? `<p class="note">${e(g.nom)} choisit les jeux. Pour changer, propose quelqu'un d'autre : tout le salon vote.</p>` : `<button data-m="proposer" data-qui="${g.id}">Proposer ${e(g.nom)} comme maître du salon</button>`) : ""}</div>`;
  }).join("") + (!chef && !ecran && etat.gens.length > 1 ? '<button class="ligne" data-m="proposer" data-qui="moi"><b>Je veux être le maître du salon</b><span>Tout le monde vote, il faut plus de la moitié.</span></button>' : "") + (etat.bloques ?? []).map((b) => `<div class="personne"><button data-m="debloquer" data-qui="${b.id}"><b>${e(b.nom)}</b><span class="note">Laisser revenir</span></button></div>`).join("")
    + (chef && !ecran ? `<button class="ligne" data-m="fermer"><b>${etat.ferme ? "Rouvrir le salon" : "Fermer le salon"}</b><span>${etat.ferme ? "Il est fermé : personne de nouveau ne peut entrer." : "Plus personne de nouveau ne peut entrer, même avec le code."}</span></button>${etat.ecrans ? `<button class="ligne" data-m="eteindre"><b>Éteindre ${etat.ecrans > 1 ? `les ${etat.ecrans} télés` : "la télé"}</b><span>Le salon n'est plus affiché sur grand écran.</span></button>` : ""}` : ""));
}
function ouvrirMenu() { menu(); void scores(); if (!$("menu").open) $("menu").showModal(); document.querySelector("#menu .sur")?.scrollIntoView({ block: "center" }); }
document.querySelectorAll("[data-menu]").forEach((b) => (b.onclick = () => { ouvert = null; ouvrirMenu(); }));
// Un clic à côté le ferme.
$("menu").onclick = (ev) => {
  if (ev.target === $("menu") || ev.target.closest("[data-ferme]")) return $("menu").close();
  const b = ev.target.closest("[data-m]"); if (!b) return; const { m, qui, slug } = b.dataset;
  if (m === "ouvrir") { ouvert = ouvert === qui ? null : qui; return menu(); }
  if (m === "mur") { $("menu").close(); return ouvrirMur(); } if (m === "fiche") { $("menu").close(); return void ouvrirFiche(jeuDe(etat.table?.slug)); } if (m === "quitter" || m === "rejouer") return void sortirDuJeu(m); if (m === "suivant") return void sortirDuJeu("choisir", slug);
  dire({ t: m, qui: qui === "moi" ? moi.id : qui, ...(m === "sortir" && { bloquer: $("bloquer").checked }), ...(m === "fermer" && { v: !etat.ferme }) }); if (m === "proposer") $("menu").close();
};
$("menu-inviter").onclick = () => { $("menu").close(); $("inviter").click(); };
$("sur-tele").onclick = () => { open(`/e/${salon}`, "_blank"); $("menu").close(); };
$("partir").onclick = async () => {
  if (ecran) return aller("/"); $("menu").close();
  if (etat.partie && !(await demander(etat.gens.some((g) => g.la && g.id !== moi.id) ? "Tu reviens à la page d'accueil. La partie continue sans toi." : "Tu reviens à la page d'accueil, et la partie s'arrête.", "Quitter le salon", `Quitter le salon ${salon} ?`, "Continuer à jouer"))) return;
  dire({ t: "partir" }); aller("/");
};
async function scores() {
  const j = etat?.table && jeuDe(etat.table.slug); $("titre-scores").textContent = j ? `Classement ${j.nom}` : "Classement du salon";
  const l = await api(`classement?salon=${salon}${j ? `&jeu=${j.slug}` : ""}`).catch(() => []);
  peindre($("scores"), l.length ? l.map((x) => `<li><b>${e(x.nom)}</b><span>${x.points} point${x.points > 1 ? "s" : ""}</span></li>`).join("") : `<li class="note">Personne n'a encore joué${j ? " à ce jeu" : ""}. On gagne un point par joueur battu.</li>`);
}

// --- Le vote pour un autre maître du salon
function voter() {
  const v = etat.vote, qui = v && present(v.qui), ici = !ecran && moi.id, deja = v && (v.oui.includes(ici) || v.non.includes(ici)); $("vote").hidden = !qui; if (!qui) return;
  if (voter.vu !== `${v.qui}${v.par}`) { voter.vu = `${v.qui}${v.par}`; if ($("menu").open) $("menu").close(); musique.son("table"); }
  const reste = v.faut - v.oui.length;
  peindre($("vote"), `${ver(qui)}<div><h2>${qui.id === ici ? "Tu deviens" : `${e(qui.nom)} devient`} maître du salon ?</h2><p>${v.par === v.qui ? "" : `${e(present(v.par)?.nom ?? "Quelqu'un")} le propose. `}${v.oui.length} oui sur ${v.votants.length}, il en faut encore ${reste}.</p></div>${ecran ? "" : deja ? `<p class="fait">Tu as dit ${v.oui.includes(ici) ? "oui" : "non"}</p>` : !v.votants.includes(ici) ? '<p class="fait">Tu viens d\'arriver, tu ne votes pas cette fois</p>' : '<div class="rangee"><button class="fort" data-voix="oui">Oui</button><button data-voix="non">Non</button></div>'}`);
}
$("vote").onclick = (ev) => { const x = ev.target.closest("[data-voix]")?.dataset.voix; if (x) dire({ t: "voter", oui: x === "oui" }); };

// --- Le jeu, dans son cadre
let cadre = null, attendue = null, quittee = null;
const BAC = "allow-scripts allow-forms allow-popups allow-pointer-lock allow-downloads";
function ouvrirCadre(p, session) {
  if (!p || etat.partie?.id !== p.id || cadre?.id === p.id) return;
  fermerCadre(true); const f = document.createElement("iframe"), soi = p.role === "ecran" ? { id: "ecran", nom: "Grand écran", couleur: "#f0b429", hote: true } : p.joueurs.find((j) => j.id === moi.id);
  // Le nom de la fenêtre porte tout ce que le jeu doit savoir : il le lit avant même de charger (voir cadre.js).
  f.name = JSON.stringify({ partie: p.id, role: p.role, moi: soi, joueurs: p.joueurs, options: p.options, code: p.code, manche: p.manche, local: garde.lire(`jeu:${p.slug}`, {}), session });
  f.setAttribute("sandbox", BAC); f.allow = "autoplay *; fullscreen *; gamepad *; clipboard-write *; screen-wake-lock *"; f.title = jeuDe(p.slug)?.nom ?? p.slug;
  f.src = `/g/${p.slug}/`; f.onload = () => f.focus();
  cadre = { id: p.id, slug: p.slug, f, code: p.code }; $("cadre").append(f); $("jeu").hidden = false; $("nom-jeu").textContent = f.title; $("manche").textContent = ""; majCadre(p);
}
function majCadre(p) {
  const t = etat.table, chef = suisChef() && !ecran;
  if (t.bilan && t.bilan.cle !== cadre.bilan) { cadre.bilan = t.bilan.cle; cadre.finie = Date.now(); clearTimeout(majCadre.plusTard); majCadre.plusTard = setTimeout(() => etat?.partie && cadre && majCadre(etat.partie), FIN + 100); $("manche").textContent = `${gagnants(t.bilan)}${suisChef() || ecran ? "" : ` ${nomChef()} choisit la suite.`}`; }
  const fini = finie(); if (!fini) $("manche").textContent = ""; $("retour").hidden = ecran; $("retour").title = suiteDeQuitter(); $("autre-jeu").hidden = !chef;
  // La partie est finie : « Rejouer » est ce qu'on cherche. Avant, il recommence tout.
  $("rejouer").hidden = !chef && !(ecran && fini); $("rejouer").classList.toggle("fort", fini); document.querySelector(".barre-jeu").classList.toggle("finie", fini); $("rejouer").querySelector("span").textContent = fini ? "Rejouer" : "Recommencer"; $("sans-ecran").hidden = p.role !== "manette" || etat.ecrans > 0;
  if (son && !suisChef()) arreterSon();
  if (p.code && p.code !== cadre.code) { cadre.code = p.code; cadre.f.contentWindow?.postMessage({ hub: "code", code: p.code }, "*"); }
}
/** Le résultat vient de tomber. Après une minute, on a sans doute relancé une partie dans le jeu lui-même : on redemande avant de l'arrêter. */
const FIN = 60000, finie = () => !!cadre?.finie && Date.now() - cadre.finie < FIN;
/** « suite » : une nouvelle partie prend la place de celle-ci, on reste en plein écran. */
function fermerCadre(suite = false) { attendue = null; arreterSon(); if (!cadre) return; cadre.f.remove(); cadre = null; $("jeu").hidden = true; if (document.fullscreenElement && !ecran && !suite) void document.exitFullscreen().catch(() => {}); }
addEventListener("message", (ev) => {
  if (!cadre || ev.source !== cadre.f.contentWindow || !ev.data || typeof ev.data !== "object") return;
  const m = ev.data, partie = cadre.id, t = Date.now();
  // Un jeu bavard ne doit ni couper la connexion au salon, ni couvrir les ordres du maître du salon.
  if (t - (cadre.depuis ?? 0) > 1000) { cadre.depuis = t; cadre.recus = 0; } if (++cadre.recus > 8 || JSON.stringify([m.session, m.resultats, m.code]).length > 60000) return;
  if (m.hub === "stock") { if (JSON.stringify(m.local ?? {}).length < 300000) garde.ecrire(`jeu:${cadre.slug}`, m.local); dire({ t: "session", partie, session: m.session }); }
  if (m.hub === "pret" && cadre.code) cadre.f.contentWindow.postMessage({ hub: "code", code: cadre.code }, "*");
  if (m.hub === "code") dire({ t: "code", partie, code: String(m.code) });
  if (m.hub === "fini") dire({ t: "fini", partie, manche: m.manche, resultats: m.resultats });
  if (m.hub === "fermee") dire({ t: "fermee", partie, v: m.v });
  if (m.hub === "quitter" && !$("question").open) void sortirDuJeu("quitter");
  if (m.hub === "son") { if (ev.ports[0]) void partagerSon(ev.ports[0]); else arreterSon(); }
});

// --- Le son d'un onglet, pour un jeu qui se joue sur la musique
// Le navigateur refuse la capture dans un cadre isolé : c'est cette page qui la demande. Le jeu ne reçoit que des échantillons de son, jamais l'image.
let son = null, demandeSon = null;
function arreterSon() { if (demandeSon) demandeSon.annulee = true; if (!son) return; const s = son; son = null; for (const p of s.flux.getTracks()) p.stop(); void s.ctx?.close(); s.port.postMessage(null); }
async function partagerSon(port) {
  const refuser = (erreur) => port.postMessage({ erreur }), pour = cadre;
  if (!jeuDe(pour.slug)?.son) return refuser("Ce jeu ne demande pas le son dans sa fiche.");
  if (ecran || !suisChef()) return refuser("Seul le maître du salon peut partager le son.");
  if (!navigator.mediaDevices?.getDisplayMedia) return refuser("Ce navigateur ne sait pas partager le son d'un onglet.");
  if (demandeSon) return refuser("Une demande de partage est déjà ouverte.");
  arreterSon(); const demande = (demandeSon = { annulee: false }); let flux;
  // Un onglet, jamais tout l'ordinateur : le jeu entendrait aussi les appels et les notifications.
  // suppressLocalAudioPlayback : l'onglet partagé se tait chez l'hôte, le jeu rejoue le son à sa façon. restrictOwnAudio : le hub ne s'entend pas lui-même.
  try { flux = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 1 }, audio: { suppressLocalAudioPlayback: true, restrictOwnAudio: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false }, selfBrowserSurface: "exclude", systemAudio: "exclude", monitorTypeSurfaces: "exclude" }); }
  catch { return refuser("Le partage a été annulé."); }
  finally { demandeSon = null; }
  const [piste] = flux.getAudioTracks(), couper = () => { for (const p of flux.getTracks()) p.stop(); };
  if (flux.getVideoTracks()[0]?.getSettings().displaySurface !== "browser") { couper(); return refuser("Choisis un onglet, pas une fenêtre ni l'écran."); }
  if (!piste || demande.annulee || cadre !== pour || !suisChef()) { couper(); return refuser(piste ? "Le partage a été annulé." : "Pas de son : choisis un onglet, et coche le partage de l'audio."); }
  const moi = (son = { flux, port, ctx: null }), surface = flux.getVideoTracks()[0]?.getSettings().displaySurface;
  try {
    const ctx = (moi.ctx = new AudioContext({ sampleRate: 48000 })); await ctx.audioWorklet.addModule("/capteur.js"); if (son !== moi) return;
    const capteur = new AudioWorkletNode(ctx, "capteur"); capteur.port.onmessage = (e) => son === moi && port.postMessage(e.data, e.data.map((b) => b.buffer));
    port.postMessage({ frequence: ctx.sampleRate, surface }); ctx.createMediaStreamSource(new MediaStream([piste])).connect(capteur);
    for (const p of flux.getTracks()) p.onended = () => son === moi && arreterSon();
  } catch { if (son !== moi) return; son = null; couper(); void moi.ctx?.close(); refuser("Le son n'a pas pu être lu."); }
}
/** Ce qui arrive quand on quitte le jeu, dit de la même façon partout. */
function suiteDeQuitter() {
  const seul = !etat.table.places.some((p) => p.id !== moi?.id);
  if (seul && !ecran) return "La partie s'arrête, et tu reviens au salon."; if (ecran || suisChef()) return "La partie s'arrête pour tout le monde, et vous revenez ensemble au salon.";
  return `Tu reviens au salon, et les autres continuent sans toi. ${etat.table.sansRetour ? "Tu ne pourras pas revenir dans cette partie, seulement dans la prochaine." : "Tu pourras revenir dans la partie."}`;
}
/** Tous les boutons qui arrêtent ou changent le jeu passent ici, ceux du hub comme ceux du jeu. « quitter » : retour au salon ; « rejouer » : une nouvelle partie tout de suite ; « choisir » : un autre jeu. */
async function sortirDuJeu(quoi, slug) {
  const t = etat.table, ici = etat.partie?.id, chef = ecran || suisChef(); if (!t) return;
  if (!chef && quoi !== "quitter") return avis(`Seul le maître du salon, ${nomChef()}, peut faire ça.`);
  if (quoi === "choisir" && slug === t.slug) return avis("C'est le jeu en cours.");
  const nom = jeuDe(t.slug)?.nom ?? "ce jeu", suivant = jeuDe(slug)?.nom, jouent = t.places.map((p) => present(p.id)?.nom).filter(Boolean);
  const [titre, texte, oui, sinon] = quoi === "choisir" ? [`Passer à ${suivant} ?`, `La partie de ${nom} s'arrête, et tout le monde se prépare pour ${suivant}.`, `Passer à ${suivant}`, "Continuer à jouer"]
    : quoi === "rejouer" ? ["Recommencer la partie ?", `La partie en cours est perdue pour tout le monde. ${nom} repart tout de suite, depuis le début.`, "Recommencer", "Continuer à jouer"]
    : ici ? [`Quitter ${nom} ?`, suiteDeQuitter(), "Quitter le jeu", "Continuer à jouer"]
    : [`Arrêter la partie de ${nom} ?`, `${liste(jouent)} ${jouent.length > 1 ? "jouent" : "joue"} en ce moment. Tout le monde revient au salon.`, "Arrêter la partie", "Laisser jouer"];
  if (t.enJeu && !finie() && !(await demander(texte, oui, titre, sinon))) return;
  // Pendant la question, la partie a pu s'arrêter ou changer.
  if (etat?.table?.slug !== t.slug || etat.partie?.id !== ici) return;
  if (quoi === "quitter") quittee = ici; if ($("menu").open) $("menu").close(); dire(quoi === "choisir" ? { t: quoi, slug } : { t: quoi === "rejouer" ? quoi : chef ? "salle" : "sortie" });
}
$("retour").onclick = () => void sortirDuJeu("quitter"); $("rejouer").onclick = () => void sortirDuJeu("rejouer"); $("autre-jeu").onclick = ouvrirMur;
$("aide-jeu").onclick = () => void ouvrirFiche(jeuDe(etat.table?.slug)); $("inviter-jeu").onclick = () => $("inviter").click();
document.querySelectorAll("[data-plein]").forEach((b) => (b.onclick = () => { if ($("menu").open) $("menu").close(); (document.fullscreenElement ? document.exitFullscreen() : (ecran || !cadre ? document.documentElement : $("jeu")).requestFullscreen()).catch(() => avis("Plein écran indisponible ici.")); }));

// --- Musique
const majPlein = () => { $("plein").querySelector("b").textContent = document.fullscreenElement ? "Quitter le plein écran" : "Plein écran"; $("plein").querySelector("span").textContent = document.fullscreenElement ? "Revenir à la fenêtre normale" : "Cacher le navigateur autour du Hub"; };
document.addEventListener("fullscreenchange", majPlein); majPlein(); if (!document.fullscreenEnabled) document.querySelectorAll("[data-plein]").forEach((b) => (b.hidden = true));
$("volume").value = garde.lire("volume", 45); musique.volume($("volume").value / 100);
$("volume").oninput = (ev) => { musique.volume(ev.target.value / 100); garde.ecrire("volume", Number(ev.target.value)); };
const sonner = () => { if (garde.lire("musique", true) && !musique.active) { musique.mettre(true); majSon(); } };
const majSon = () => { $("musique").setAttribute("aria-pressed", musique.active); $("musique").querySelector("span").textContent = musique.active ? "Allumée. Touche pour couper" : "Coupée. Touche pour l'allumer"; $("son").hidden = !musique.active; };
$("musique").onclick = () => { musique.mettre(!musique.active); garde.ecrire("musique", musique.active); majSon(); };
majSon();
// Un navigateur ne laisse jouer du son qu'après un premier geste.
addEventListener("pointerdown", (ev) => { if (ev.target.id !== "musique") sonner(); }, { once: true, capture: true });

// --- Mon ver, et le retrouver ailleurs
$("ouvrir-ver").onclick = () => {
  $("menu").close();
  const d = $("ver"), v = structuredClone(moi);
  d.innerHTML = `<div class="tete"><h2>Mon nom et mon personnage</h2><button data-ferme>Fermer</button></div><form class="colle"><input name="nom" maxlength="12" value="${e(moi.nom)}" aria-label="Nom" required><button>Changer de nom</button></form><div class="look"></div>
    <section><h3>Sur un autre appareil</h3><p>Ce navigateur se souvient de toi. Pour continuer ailleurs avec le même personnage et ta place, fais un lien : il sert une fois, pendant un quart d'heure.</p><div class="ailleurs"><button data-lien>Faire un lien</button></div></section>
    <button class="danger" data-oublie>Ce n'est pas mon appareil : oublier ce personnage</button>`;
  const envoyer = () => api("moi", { nom: v.nom, look: v.look }).catch((x) => avis(x.message));
  habiller(d.querySelector(".look"), choix, v.look, envoyer);
  d.querySelector("form").onsubmit = (ev) => { ev.preventDefault(); v.nom = ev.target.nom.value; void envoyer().then(() => avis("C'est changé. Une partie en cours garde l'ancien nom.")); };
  d.querySelector("[data-ferme]").onclick = () => d.close();
  d.querySelector("[data-lien]").onclick = async () => { try { const lien = `${location.origin}/#${(await api("lien", {})).jeton}`; d.querySelector(".ailleurs").innerHTML = `<div class="scan">${qr(lien)}<div><p>Scanne avec l'autre appareil, ou ouvre ce lien. Garde-le pour toi.</p><input readonly value="${e(lien)}" aria-label="Lien personnel"><button data-copie>Copier le lien</button></div></div>`; d.querySelector("[data-copie]").onclick = (ev) => copier(lien, ev.target); } catch (x) { avis(x.message); } };
  d.querySelector("[data-oublie]").onclick = async () => { if (!(await demander("Ton personnage, ta place et tes points ne seront plus accessibles depuis cet appareil.", "Oublier ce personnage"))) return; await api("oublier", {}).catch(() => {}); location.href = "/"; };
  d.showModal();
};

// --- Admin
// Une page à part, posée par-dessus : le salon et le jeu continuent derrière, mais ne reçoivent plus rien, surtout pas ce qu'on tape.
let avantAdmin = null;
async function montrerAdmin() {
  admin ??= (await import("/admin.js")).admin; const lu = PAGE_ADMIN.exec(location.pathname); if (!lu) return;
  $("admin").hidden = false; document.documentElement.classList.add("en-admin"); for (const id of ["porte", "hall", "jeu", "vote"]) $(id).inert = true;
  admin.ouvrir({ dedans: estAdmin, pret: ouvrirAdmin.pret, volet: lu[1] ?? "salons", salon: salon ?? debut.salon });
}
/** Vrai si elle était ouverte. */
function cacherAdmin() {
  if ($("admin").hidden) return false; admin.fermer(); $("admin").hidden = true; document.documentElement.classList.remove("en-admin"); for (const id of ["porte", "hall", "jeu", "vote"]) $(id).inert = false; return true;
}
export function quitterAdmin() { const la = avantAdmin ?? (debut.salon ? `/s/${debut.salon}` : "/"); avantAdmin = null; aller(la); }
// Une fenêtre du hub se ferme : les touches retournent au jeu.
document.querySelectorAll("dialog").forEach((d) => d.addEventListener("close", () => { if (cadre && $("admin").hidden && !document.querySelector("dialog[open]")) cadre.f.focus(); }));
function ouvrirAdmin(volet) { avantAdmin = location.pathname; aller(volet ? `/admin/${volet}` : "/admin"); }
export function devenirAdmin(oui) { estAdmin = oui; ouvrirAdmin.pret = true; document.querySelectorAll("[data-admin]").forEach((b) => { b.hidden = !oui && !b.closest("#porte"); }); if (etat && $("mur").open) mur(); }
document.querySelectorAll("[data-admin]").forEach((b) => (b.onclick = () => { if ($("menu").open) $("menu").close(); void ouvrirAdmin(); }));

// --- C'est parti
debut = await api("moi").catch(() => null);
if (!debut) { coupure("Le serveur ne répond pas. Recharge la page dans un instant.", true); $("coupure").querySelector("button").onclick = () => location.reload(); }
else {
  const ancre = location.hash.slice(1), jeton = ancre === "admin" ? "" : ancre;
  if (jeton) {
    history.replaceState(null, "", "/");
    try { if (debut.moi && !(await demander(`Sur cet appareil, tu es ${debut.moi.nom}. Le remplacer par le personnage de ce lien ?`, "Remplacer"))) throw new Error("Rien n'a changé."); await api("reprendre", { jeton }); debut = await api("moi"); avis(`Re-bonjour ${debut.moi.nom} !`); } catch (x) { avis(x.message); }
  }
  ({ choix, moi } = debut); devenirAdmin(debut.admin); ouvrirAdmin.pret = debut.adminPret;
  neuf.look = moi ? structuredClone(moi.look) : auHasard({ ...choix, accessoire: ["rien"] }); habiller($("look-entree"), choix, neuf.look);
  // Page rouverte après une coupure : sa place l'attend, on y retourne tout de suite. Mais un lien de salon passe avant : on change de salon.
  if (debut.salon && !/^\/([se]\/|admin)/.test(location.pathname)) { history.replaceState(null, "", `/s/${debut.salon}`); }
  // Le salon d'hier, sous la main.
  const hier = garde.lire("salon", null); if (hier && location.pathname === "/") $("code").value = hier;
  await situer();
  // Mot de passe admin oublié : /#admin redemande un code (voir README).
  if (ancre === "admin" && !estAdmin) { history.replaceState(null, "", location.pathname); ouvrirAdmin.pret = false; void ouvrirAdmin(); }
}
