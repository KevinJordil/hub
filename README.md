# Le Hub

Un seul site pour tous nos mini-jeux : une salle d'arcade où tout le monde se retrouve, et une borne par jeu.

- **Pas de compte** : un pseudo, un petit ver de terre à habiller, et on y est.
- **Les salons** : on en crée un en un clic, on invite avec un lien, un code à quatre lettres ou un carré à scanner. Le même lien resservira la prochaine fois, classement compris.
- **La salle** : on se balade devant les bornes, on fait coucou, on danse, il y a de la musique.
- **Un seul jeu à la fois** : le créateur du salon clique sur une borne, chacun clique sur « Prêt », et ça part quand tout le monde l'a fait (ou quand l'hôte décide de commencer sans les absents). Tout le salon joue. Après la partie, « Rejouer » ou « Changer de jeu », au choix du créateur.
- **Rien ne se perd** : page fermée, ordinateur planté… on rouvre le site et on reprend sa place.
- **Les jeux** : un dépôt Git et un conteneur Docker chacun. L'admin les ajoute avec leur adresse et les met à jour avec un bouton.

## Jouer

**Chacun chez soi.** « Créer un salon », puis « Inviter » : envoie le lien à tes amis. Un clic dessus les amène directement dans ton salon, même s'ils étaient dans un autre.

**Tous dans la même pièce, avec un beamer ou une télé.** Sur l'ordinateur branché au grand écran : « Ouvrir un salon sur grand écran ». Il affiche la salle et un carré à scanner ; chacun entre avec son téléphone, qui sert à dire « Prêt » et à jouer. On peut aussi afficher un salon déjà ouvert : « Inviter », puis « Afficher sur grand écran ».

Il y a deux sortes de jeux : ceux où **chacun joue sur son écran**, et ceux à **un seul écran**, où le jeu est sur la télé et les téléphones servent de manettes. Chaque sorte a son onglet dans la salle. Les quatre premiers sont de la première sorte. Apex Rush, Colosses et High Tide se jouent au clavier et à la souris ; P'tites Cordes se joue aussi au doigt.

**Changer d'appareil.** « Mon ver », puis « Faire un lien » : il ouvre ton ver et ta place sur l'autre appareil. Il sert une fois, pendant un quart d'heure.

## Installer

Il faut Docker, et Compose 2.24 ou plus.

```sh
git clone https://github.com/KevinJordil/hub.git
cd hub
docker compose up -d --build
```

Le hub répond sur `http://localhost:8080`. Les quatre premiers jeux (Apex Rush, Colosses, High Tide, P'tites Cordes) s'installent ensuite tout seuls : leur borne apparaît quand ils sont prêts, il faut compter quelques minutes. Pour les dépôts privés, voir juste en dessous.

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
| Ajouter un jeu | « Admin » puis « Gérer les jeux », coller l'adresse `https://github.com/…`, « Ajouter ce jeu » |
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
