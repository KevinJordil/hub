# Le Hub

Un seul site pour tous nos mini-jeux : on se retrouve dans un salon, on choisit un jeu, tout le monde joue.

- **Pas de compte** : un nom, un petit ver de terre à habiller, et on y est.
- **Les salons** : on en crée un en un clic, on invite avec un lien, un code à quatre lettres ou un carré à scanner. Le même lien resservira la prochaine fois, classement compris.
- **On trouve vite à quoi jouer** : chaque jeu a sa fiche (combien de joueurs, combien de temps, les règles, les touches), et ceux qui vont au nombre de gens présents passent devant.
- **Une roue de jeux** : on la fait tourner au doigt, à la souris, à la molette ou avec les flèches, par genre ou par envie du moment (« Vite fait », « Faciles », « Télé »…). « Au hasard » choisit pour vous, et « Voir tous les jeux » les montre d'un coup, avec une recherche.
- **Chacun dit son envie**, et son ver va se poser sur le jeu. Le **maître du salon** décide.
- **On sait toujours quoi faire** : une phrase en grand dit qui on attend. Chacun touche « Je suis prêt », et ça part tout seul.
- **Rien ne se perd** : page fermée, ordinateur planté… on rouvre le site et on reprend sa place.
- **Les jeux** : un dépôt Git et un conteneur Docker chacun. L'admin les ajoute avec leur adresse et les met à jour avec un bouton.

## Jouer

**Chacun chez soi.** « Créer un salon », puis « Inviter » : envoie le lien à tes amis. Un clic dessus les amène directement dans ton salon, même s'ils étaient dans un autre.

**Tous dans la même pièce, avec un beamer ou une télé.** Sur l'ordinateur branché à la télé : « Ouvrir un salon sur une télé ». Elle affiche un carré à scanner, puis le salon ; chacun entre avec son téléphone, et tout se choisit depuis les téléphones. Pour un salon déjà ouvert : « Menu », puis « Montrer sur une télé ».

Il y a deux sortes de jeux : **chacun son écran**, et **un seul écran**, où le jeu est sur la télé et les téléphones servent de manettes. Les jeux à un seul écran ont leur rayon, « Télé ». Les quatre premiers sont de la première sorte. Ptit Wohature, Colosses et High Tide se jouent sur ordinateur ; P'tites Cordes se joue aussi au doigt.

### Qui fait quoi

| | Tout le monde | Le maître du salon |
| --- | --- | --- |
| Avant | Dire son envie, « Je suis prêt » ou « Je regarde cette fois » | Choisir le jeu, commencer sans ceux qui manquent |
| En arrivant dans le jeu | Voir ce que le maître du salon choisit | Régler la partie (carte, robots, championnat…), puis la lancer |
| Pendant, dans la barre du haut | « Quitter le jeu » (on revient seul au salon, les autres continuent), revoir comment on joue, inviter | « Quitter le jeu » (tout le monde revient au salon), recommencer (une nouvelle partie tout de suite), changer de jeu |
| Pendant, dans « Menu » | Continuer, voir les gens, quitter le salon (les autres continuent) | Les mêmes raccourcis, pratique sur téléphone |
| Les gens | Proposer un autre maître du salon | Donner son rôle, sortir quelqu'un, fermer le salon, éteindre les télés |

Le maître du salon est celui qui l'a créé. **Pour en changer**, il touche un nom dans « Menu » et donne son rôle, ou n'importe qui propose quelqu'un : ceux qui sont là depuis au moins deux minutes votent, et ça passe dès que plus de la moitié dit oui. S'il s'en va, le plus ancien le remplace jusqu'à son retour.

**Sortir quelqu'un** : le maître du salon touche son nom dans « Menu ». La personne peut revenir avec le code, sauf s'il a coché « Ne plus laisser revenir ».

**Rester entre soi** : « Menu », puis « Fermer le salon ». Ceux qui y étaient peuvent toujours revenir, personne d'autre n'entre.

**Changer d'appareil.** « Menu », ton nom tout en haut, puis « Faire un lien » : il ouvre ton personnage et ta place sur l'autre appareil. Il sert une fois, pendant un quart d'heure.

## Installer

Il faut Docker, et Compose 2.24 ou plus.

```sh
git clone https://github.com/KevinJordil/hub.git
cd hub
docker compose up -d --build
```

Le hub répond sur `http://localhost:8080`. Les quatre premiers jeux (Ptit Wohature, Colosses, High Tide, P'tites Cordes) s'installent ensuite tout seuls : chacun apparaît quand il est prêt, il faut compter quelques minutes.

Pour les dépôts privés, connecte le serveur à GitHub (`gh auth login`), puis `sh github.sh`.

Le mot de passe de l'admin se choisit sur le serveur, aussi si on l'a oublié : `sh mot-de-passe.sh`. Ensuite, sur la page d'accueil du site : « Admin ».

## L'admin

Une page à part : `/admin`, ou « Admin » sur la page d'accueil et dans « Menu ». Le salon et la partie continuent derrière.

| Je veux | Je fais |
| --- | --- |
| Voir qui est là | « Vue d'ensemble » : chaque salon ouvert, qui est dedans, à quoi il joue, et ce qui reste à faire. Personne d'autre que l'admin ne le voit |
| Ajouter un jeu | « Jeux », « Ajouter un jeu », coller l'adresse `https://github.com/…`, « Ajouter ce jeu » |
| Mettre un jeu à jour | « Mettre à jour » à côté du jeu, ou « Tout mettre à jour ». Le hub regarde toutes les cinq minutes s'il y a du neuf |
| Revenir d'une mise à jour ratée | Rien : si la nouvelle version ne démarre pas, l'ancienne continue de tourner, et l'erreur est affichée |

**Ajouter un jeu, c'est faire tourner le code de quelqu'un sur la machine** : n'ajoute que des dépôts de gens que tu connais. Ce qui ne respecte pas les règles est refusé, ou signalé à côté du jeu.

Les règles à respecter, et comment préparer un jeu : [docs/AJOUTER-UN-JEU.md](docs/AJOUTER-UN-JEU.md).

## Mettre à jour le hub, sauvegarder

« Admin », « Réglages », puis « Mettre à jour le Hub » : il prend la dernière version de `main`, l'essaie, et ne remplace l'ancienne que si elle démarre. Ou, sur le serveur :

```sh
git pull && docker compose up -d --build
```

Les joueurs, les salons, les classements et les jeux restent. Les parties en cours sont coupées.

Tout ce qui compte est dans un seul fichier. Pour en garder une copie :

```sh
docker compose exec hub node -e "new (require('node:sqlite').DatabaseSync)('/donnees/hub.db').exec(\"VACUUM INTO '/tmp/copie.db'\")"
docker compose cp hub:/tmp/copie.db ./hub-sauvegarde.db
```

## Développer

Node 24 ou plus, rien à compiler.

```sh
npm install
npm test
npm start                                               # le hub seul, sans jeu
npm run essayer -- ../mon-jeu http://localhost:3000     # le hub avec un jeu qui tourne à côté
```

Comment le code est rangé : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
