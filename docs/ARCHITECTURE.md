# Architecture du hub

Statut : **proposition, à valider**.

## Le but

- Un seul nom de domaine et un seul enregistrement DNS, quel que soit le nombre de jeux.
- Un salon commun : pseudo, amis, choix du jeu, lancement, résultats.
- Un jeu = une image Docker. Ajouter un jeu ne demande ni DNS, ni certificat, ni changement dans le code du hub.

## Vue d'ensemble

```
 Navigateur ──► hub.mondomaine ──► conteneur HUB (seul exposé)
                                     ├─ /             accueil, salons, scores
                                     ├─ /g/yolodom/ ─► conteneur yolodom   (réseau privé)
                                     └─ /g/autre/   ─► conteneur autre     (réseau privé)
```

Le hub fait deux choses : le salon commun, et le relais (HTTP et WebSocket) vers les jeux. Le jeu s'affiche dans un cadre, à l'intérieur de la page du hub.

## Déroulé d'une partie

1. Un joueur ouvre le hub, choisit un pseudo et une couleur, crée un salon et envoie le lien.
2. Le salon choisit un jeu. Le hub connaît le nombre de joueurs accepté par chaque jeu.
3. Tout le monde est prêt : le hub appelle le conteneur du jeu et lui donne la liste des joueurs, avec un jeton secret par joueur.
4. Chaque navigateur ouvre `/g/<jeu>/` avec son jeton. Le jeu sait qui c'est : ni menu, ni pseudo, ni code à retaper.
5. À la fin, le jeu envoie le classement au hub. Tout le monde revient dans le même salon, prêt pour le jeu suivant.

## Le contrat d'un jeu (ébauche)

| Un jeu doit | Pourquoi |
|---|---|
| être une image Docker qui écoute sur `PORT` | le hub lance tous les jeux de la même façon |
| n'utiliser que des URLs relatives (`./assets`, `ws`), jamais `/assets` ou `/ws` | il est servi sous `/g/<jeu>/` |
| répondre à `GET /health` | savoir s'il est en vie |
| exposer `GET /hub.json` : nom, description, image, joueurs min et max | il apparaît tout seul dans la liste |
| accepter `POST /hub/matches` : joueurs, jetons, adresse de retour | créer la partie depuis le salon |
| envoyer le classement à l'adresse de retour | scores et retour au salon |
| se passer de cookies et de `localStorage` | le cadre isolé les bloque ; le jeton les remplace |

Les noms exacts seront fixés avec Yolodom, premier jeu intégré.

## Ajouter un jeu

Le créateur publie son image, on ajoute une entrée dans `games.yml` (nom + image), puis on lance une commande. Elle génère la configuration Docker, démarre le jeu et vérifie qu'il respecte le contrat. Le créateur n'écrit pas de configuration Docker lui-même : il ne peut donc pas demander l'accès au disque du serveur.

## Sécurité : le code vient des amis, mais tourne chez nous

- **Navigateur** : chaque jeu est servi avec l'en-tête `Content-Security-Policy: sandbox` (sans `allow-same-origin`). Il ne peut pas lire la session du hub.
- **Appels au hub** : un jeu isolé peut encore envoyer une requête au hub, mais sans cookie et sans lire la réponse. Le hub doit donc refuser toute action sans session, et vérifier `Origin` sur ses WebSockets.
- **Serveur** : aucun port exposé, aucun accès au réseau local ni à Internet, un réseau séparé par jeu, mémoire et processeur limités, aucun volume par défaut.

## Vérifié

Essai du 27.12.2026 avec une copie de Yolodom derrière un relais de test, dans Edge 159 :

| Essai | Résultat |
|---|---|
| Yolodom sans modification sous `/g/yolodom/` | ne marche pas : reste sur « Connexion au serveur… » |
| Yolodom avec URLs relatives (2 changements : option `--base ./` de Vite, adresse du WebSocket) | marche, partie solo lancée, dans le cadre isolé |
| Jeu « espion » sans isolation | lit le `localStorage`, la page et la session du hub |
| Jeu « espion » avec isolation | cookies, `localStorage`, page et API du hub bloqués |

Pas encore testés : l'isolation Docker, une partie à plusieurs à travers le hub, et les téléphones. Le navigateur intégré de l'app Claude n'affiche pas les jeux dans le cadre isolé : tester dans un vrai navigateur.

## Choix écartés

- **Un sous-domaine par jeu** (`yolodom.hub…`) : les jeux marcheraient sans modification, mais il faut un DNS et un certificat génériques, et ce n'est plus une seule adresse.
- **Chaque jeu garde son propre salon** : rien à adapter, mais il faut retaper pseudo et code à chaque jeu.
- **Détection automatique par le socket Docker** : donne au hub le contrôle de tout le serveur.

## Technique

Node 24 et TypeScript, `ws` pour le temps réel, comme Yolodom. SQLite pour les scores. Pas de comptes au départ : un pseudo et une session.

## Étapes

1. Le hub : accueil, salon commun, relais, et un mini-jeu d'exemple qui sert de modèle.
2. Yolodom intégré ; son mode autonome est conservé.
3. `games.yml`, la commande d'ajout et la vérification du contrat.
4. Le guide pour les amis.
5. Mise en ligne, puis scores communs.
