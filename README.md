# Le Hub

Un seul site pour tous nos mini-jeux : une salle d'arcade où tout le monde se retrouve, et une borne par jeu.

- **La salle** : chacun a son compte et son personnage, on se balade, on discute, on danse, il y a de la musique.
- **Les tables** : quelqu'un ouvre une table devant une borne, les autres rejoignent, l'hôte lance. On peut entrer en cours de partie si le jeu le permet.
- **Rien ne se perd** : page fermée, ordinateur planté, autre appareil… on se reconnecte et on reprend sa place.
- **Les jeux** : un dépôt Git et un conteneur Docker chacun. On les ajoute avec leur adresse, on les met à jour avec un bouton.

## Installer

Il faut Docker, et Compose 2.24 ou plus.

```sh
git clone https://github.com/KevinJordil/hub.git
cd hub
docker compose up -d --build
```

Le hub répond sur `http://localhost:8080`. Les quatre premiers jeux (Apex Rush, Colosses, High Tide, P'tites Cordes) s'installent ensuite tout seuls : leur borne apparaît quand ils sont prêts, il faut compter quelques minutes.

### Devenir admin

1. Crée ton compte sur le site.
2. Cherche le code dans le journal : `docker compose logs hub`
3. Dans « Mon compte », tape ce code. Il ne sert qu'une fois ; ensuite, un admin peut en nommer d'autres.

Le bouton « Gérer les jeux » apparaît alors en haut de la salle.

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
| Ajouter un jeu | « Gérer les jeux », coller l'adresse `https://github.com/…`, « Ajouter ce jeu » |
| Mettre un jeu à jour | « Mettre à jour » à côté du jeu. Le hub regarde toutes les cinq minutes s'il y a du neuf |
| Revenir d'une mise à jour ratée | Rien : si la nouvelle version ne démarre pas, l'ancienne continue de tourner, et l'erreur est affichée |
| Donner un nouveau mot de passe à quelqu'un | « Gérer les jeux », section « Comptes » |

Les dépôts doivent être publics. **Ajouter un jeu, c'est faire tourner le code de quelqu'un sur ta machine** : il est enfermé (pas d'Internet, pas d'accès au réseau ni aux fichiers, mémoire limitée), mais n'ajoute que des dépôts de gens que tu connais.

Pour préparer un jeu : [docs/AJOUTER-UN-JEU.md](docs/AJOUTER-UN-JEU.md).

## Mettre à jour le hub, sauvegarder

```sh
git pull && docker compose up -d --build
```

Les comptes, les scores et les jeux restent. Les parties en cours sont coupées.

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
