# Le Hub

Un seul site pour tous nos mini-jeux : on se retrouve dans un salon, on choisit un jeu, tout le monde joue.

- **Pas de compte** : un nom, un petit ver de terre à habiller, et on y est.
- **Les salons** : on en crée un en un clic, on invite avec un lien, un code à quatre lettres ou un carré à scanner. Le même lien resservira la prochaine fois, classement compris.
- **Un jeu à la fois, en grand** : chacun touche le jeu qui lui fait envie et son ver va s'y poser. Le **maître du salon** décide.
- **On sait toujours quoi faire** : une phrase en grand dit qui on attend. Chacun touche « Je suis prêt », et ça part tout seul.
- **Rien ne se perd** : page fermée, ordinateur planté… on rouvre le site et on reprend sa place.
- **Les jeux** : un dépôt Git et un conteneur Docker chacun. L'admin les ajoute avec leur adresse et les met à jour avec un bouton.

## Jouer

**Chacun chez soi.** « Créer un salon », puis « Inviter » : envoie le lien à tes amis. Un clic dessus les amène directement dans ton salon, même s'ils étaient dans un autre.

**Tous dans la même pièce, avec un beamer ou une télé.** Sur l'ordinateur branché à la télé : « Ouvrir un salon sur une télé ». Elle affiche un carré à scanner, puis le salon ; chacun entre avec son téléphone, et tout se choisit depuis les téléphones. Pour un salon déjà ouvert : « Menu », puis « Afficher sur une télé ».

Il y a deux sortes de jeux : **chacun son écran**, et **un seul écran**, où le jeu est sur la télé et les téléphones servent de manettes. Chaque sorte a son onglet. Les quatre premiers sont de la première sorte. Apex Rush, Colosses et High Tide se jouent sur ordinateur ; P'tites Cordes se joue aussi au doigt.

### Qui fait quoi

| | Tout le monde | Le maître du salon |
| --- | --- | --- |
| Avant | Dire son envie, « Je suis prêt » ou « Je regarde cette fois » | Choisir le jeu et ses réglages, commencer sans ceux qui manquent |
| Pendant, dans « Menu » | Continuer, voir les gens, quitter le salon (les autres continuent) | Recommencer, passer à un autre jeu |
| Les gens | Proposer un autre maître du salon | Donner son rôle, sortir quelqu'un |

Le maître du salon est celui qui l'a créé. **Pour en changer**, il touche un nom dans « Menu » et donne son rôle, ou n'importe qui propose quelqu'un : tout le monde vote, et ça passe dès que plus de la moitié dit oui. S'il s'en va, le plus ancien le remplace jusqu'à son retour.

**Sortir quelqu'un** : le maître du salon touche son nom dans « Menu ». La personne peut revenir avec le code, sauf s'il a coché « Ne plus laisser revenir ».

**Changer d'appareil.** « Menu », « Mon ver et mon nom », puis « Faire un lien » : il ouvre ton ver et ta place sur l'autre appareil. Il sert une fois, pendant un quart d'heure.

## Installer

Il faut Docker, et Compose 2.24 ou plus.

```sh
git clone https://github.com/KevinJordil/hub.git
cd hub
docker compose up -d --build
```

Le hub répond sur `http://localhost:8080`. Les quatre premiers jeux (Apex Rush, Colosses, High Tide, P'tites Cordes) s'installent ensuite tout seuls : chacun apparaît quand il est prêt, il faut compter quelques minutes. Pour les dépôts privés, voir juste en dessous.

### Dépôts privés

Les dépôts publics marchent directement. Pour les privés, le hub utilise **le compte GitHub connecté sur le serveur** : tout ce que ce compte peut voir, y compris les dépôts que d'autres partagent avec lui, peut être ajouté.

```sh
gh auth login      # une fois, si ce n'est pas déjà fait (https://cli.github.com)
sh github.sh       # donne cette connexion au hub
```

Les jeux qui attendaient s'installent alors tout seuls. Une clé SSH ne suffit pas : il faut être connecté avec `gh`. Si tu changes de compte ou te reconnectes, relance `sh github.sh`.

La connexion est recopiée dans `.env`, lisible par toi seul et ignoré par Git. Seul l'atelier la reçoit, pour télécharger les dépôts ; ni les jeux, ni les joueurs ne la voient. Pour la retirer : vide `GITHUB_TOKEN` dans `.env`, puis `docker compose up -d`.

### L'admin

Seul l'admin a un mot de passe. Pour le choisir, ou en changer si tu l'as oublié, sur le serveur :

```sh
sh mot-de-passe.sh
```

Il fait entre 8 et 20 caractères. Puis, sur la page d'accueil du site : « Admin », et ce mot de passe.

Sans terminal sur le serveur, on peut aussi passer par un code : celui du premier démarrage est dans `docker compose logs hub`, ou mets le tien après `CODE_ADMIN=` dans `.env` et relance `docker compose up -d`. Ouvre `https://ton-site/#admin`, tape le code et choisis ton mot de passe. Vide ensuite `CODE_ADMIN` et relance.

### Le mettre sur ton domaine

Par défaut, le hub n'écoute que sur la machine elle-même : c'est ton proxy (Caddy, Nginx Proxy Manager, Traefik…) qui l'expose en HTTPS, avec **un seul nom de domaine**. Avec Caddy :

```
hub.mondomaine.ch {
	reverse_proxy localhost:8080
}
```

Avec un autre proxy : laisse passer les WebSockets, garde l'en-tête `Host`, et envoie `X-Forwarded-Proto` et `X-Forwarded-For`. Si le proxy tourne lui-même dans Docker ou sur une autre machine, copie `.env.example` en `.env` et change `ADRESSE`.

## Gérer les jeux

| Je veux | Je fais |
| --- | --- |
| Ajouter un jeu | « Admin », ou « Gérer les jeux » dans le menu, coller l'adresse `https://github.com/…`, « Ajouter ce jeu » |
| Mettre un jeu à jour | « Mettre à jour » à côté du jeu. Le hub regarde toutes les cinq minutes s'il y a du neuf |
| Revenir d'une mise à jour ratée | Rien : si la nouvelle version ne démarre pas, l'ancienne continue de tourner, et l'erreur est affichée |

**Ajouter un jeu, c'est faire tourner le code de quelqu'un sur ta machine** : il est enfermé (pas d'Internet, pas d'accès au réseau ni aux fichiers, mémoire limitée), mais n'ajoute que des dépôts de gens que tu connais.

Pour préparer un jeu : [docs/AJOUTER-UN-JEU.md](docs/AJOUTER-UN-JEU.md).

## Mettre à jour le hub, sauvegarder

« Admin », puis « Mettre à jour le Hub » : il prend la dernière version de `main`, l'essaie, et ne remplace l'ancienne que si elle démarre. Ou, sur le serveur :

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

Comment c'est fait, et pourquoi : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
