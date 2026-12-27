// Gérer les jeux et les comptes. Tout est vérifié par le serveur ; ici on ne fait qu'afficher et demander.
import { api, avis, demander, e, peindre } from "/hub.js";

const d = document.getElementById("admin"), quand = (t) => new Date(t).toLocaleString("fr-CH", { dateStyle: "medium", timeStyle: "short" });
let etat = null, minuteur = 0;
function ligneJeu(j) {
  const travaille = j.etat === "travail" || j.etat === "attente";
  const [classe, mot] = travaille ? ["neuf", `${j.etape || "En attente"}…`] : j.etat === "erreur" ? ["rate", j.version ? "La mise à jour a échoué, l'ancienne version tourne toujours" : "L'installation a échoué"] : j.dispo ? ["neuf", "Une nouvelle version est disponible"] : j.enLigne ? ["ok", "En marche, à jour"] : ["neuf", "Démarre…"];
  return `<li><div class="rangee"><h3>${e(j.slug)}</h3><span class="etat ${classe}">${e(mot)}</span></div>
    ${j.version ? `<p class="note">${e(j.version.sujet)}<br>${j.git === "modele" ? "" : `${e(j.version.commit.slice(0, 7))}, ${e(quand(j.version.date))}`}</p>` : `<p class="note">${e(j.git)}</p>`}
    ${j.erreur ? `<pre>${e(j.erreur)}</pre>` : ""}${travaille && j.journal.length ? `<pre>${e(j.journal.slice(-8).join("\n"))}</pre>` : ""}
    <div class="rangee"><button class="${j.dispo || j.etat === "erreur" ? "fort" : ""}" data-jeu="maj" data-slug="${j.slug}" data-cle="maj-${j.slug}" ${travaille ? "disabled" : ""}>${j.version ? (j.dispo ? "Mettre à jour" : "Réinstaller") : "Réessayer"}</button>
    ${j.version ? `<button data-jeu="redemarrer" data-slug="${j.slug}" ${travaille ? "disabled" : ""}>Redémarrer</button>` : ""}<button class="danger" data-jeu="retirer" data-slug="${j.slug}" ${j.etat === "travail" ? "disabled" : ""}>Retirer</button>${j.joueurs ? `<span class="note">${j.joueurs} en train de jouer</span>` : ""}</div></li>`;
}
const ligneCompte = (c) => `<li><div class="rangee"><span class="point" style="--c:${c.couleur}"></span><b>${e(c.nom)}</b><span class="note">${c.admin ? "admin, " : ""}vu ${e(quand(c.vu))}</span>
  <span class="rangee pousse"><button data-compte="mdp" data-id="${c.id}" data-nom="${e(c.nom)}">Nouveau mot de passe</button><button data-compte="admin" data-v="${c.admin ? "" : "1"}" data-id="${c.id}" data-nom="${e(c.nom)}">${c.admin ? "Retirer admin" : "Nommer admin"}</button>${c.admin ? "" : `<button class="danger" data-compte="supprimer" data-id="${c.id}" data-nom="${e(c.nom)}">Supprimer</button>`}</span></div></li>`;

async function rafraichir() {
  if (!d.open) return;
  try { etat = await api("admin"); } catch (x) { d.close(); return avis(x.message); }
  peindre(d.querySelector(".jeux"), etat.jeux.length ? etat.jeux.map(ligneJeu).join("") : `<li class="note">${etat.atelier ? "Aucun jeu installé." : "L'atelier ne répond pas : regarde « docker compose logs atelier »."}</li>`);
  peindre(d.querySelector(".comptes"), etat.comptes.map(ligneCompte).join(""));
}
d.addEventListener("close", () => clearInterval(minuteur));
d.addEventListener("click", async (ev) => {
  const b = ev.target.closest("button"); if (!b) return;
  const { jeu, slug, compte, id, nom, v } = b.dataset;
  try {
    if (b.dataset.ferme !== undefined) return d.close();
    if (b.dataset.verifie !== undefined) { b.disabled = true; await api("admin/jeu", { action: "verifier" }).finally(() => (b.disabled = false)); avis("Vérification faite."); }
    if (jeu) {
      const joueurs = etat.jeux.find((j) => j.slug === slug)?.joueurs, coupe = joueurs ? ` ${joueurs} ${joueurs > 1 ? "personnes jouent : leur partie sera coupée" : "personne joue : sa partie sera coupée"}.` : "";
      if (jeu === "retirer" && !(await demander(`Le jeu ${slug} disparaît de la salle.${coupe} Tu pourras le rajouter avec son adresse.`, "Retirer le jeu"))) return;
      if (jeu !== "retirer" && coupe && !(await demander(coupe.trim(), "Continuer quand même"))) return;
      await api("admin/jeu", { action: jeu, slug });
    }
    if (compte === "mdp") { if (!(await demander(`${nom} sera déconnecté et son ancien mot de passe ne marchera plus.`, "Créer un mot de passe"))) return; const r = await api("admin/compte", { action: "mdp", id }); await demander(`Nouveau mot de passe de ${nom} : ${r.mdp}`, "C'est noté"); }
    if (compte === "admin") { if (v && !(await demander(`${nom} pourra installer des jeux et gérer les comptes.`, "Nommer admin"))) return; await api("admin/compte", { action: "admin", id, v: !!v }); }
    if (compte === "supprimer") { if (!(await demander(`Le compte de ${nom} et ses scores seront effacés.`, "Supprimer le compte"))) return; await api("admin/compte", { action: "supprimer", id }); }
    await rafraichir();
  } catch (x) { avis(x.message); }
});
export const admin = {
  rafraichir,
  ouvrir() {
    d.innerHTML = `<div class="tete"><h2>Gérer les jeux</h2><button data-ferme>Fermer</button></div>
      <form><section><label for="url">Ajouter un jeu</label><div class="colle"><input id="url" name="url" type="url" placeholder="https://github.com/pseudo/mon-jeu" autocomplete="off" required><button class="fort">Ajouter ce jeu</button></div><p class="note">L'adresse du dépôt Git. Il doit contenir un Dockerfile, et un dossier hub/ pour le nom, l'image et le lien avec la salle.</p></section></form>
      <section><div class="tete"><h3>Jeux installés</h3><button data-verifie>Chercher des mises à jour</button></div><ol class="liste jeux"></ol></section><section><h3>Comptes</h3><ol class="liste comptes"></ol></section>`;
    d.querySelector("form").onsubmit = async (ev) => { ev.preventDefault(); const f = ev.target; try { await api("admin/jeu", { action: "ajouter", url: f.url.value }); f.reset(); avis("C'est parti, l'installation prend quelques minutes."); rafraichir(); } catch (x) { avis(x.message); } };
    d.showModal(); void rafraichir(); clearInterval(minuteur); minuteur = setInterval(rafraichir, 2000);
  },
};
