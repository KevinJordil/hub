// Gérer les jeux. Tout est vérifié par le serveur ; ici on ne fait qu'afficher et demander.
import { api, avis, demander, devenirAdmin, e, peindre, perimee } from "/hub.js";

const d = document.getElementById("admin"), quand = (t) => new Date(t).toLocaleString("fr-CH", { dateStyle: "medium", timeStyle: "short" });
let etat = null, minuteur = 0, enTravaux = false;
function ligneJeu(j) {
  const travaille = j.etat === "travail" || j.etat === "attente";
  const [classe, mot] = travaille ? ["neuf", `${j.etape || "En attente"}…`] : j.etat === "erreur" ? ["rate", j.version ? "La mise à jour a échoué, l'ancienne version tourne toujours" : "L'installation a échoué"] : j.dispo ? ["neuf", "Une nouvelle version est disponible"] : j.enLigne ? ["ok", "En marche, à jour"] : ["neuf", "Démarre…"];
  return `<li><div class="rangee"><h3>${e(j.slug)}</h3><span class="etat ${classe}">${e(mot)}</span></div>
    ${j.version ? `<p class="note">${e(j.version.sujet)}<br>${e(j.version.commit.slice(0, 7))}, ${e(quand(j.version.date))}</p>` : `<p class="note">${e(j.git)}</p>`}
    ${j.version && j.manque.length ? `<p class="note">À compléter dans hub/jeu.json : ${e(j.manque.join(", "))}.</p>` : ""}
    ${j.version && j.conseils?.length ? `<p class="note">Sécurité, à dire à l'auteur : ${e(j.conseils.join(" ; "))}.</p>` : ""}
    ${j.erreur ? `<pre>${e(j.erreur)}</pre>` : ""}${travaille && j.journal.length ? `<pre>${e(j.journal.slice(-8).join("\n"))}</pre>` : ""}
    <div class="rangee"><button class="${j.dispo || j.etat === "erreur" ? "fort" : ""}" data-jeu="maj" data-slug="${j.slug}" data-cle="maj-${j.slug}" ${travaille ? "disabled" : ""}>${j.version ? (j.dispo ? "Mettre à jour" : "Réinstaller") : "Réessayer"}</button>
    ${j.version ? `<button data-jeu="redemarrer" data-slug="${j.slug}" ${travaille ? "disabled" : ""}>Redémarrer</button>` : ""}<button class="danger" data-jeu="retirer" data-slug="${j.slug}" ${j.etat === "travail" ? "disabled" : ""}>Retirer</button>${j.joueurs ? `<span class="note">${j.joueurs} en train de jouer</span>` : ""}</div></li>`;
}

function ligneHub(h) {
  const travaille = h.etat === "travail", [classe, mot] = travaille ? ["neuf", `${h.etape}…`] : h.etat === "erreur" ? ["rate", "La mise à jour a échoué, rien n'a été cassé"] : h.dispo ? ["neuf", "Une nouvelle version est disponible"] : ["ok", "À jour"];
  return `<div class="rangee"><h3>Le Hub</h3><span class="etat ${classe}">${e(mot)}</span></div>${h.version ? `<p class="note">${e(h.version.sujet)}<br>${e(h.version.commit.slice(0, 7))}, ${e(quand(h.version.date))}</p>` : ""}
    ${h.erreur ? `<pre>${e(h.erreur)}</pre>` : ""}${travaille && h.journal.length ? `<pre>${e(h.journal.slice(-8).join("\n"))}</pre>` : ""}
    <div class="rangee"><button class="${h.dispo || h.etat === "erreur" ? "fort" : ""}" data-hub data-cle="maj-hub" ${travaille || (!h.dispo && h.etat !== "erreur") ? "disabled" : ""}>Mettre à jour le Hub</button></div>`;
}

async function rafraichir() {
  if (!d.open || !d.querySelector(".jeux")) return;
  try { etat = await api("admin"); } catch (x) { if (x.code === 403) { d.close(); devenirAdmin(false); } if (enTravaux && !x.code) return (d.querySelector(".lehub .etat").textContent = "Le site redémarre…"); return avis(x.message); }
  if (perimee(etat.version)) return location.reload();
  enTravaux = etat.hub?.etat === "travail"; d.querySelector(".lehub").hidden = !etat.hub; if (etat.hub) peindre(d.querySelector(".lehub"), ligneHub(etat.hub));
  peindre(d.querySelector(".jeux"), etat.jeux.length ? etat.jeux.map(ligneJeu).join("") : `<li class="note">${etat.atelier ? "Aucun jeu installé." : "L'atelier ne répond pas : regarde « docker compose logs atelier »."}</li>`);
  d.querySelector(".salons").textContent = etat.salons.length ? `En ce moment : ${etat.salons.map((x) => `${x.code} (${x.gens})`).join(", ")}` : "Personne n'est dans un salon.";
}
d.addEventListener("close", () => clearInterval(minuteur));
d.addEventListener("click", async (ev) => {
  const b = ev.target.closest("button"); if (!b) return;
  const { jeu, slug } = b.dataset;
  try {
    if (b.dataset.ferme !== undefined) return d.close();
    if (b.dataset.verifie !== undefined) { b.disabled = true; await api("admin/jeu", { action: "verifier" }).finally(() => (b.disabled = false)); avis("Vérification faite."); }
    if (b.dataset.hub !== undefined) {
      const n = etat.salons.reduce((t, x) => t + x.gens, 0);
      if (!(await demander(`Le site redémarre à la fin, et les parties en cours sont coupées.${n ? ` ${n} ${n > 1 ? "personnes sont" : "personne est"} dans un salon.` : ""}`, "Mettre à jour"))) return;
      await api("admin/jeu", { action: "maj-hub" });
    }
    if (jeu) {
      const joueurs = etat.jeux.find((j) => j.slug === slug)?.joueurs, coupe = joueurs ? ` ${joueurs} ${joueurs > 1 ? "personnes jouent : leur partie sera coupée" : "personne joue : sa partie sera coupée"}.` : "";
      if (jeu === "retirer" && !(await demander(`Le jeu ${slug} disparaît du Hub.${coupe} Tu pourras le rajouter avec son adresse.`, "Retirer le jeu"))) return;
      if (jeu !== "retirer" && coupe && !(await demander(coupe.trim(), "Continuer quand même"))) return;
      await api("admin/jeu", { action: jeu, slug });
    }
    await rafraichir();
  } catch (x) { avis(x.message); }
});
/** Un bouton de formulaire : envoie, dit ce qui ne va pas, continue. */
const formulaire = (sel, f) => { d.querySelector(sel).onsubmit = async (ev) => { ev.preventDefault(); const b = ev.target.querySelector("button"); b.disabled = true; try { await f(ev.target); } catch (x) { avis(x.message); } b.disabled = false; }; };
function porte(pret) {
  d.innerHTML = `<div class="tete"><h2>Admin</h2><button data-ferme>Fermer</button></div>
    ${pret ? `<form class="entrer"><section><label>Mot de passe<input name="mdp" type="password" autocomplete="current-password" required></label><button class="fort">Entrer</button><p class="note">Oublié ? Le README explique comment en choisir un autre.</p></section></form>`
    : `<form class="choisir"><section><p>Choisis le mot de passe admin. Le code est dans le journal du serveur, <code>docker compose logs hub</code>, ou celui que tu as mis dans <code>.env</code>.</p><label>Code<input name="code" autocomplete="off" required></label><label>Mot de passe, entre 8 et 20 caractères<input name="mdp" type="password" pattern=".{8,20}" title="Entre 8 et 20 caractères" autocomplete="new-password" required></label><button class="fort">Devenir admin</button></section></form>`}`;
  const entrer = () => { devenirAdmin(true); bureau(); };
  if (pret) formulaire(".entrer", async (f) => { await api("admin/entrer", { mdp: f.mdp.value }); entrer(); }); else formulaire(".choisir", async (f) => { await api("admin/choisir", { code: f.code.value, mdp: f.mdp.value }); entrer(); });
}
function bureau() {
  d.innerHTML = `<div class="tete"><h2>Admin</h2><button data-ferme>Fermer</button></div>
    <section class="lehub" hidden></section>
    <form class="ajouter"><section><label for="url">Ajouter un jeu</label><div class="colle"><input id="url" name="url" type="text" spellcheck="false" placeholder="https://github.com/pseudo/mon-jeu" autocomplete="off" required><button class="fort">Ajouter ce jeu</button></div><p class="note">L'adresse du dépôt Git, public ou privé si ton compte GitHub y a accès. Il doit contenir un Dockerfile, et un dossier hub/ pour le nom, l'image et le lien avec le salon.</p></section></form>
    <section><div class="tete"><h3>Jeux installés</h3><button data-verifie>Chercher des mises à jour</button></div><ol class="liste jeux"></ol></section><p class="note salons"></p>
    <details><summary>Mot de passe et déconnexion</summary><form class="mdp"><section><label>Nouveau mot de passe, entre 8 et 20 caractères<input name="mdp" type="password" pattern=".{8,20}" title="Entre 8 et 20 caractères" autocomplete="new-password" required></label><button>Changer le mot de passe</button></section></form><button class="danger" data-sortir>Sortir du mode admin</button></details>`;
  formulaire(".ajouter", async (f) => { await api("admin/jeu", { action: "ajouter", url: f.url.value }); f.reset(); avis("C'est parti, l'installation prend quelques minutes."); void rafraichir(); });
  formulaire(".mdp", async (f) => { await api("admin/choisir", { mdp: f.mdp.value }); f.reset(); avis("Mot de passe changé."); });
  d.querySelector("[data-sortir]").onclick = async () => { await api("admin/sortir", {}).catch(() => {}); devenirAdmin(false); d.close(); };
  void rafraichir(); clearInterval(minuteur); minuteur = setInterval(rafraichir, 2000);
}
export const admin = { ouvrir({ dedans, pret }) { if (dedans) bureau(); else porte(pret); d.showModal(); if (dedans) void rafraichir(); } };
