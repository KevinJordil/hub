// La page admin (/admin) : les salons ouverts, les jeux, et les réglages du Hub. Tout est vérifié par le serveur ; ici on ne fait qu'afficher et demander.
import { aller, api, avis, COURONNE, demander, devenirAdmin, e, peindre, perimee, quitterAdmin } from "/hub.js";
import { dessiner } from "/ver.js";

const d = document.getElementById("admin"), quand = (t) => new Date(t).toLocaleString("fr-CH", { dateStyle: "medium", timeStyle: "short" });
let etat = null, minuteur = 0, volet = "salons", ici = null, enTravaux = false;
/** Les jeux dont on a ouvert les détails. */
const ouverts = new Set();
const nb = (n, un, des = `${un}s`) => `${n} ${n > 1 ? des : un}`, icone = (trace) => `<svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path d="${trace}"/></svg>`;
const VOLETS = [["salons", "/admin", "Vue d'ensemble", "M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z"], ["jeux", "/admin/jeux", "Jeux", "M7 8h10a5 5 0 0 1 5 5v1.500a3.500 3.500 0 0 1-6.500 1.500h-7A3.500 3.500 0 0 1 2 14.500V13a5 5 0 0 1 5-5zM7 10.500v4M5 12.500h4M16 11.500v.01M18 13.500v.01"], ["reglages", "/admin/reglages", "Réglages", "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM9 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z"]];
/** « 12 min », « 2 h 05 ». */
const duree = (t) => { const m = Math.max(0, Math.floor((Date.now() - t) / 60_000)); return m < 1 ? "moins d'une minute" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`; };
const vignette = (j, nom) => `<span class="vignette" style="${j?.vignette ? `background-image:url(/jeux/${j.slug}/${j.vignette})` : ""}">${j?.vignette ? "" : e((nom ?? "?")[0])}</span>`;
const occupe = (x) => x.etat === "travail" || x.etat === "attente", nouveaux = () => etat.jeux.filter((j) => j.dispo && !occupe(j)), rates = () => etat.jeux.filter((j) => j.etat === "erreur");

// --- Vue d'ensemble : ce qui attend, puis les salons
function vueSalons() {
  const l = etat.salons, un = (n, mot, mots = `${mot}s`) => `<div><dt>${n > 1 ? mots : mot}</dt><dd>${n}</dd></div>`;
  return `<h2>Vue d'ensemble</h2>
    <dl class="compte">${un(l.length, "salon ouvert", "salons ouverts")}${un(l.reduce((t, s) => t + s.gens.length, 0), "personne")}${un(l.filter((s) => s.depuis).length, "partie en cours", "parties en cours")}${un(l.reduce((t, s) => t + s.ecrans, 0), "télé allumée", "télés allumées")}</dl>
    ${aFaire()}
    <section><h3>Les salons</h3>${l.length ? `<div class="salons">${l.map(leSalon).join("")}</div>` : '<p class="bloc vide">Personne n\'est dans un salon en ce moment. Dès que quelqu\'un en ouvre un, il apparaît ici.</p>'}</section>`;
}
function aFaire() {
  const n = nouveaux(), r = rates(), ligne = (titre, texte, bouton) => `<li><div><b>${titre}</b><small>${e(texte)}</small></div>${bouton}</li>`;
  const l = [
    etat.hub?.dispo && !occupe(etat.hub) && ligne("Le Hub a une nouvelle version", "Le site redémarre à la fin, en quelques secondes.", '<button class="fort" data-hub data-cle="faire-hub">Mettre à jour le Hub</button>'),
    n.length && ligne(n.length > 1 ? `${n.length} jeux ont une nouvelle version` : `${e(n[0].nom)} a une nouvelle version`, n.length > 1 ? n.map((j) => j.nom).join(", ") : (n[0].joueurs ? `${nb(n[0].joueurs, "personne y joue", "personnes y jouent")} en ce moment.` : "Personne n'y joue en ce moment."), `<button class="fort" data-tout data-cle="faire-tout">${n.length > 1 ? "Tout mettre à jour" : "Mettre à jour"}</button>`),
    ...r.map((j) => ligne(`${e(j.nom)} : ${j.version ? "la mise à jour a échoué" : "l'installation a échoué"}`, j.version ? "L'ancienne version tourne toujours." : "Le jeu n'est pas disponible.", `<button data-voir="${j.slug}" data-cle="voir-${j.slug}">Voir pourquoi</button>`)),
  ].filter(Boolean);
  return l.length ? `<section><h3>À faire</h3><ul class="bloc a-faire">${l.join("")}</ul></section>` : "";
}
function leSalon(s) {
  const nom = s.jeu ?? s.regarde, quoi = !s.gens.length ? "Une télé allumée, personne encore" : s.depuis ? `Joue à ${s.jeu} depuis ${duree(s.depuis)}` : s.jeu ? `Se prépare pour ${s.jeu}` : s.regarde ? `Choisit un jeu, regarde ${s.regarde}` : "Choisit un jeu";
  return `<article class="bloc salon"><header>${vignette(etat.jeux.find((j) => j.nom === nom), nom)}<div><b>${s.code}</b><p>${e(quoi)}</p></div>${s.code === ici ? '<span class="note">Tu es dans ce salon</span>' : s.ferme ? "" : `<button data-aller="${s.code}" data-cle="aller-${s.code}">Entrer dans ce salon</button>`}</header>
    ${s.gens.length ? `<ul>${s.gens.map((g) => { const fait = !g.la ? "déconnecté" : g.joue ? "joue" : s.depuis ? "ne joue pas" : g.pret ? "prêt" : g.regarde ? "regarde" : s.jeu ? "pas encore prêt" : "dans le salon"; return `<li class="${g.la ? "" : "parti"}">${dessiner(g.look)}<div><b>${e(g.nom)}${g.chef ? COURONNE : ""}</b><small>${fait}${g.tel ? ", sur téléphone" : ""}</small><small>là depuis ${duree(g.arrive)}</small></div></li>`; }).join("")}</ul>` : ""}
    <p class="note">${[nb(s.gens.length, "personne"), s.ecrans && nb(s.ecrans, "télé"), s.ferme && "fermé aux nouveaux", `ouvert depuis ${duree(s.ouvert)}`].filter(Boolean).join(", ")}</p></article>`;
}

// --- Les jeux : une ligne chacun, le reste dans « Détails »
function ligneJeu(j) {
  const travaille = occupe(j), ouvert = ouverts.has(j.slug), remarques = j.version ? (j.manque.length ? 1 : 0) + (j.conseils?.length ?? 0) : 0;
  const [classe, mot] = travaille ? ["neuf", `${j.etape || "En attente"}…`] : j.etat === "erreur" ? ["rate", j.version ? "La mise à jour a échoué, l'ancienne version tourne toujours" : "L'installation a échoué"] : j.dispo ? ["neuf", "Une nouvelle version est disponible"] : j.enLigne ? ["ok", "En marche, à jour"] : ["neuf", "Démarre…"];
  return `<li>${vignette(j, j.nom)}<div class="quoi"><h3>${e(j.nom)}</h3><span class="etat ${classe}">${e(mot)}</span>${j.joueurs ? `<small>${j.joueurs} en train de jouer</small>` : ""}</div>
    <div class="rangee">${(j.dispo || j.etat === "erreur") && !travaille ? `<button class="fort" data-jeu="maj" data-slug="${j.slug}" data-cle="maj-${j.slug}">${j.etat === "erreur" ? "Réessayer" : "Mettre à jour"}</button>` : ""}<button data-detail="${j.slug}" data-cle="detail-${j.slug}" aria-expanded="${ouvert}">${ouvert ? "Fermer" : "Détails"}${remarques && !ouvert ? ` <i>${remarques}</i>` : ""}</button></div>
    ${ouvert ? `<div class="detail">${j.erreur ? `<pre>${e(j.erreur)}</pre>` : ""}${travaille && j.journal.length ? `<pre>${e(j.journal.slice(-8).join("\n"))}</pre>` : ""}
      ${j.version ? `<p><b>Dernier changement</b><br>${e(j.version.sujet)}<br><small>${e(quand(j.version.date))}, version ${e(j.version.commit.slice(0, 7))}</small></p>` : ""}
      ${j.version && j.manque.length ? `<p><b>À compléter par l'auteur, dans hub/jeu.json</b><br>${e(j.manque.join(", "))}</p>` : ""}${j.version && j.conseils?.length ? `<p><b>Sécurité, à dire à l'auteur</b><br>${e(j.conseils.join(" ; "))}</p>` : ""}
      <p><b>Dépôt</b><br>${e(j.git)}</p>
      <div class="rangee">${j.version ? `<button data-jeu="redemarrer" data-slug="${j.slug}" ${travaille ? "disabled" : ""}>Redémarrer</button>${j.dispo || j.etat === "erreur" ? "" : `<button data-jeu="maj" data-slug="${j.slug}" ${travaille ? "disabled" : ""}>Réinstaller</button>`}` : ""}<button class="danger" data-jeu="retirer" data-slug="${j.slug}" ${j.etat === "travail" ? "disabled" : ""}>Retirer du Hub</button></div></div>` : ""}</li>`;
}
/** Ce qui demande quelque chose d'abord, puis par ordre alphabétique. */
const ranges = () => { const poids = (j) => (j.etat === "erreur" ? 0 : occupe(j) ? 1 : j.dispo ? 2 : 3); return [...etat.jeux].sort((a, b) => poids(a) - poids(b) || a.nom.localeCompare(b.nom, "fr")); };

function leHub(h) {
  if (!h) return '<h3>Version du Hub</h3><p class="note">L\'atelier ne répond pas.</p>';
  const travaille = h.etat === "travail", [classe, mot] = travaille ? ["neuf", `${h.etape}…`] : h.etat === "erreur" ? ["rate", "La mise à jour a échoué, rien n'a été cassé"] : h.dispo ? ["neuf", "Une nouvelle version est disponible"] : ["ok", "À jour"];
  return `<h3>Version du Hub</h3><span class="etat ${classe}">${e(mot)}</span>${h.version ? `<p>${e(h.version.sujet)}<br><small>${e(quand(h.version.date))}, version ${e(h.version.commit.slice(0, 7))}</small></p>` : ""}
    ${h.erreur ? `<pre>${e(h.erreur)}</pre>` : ""}${travaille && h.journal.length ? `<pre>${e(h.journal.slice(-8).join("\n"))}</pre>` : ""}
    ${h.dispo || h.etat === "erreur" ? `<button class="fort" data-hub data-cle="maj-hub" ${travaille ? "disabled" : ""}>Mettre à jour le Hub</button>` : ""}`;
}

// --- La page
const retour = () => `<button data-retour>${icone("M15 5l-7 7 7 7")}<span>${ici ? `Retour au salon ${ici}` : "Retour à l'accueil"}</span></button>`;
function nav() {
  const n = etat ? nouveaux().length + rates().length : 0, alerte = { salons: "", jeux: n || "", reglages: etat?.hub?.dispo ? "1" : "" };
  return VOLETS.map(([v, chemin, nom, trace]) => `<button data-chemin="${chemin}" data-cle="nav-${v}" ${v === volet ? 'aria-current="page"' : ""}>${icone(trace)}<span>${nom}</span>${alerte[v] ? `<i aria-label="${alerte[v]} à voir">${alerte[v]}</i>` : ""}</button>`).join("");
}
function montrerVolet() { peindre(d.querySelector("nav"), nav()); d.querySelectorAll("[data-volet]").forEach((v) => (v.hidden = v.dataset.volet !== volet)); }
async function rafraichir() {
  if (d.hidden || !d.querySelector("nav")) return;
  try { etat = await api("admin"); } catch (x) {
    if (x.code === 403) { clearInterval(minuteur); devenirAdmin(false); return porte(true); }
    // Le Hub redémarre pendant sa mise à jour : c'est normal qu'il ne réponde pas un instant.
    if (enTravaux && !x.code) { const p = d.querySelector(".le-hub .etat"); if (p) p.textContent = "Le site redémarre…"; return; } return avis(x.message);
  }
  if (perimee(etat.version)) return location.reload(); if (!d.querySelector("nav")) return;
  enTravaux = etat.hub?.etat === "travail"; const n = nouveaux().length;
  peindre(d.querySelector("nav"), nav()); peindre(d.querySelector("[data-volet=salons]"), vueSalons()); peindre(d.querySelector(".le-hub"), leHub(etat.hub));
  peindre(d.querySelector(".les-jeux"), etat.jeux.length ? ranges().map(ligneJeu).join("") : `<li class="note">${etat.atelier ? "Aucun jeu installé." : "L'atelier ne répond pas : regarde « docker compose logs atelier »."}</li>`);
  d.querySelector(".outils-jeux [data-tout]").hidden = n < 2;
}
d.addEventListener("click", async (ev) => {
  const b = ev.target.closest("button"); if (!b) return; const { jeu, slug, aller: vers, chemin, detail, voir } = b.dataset;
  try {
    if ("retour" in b.dataset) return quitterAdmin(); if (chemin) return aller(chemin);
    if (detail) { if (!ouverts.delete(detail)) ouverts.add(detail); return void rafraichir(); }
    if (voir) { ouverts.add(voir); void rafraichir(); return aller("/admin/jeux"); }
    if (vers) { if (ici && !(await demander(`Tu quittes le salon ${ici} pour aller dans ${vers}.`, `Aller dans ${vers}`))) return; location.href = `/s/${vers}`; return; }
    if ("ajout" in b.dataset) { const f = d.querySelector(".ajouter"); f.hidden = !f.hidden; b.setAttribute("aria-expanded", !f.hidden); if (!f.hidden) f.url.focus(); return; }
    if ("verifie" in b.dataset) { b.disabled = true; await api("admin/jeu", { action: "verifier" }).finally(() => (b.disabled = false)); await rafraichir(); return avis(nouveaux().length || etat.hub?.dispo ? "Il y a du neuf." : "Tout est à jour."); }
    if ("hub" in b.dataset) {
      const n = etat.salons.reduce((t, x) => t + x.gens.length, 0);
      if (!(await demander(`Le site redémarre à la fin, et les parties en cours sont coupées.${n ? ` ${n} ${n > 1 ? "personnes sont" : "personne est"} dans un salon.` : ""}`, "Mettre à jour"))) return;
      await api("admin/jeu", { action: "maj-hub" }); aller("/admin/reglages");
    }
    if ("tout" in b.dataset) {
      const l = nouveaux(), joues = l.filter((j) => j.joueurs); if (joues.length && !(await demander(`On joue en ce moment à ${joues.map((j) => j.nom).join(", ")} : ces parties seront coupées.`, "Continuer quand même"))) return;
      for (const j of l) await api("admin/jeu", { action: "maj", slug: j.slug }); aller("/admin/jeux");
    }
    if (jeu) {
      const x = etat.jeux.find((j) => j.slug === slug), n = x?.joueurs, coupe = n ? ` ${n} ${n > 1 ? "personnes jouent : leur partie sera coupée" : "personne joue : sa partie sera coupée"}.` : "";
      if (jeu === "retirer" && !(await demander(`Le jeu ${x?.nom ?? slug} disparaît du Hub.${coupe} Tu pourras le rajouter avec son adresse.`, "Retirer le jeu"))) return;
      if (jeu !== "retirer" && coupe && !(await demander(coupe.trim(), "Continuer quand même"))) return;
      await api("admin/jeu", { action: jeu, slug });
    }
    await rafraichir();
  } catch (x) { avis(x.message); }
});
/** Un bouton de formulaire : envoie, dit ce qui ne va pas, continue. */
const formulaire = (sel, f) => { d.querySelector(sel).onsubmit = async (ev) => { ev.preventDefault(); const b = ev.target.querySelector("button"); b.disabled = true; try { await f(ev.target); } catch (x) { avis(x.message); } b.disabled = false; }; };
const MDP = (mot) => `<label>${mot}, entre 8 et 20 caractères<input name="mdp" type="password" pattern=".{8,20}" title="Entre 8 et 20 caractères" autocomplete="new-password" required></label>`;
function porte(pret) {
  d.innerHTML = `<div class="entree-admin"><h1>Admin</h1>${pret ? `<form class="bloc entrer"><label>Mot de passe<input name="mdp" type="password" autocomplete="current-password" required></label><button class="fort">Entrer</button><p class="note">Oublié ? Le README explique comment en choisir un autre.</p></form>`
    : `<form class="bloc choisir"><p>Choisis le mot de passe admin. Le code est dans le journal du serveur, <code>docker compose logs hub</code>, ou celui que tu as mis dans <code>.env</code>.</p><label>Code<input name="code" autocomplete="off" required></label>${MDP("Mot de passe")}<button class="fort">Devenir admin</button></form>`}${retour()}</div>`;
  const entrer = () => { devenirAdmin(true); bureau(); };
  if (pret) formulaire(".entrer", async (f) => { await api("admin/entrer", { mdp: f.mdp.value }); entrer(); }); else formulaire(".choisir", async (f) => { await api("admin/choisir", { code: f.code.value, mdp: f.mdp.value }); entrer(); });
  d.querySelector("input").focus();
}
function bureau() {
  d.innerHTML = `<aside><h1>Admin</h1><nav aria-label="Admin"></nav>${retour()}</aside>
    <div class="contenu">
      <div data-volet="salons"><h2>Vue d'ensemble</h2><p class="note">Un instant…</p></div>
      <div data-volet="jeux"><div class="outils-jeux"><h2>Jeux</h2><button data-verifie>Chercher des mises à jour</button><button class="fort" data-tout hidden>Tout mettre à jour</button><button data-ajout aria-expanded="false">Ajouter un jeu</button></div>
        <form class="bloc ajouter" hidden><label for="url">L'adresse du dépôt Git du jeu</label><div class="colle"><input id="url" name="url" type="text" spellcheck="false" placeholder="https://github.com/pseudo/mon-jeu" autocomplete="off" required><button class="fort">Ajouter ce jeu</button></div><p class="note">Public, ou privé si ton compte GitHub y a accès. Il doit contenir un Dockerfile, et un dossier hub/ pour le nom, l'image et le lien avec le salon.</p></form>
        <ol class="bloc les-jeux"></ol></div>
      <div data-volet="reglages"><h2>Réglages</h2><section class="bloc le-hub"></section>
        <form class="bloc mdp"><h3>Mot de passe admin</h3>${MDP("Nouveau mot de passe")}<button>Changer le mot de passe</button><p class="note">Les autres appareils connectés comme admin devront le redonner.</p></form>
        <section class="bloc"><h3>Cet appareil</h3><p>Il reste admin tant que tu n'en sors pas.</p><button data-sortir>Sortir du mode admin</button></section></div>
    </div>`;
  montrerVolet();
  formulaire(".ajouter", async (f) => { await api("admin/jeu", { action: "ajouter", url: f.url.value }); f.reset(); f.hidden = true; avis("C'est parti, l'installation prend quelques minutes."); void rafraichir(); });
  formulaire(".mdp", async (f) => { await api("admin/choisir", { mdp: f.mdp.value }); f.reset(); avis("Mot de passe changé."); });
  d.querySelector("[data-sortir]").onclick = async (ev) => { ev.stopPropagation(); await api("admin/sortir", {}).catch(() => {}); devenirAdmin(false); quitterAdmin(); };
  void rafraichir(); clearInterval(minuteur); minuteur = setInterval(rafraichir, 2000);
}
export const admin = {
  ouvrir({ dedans, pret, volet: v, salon }) {
    const change = ici !== salon; volet = v; ici = salon;
    if (!dedans) return porte(pret);
    if (d.querySelector("nav") && !change && minuteur) { montrerVolet(); d.scrollTop = 0; return void rafraichir(); } bureau();
  },
  fermer() { clearInterval(minuteur); minuteur = 0; },
};
