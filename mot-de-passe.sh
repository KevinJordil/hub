#!/bin/sh
# Choisir ou changer le mot de passe admin du hub, directement sur le serveur : sh mot-de-passe.sh
# Il se tape sans s'afficher, et ne passe ni par une ligne de commande ni par un fichier.
cd "$(dirname "$0")" || exit 1
[ -t 0 ] || { echo "À lancer dans un terminal : sh mot-de-passe.sh"; exit 1; }
trap 'stty echo; echo; exit 1' INT TERM HUP
stty -echo
printf 'Nouveau mot de passe admin (entre 8 et 20 caractères) : '; IFS= read -r un; echo
printf 'Encore une fois : '; IFS= read -r deux; echo
stty echo
[ "$un" = "$deux" ] || { echo "Les deux ne sont pas pareils. Rien n'a changé."; exit 1; }
printf '%s' "$un" | docker compose -f compose.yaml exec -T hub node -e '
  let mdp = ""; process.stdin.setEncoding("utf8").on("data", (b) => (mdp += b)).on("end", async () => {
    const { Base, mdpTrop } = await import("/hub/serveur/base.ts"), mal = mdpTrop(mdp);
    if (mal) { console.log(mal + " Rien n\u2019a changé."); process.exit(1); }
    const base = new Base(process.env.BASE);
    await base.changerMdp(mdp); base.fermer();
    console.log("C\u2019est fait. Sur le site : « Admin », puis ce mot de passe.");
  });'
