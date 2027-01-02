# Ajouter un jeu au hub

Il faut deux choses dans ton dépôt : **un `Dockerfile`** et **un dossier `hub/`**. Ensuite, l'admin colle l'adresse du dépôt, et c'est en ligne.

```
mon-jeu/
  Dockerfile
  package-lock.json (ou l'équivalent dans ton langage)
  hub/
    jeu.json        la fiche : joueurs, durée, règles, touches…   (obligatoire)
    vignette.webp   l'image du jeu, en grand, 1280 × 800          (conseillé)
    pont.js         le lien entre ton jeu et le salon             (si ton jeu a déjà ses salons)
  …ton jeu
```

L'image fait beaucoup : dans le hub, c'est elle qu'on voit d'abord, en grand au milieu, puis en petit sur les côtés. Prends une vraie scène du jeu, avec le sujet au centre et sans petit texte.

Le plus rapide : partir de [`modele/`](../modele), un petit jeu complet qui respecte tout ce qui suit.

## 1. Les règles pour être accepté

**Ton jeu tient dans son dépôt.**

1. Images, sons, polices et bibliothèques sont dans le dépôt. Rien n'est chargé ailleurs, rien n'est envoyé ailleurs : c'est bloqué.
2. Pas de mot de passe, de clé ni de fichier `.env` dans le dépôt, le `Dockerfile` ou `jeu.json`.
3. Les paquets ont une version fixe : `package-lock.json` et `npm ci`, et une image de départ avec sa version (`node:24-alpine`, pas `node` ni `latest`).

**Ton conteneur demande le minimum.**

4. Il ne tourne pas en « root » : finis le `Dockerfile` par `USER node`, ou un autre nom.
5. Il écoute sur un port au-dessus de 1024, et n'écrit que dans `/tmp` (ou `/data` avec `"donnees": true`).
6. Pas d'étiquettes `hub.` ou `com.docker.`, ni d'accès spécial au réseau ou au système pendant la construction : le jeu est refusé.

**Ton serveur ne fait confiance à personne.**

7. C'est lui qui décide des coups et des scores. Un message de travers est ignoré, il n'arrête pas le jeu : taille limitée (16 Ko suffisent souvent), textes raccourcis, nombre de salles limité, salles vides fermées.
8. `hub.moi.id` est connu de tout le salon. Il ne suffit pas pour rendre sa place à quelqu'un : voir la clé [plus bas](#un-jeu-neuf).

**Ta page reste un jeu.**

9. Elle ne demande jamais de mot de passe, d'adresse mail ou de paiement, et n'imite pas les écrans du hub.
10. Un nom de joueur s'affiche avec `textContent`, jamais avec `innerHTML`.
11. Pas de cookies ni de fenêtres du navigateur (`alert`, `confirm`, `prompt`). `sessionStorage` reste sous 60 Ko et `localStorage` sous 300 Ko, sans écrire à chaque image.

Une partie est vérifiée automatiquement : à l'essai chez toi (étape 6), puis à l'installation, où l'admin voit ce qui reste à corriger.

## 2. Le Dockerfile

- Il est à la racine du dépôt.
- Le jeu écoute en HTTP et WebSocket sur le port donné par `PORT` (8080), sur toutes les adresses (`0.0.0.0`, pas `127.0.0.1`).
- `GET /` renvoie la page du jeu.
- Une fois lancé, il n'a pas Internet : tout ce dont il a besoin est dans l'image.

```dockerfile
FROM node:24-alpine
WORKDIR /jeu
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
USER node
CMD ["node", "serveur.js"]
```

## 3. La fiche : `hub/jeu.json`

C'est le seul endroit où le hub va chercher ce qu'il montre du jeu : sa fiche, les rayons où il est rangé, le tri, et les conseils du genre « il faut être au moins deux ». Mets les vraies valeurs, pas les plus flatteuses.

```json
{
  "nom": "Mon jeu",
  "description": "Une phrase ou deux : ce qu'on fait, et comment on gagne.",
  "couleur": "#e4572e",
  "duree": { "min": 5, "max": 10 },
  "joueurs": { "min": 2, "max": 8, "ideal": { "min": 4, "max": 6 }, "robots": true },
  "niveau": "facile",
  "genres": ["course", "combat"],
  "camps": "chacun",
  "ecran": "chacun",
  "telephone": true,
  "enCours": true,
  "but": "Arrive le premier, ou sois le dernier en piste.",
  "regles": [
    "Une phrase par règle, avec des mots simples.",
    "Commence par ce qu'il faut savoir pour ne pas perdre tout de suite."
  ],
  "commandes": [
    { "action": "Tourner", "ordinateur": "← →", "telephone": "Glisser le doigt" },
    { "action": "Sauter", "ordinateur": "Espace", "telephone": "Toucher" }
  ]
}
```

**Ce que voient les joueurs.** Remplis tout : ce qui manque est signalé à l'admin.

| Champ | Ce qu'on y met |
| --- | --- |
| `nom` | 40 lettres au plus |
| `description` | Ce qu'on fait et comment on gagne, 240 lettres au plus |
| `couleur` | La couleur du jeu, `"#rrggbb"`. Tout l'écran la prend. |
| `duree` | Une partie, en minutes : `{ "min": 5, "max": 10 }`, ou `10`. Jusqu'à 10 minutes au plus, le jeu est aussi dans « Vite fait ». |
| `joueurs.min`, `joueurs.max` | Le minimum pour que ça démarre vraiment, robots non compris, et le maximum |
| `joueurs.ideal` | À combien c'est le mieux : `{ "min": 4, "max": 6 }`. Le jeu passe devant quand le salon a cette taille. |
| `joueurs.robots` | `true` si des robots peuvent compléter |
| `niveau` | `"facile"` (on comprend tout de suite), `"moyen"` (une partie pour apprendre) ou `"exigeant"` (plusieurs) |
| `genres` | Un à trois : `course`, `adresse`, `combat`, `stratégie`, `réflexion`, `ambiance`, `sport`, `aventure`, `cartes`, `quiz`. Chaque genre est un rayon du hub : mets ceux où on viendrait chercher ton jeu. |
| `camps` | `"chacun"` pour soi (d'origine), `"equipes"`, ou `"ensemble"` contre le jeu |
| `but` | Comment on gagne, en une phrase, 160 lettres au plus |
| `regles` | Huit phrases au plus, de 200 lettres |
| `commandes` | Douze au plus : `action`, puis `ordinateur`, `telephone`, ou les deux |

**Comment le jeu se joue.**

| Champ | Ce qu'on y met |
| --- | --- |
| `ecran` | `"chacun"` (d'origine) : chacun joue sur son écran. `"commun"` : le jeu est sur la télé, les téléphones servent de manettes. Voir [plus bas](#un-jeu-à-un-seul-écran). |
| `telephone` | `true` si ça se joue bien au doigt, `"paysage"` s'il faut tourner le téléphone. Sinon, le hub prévient ceux qui sont sur téléphone. |
| `enCours` | `false` si on ne peut pas entrer quand la partie a commencé |
| `son` | `true` si le jeu se joue sur la musique du maître du salon : voir `hub.partagerSon()` |

**Au besoin, pour le conteneur** : `port` (si ce n'est pas 8080), `memoire` (`"512m"` d'origine, `"1024m"` au plus), `env` (des variables, jamais de secret), `donnees: true` (un dossier `/data` qui survit aux mises à jour).

## 4. Parler au salon

Dans la page du jeu, le hub ajoute `window.hub`. **Pas de pseudo à demander, pas de code à partager** : le hub sait déjà qui joue ensemble.

| | |
| --- | --- |
| `hub.partie` | L'identifiant de la partie. Tous ceux qui ont le même jouent ensemble. |
| `hub.moi` | `{ id, nom, couleur, hote }` |
| `hub.joueurs` | Tous ceux qui jouent, au moment d'entrer : tout le salon |
| `hub.fini(resultats)` | La partie est finie : `[{ id, score }]`, ou `[{ id, rang }]`. À la place de `id`, tu peux donner `nom`. |
| `hub.quitter()` | Comme « Quitter le jeu » en haut : le hub demande, puis on revient au salon. Le maître du salon ramène tout le monde, un autre joueur sort seul. Ne pose pas toi-même la question |
| `hub.partagerSon()` | Le son d'un onglet du maître du salon (voir [plus bas](#un-jeu-qui-écoute-la-musique)) |
| `hub.fermer()` | Plus personne ne peut entrer dans cette partie. `hub.fermer(false)` : on peut de nouveau. |

### Les réglages se font dans ton jeu

Carte, robots, championnat, niveau… : le hub n'en sait rien. Tu peux donc en ajouter ou en changer sans toucher à `hub/`. S'il y a quelque chose à choisir, **ton jeu s'ouvre sur son écran de réglages, il ne démarre pas tout seul** :

- `hub.moi.hote` est vrai pour le maître du salon : lui seul règle et lance. Si l'hôte s'en va, un autre joueur prend sa place.
- Tout est déjà choisi en arrivant, robots compris : on peut lancer sans rien changer.
- Un grand titre lui dit quoi faire : « Règle la partie, puis lance-la ». Un seul gros bouton : « Lancer la partie ».
- Les autres voient ses choix en direct, et qui on attend : « Léo règle la partie ». Rien à toucher, pas de deuxième « Je suis prêt » : ils l'ont déjà dit dans le salon.
- Des images et des boutons, pas des listes déroulantes. Les gens ne connaissent pas ton jeu : une phrase courte explique chaque mode.
- À la fin, le maître du salon a « Rejouer » et « Changer les réglages ».

Un jeu sans réglages peut démarrer dès que tout le monde est là. Les anciennes fiches avec `options` marchent encore, mais n'en écris plus.

### Un jeu neuf

Le serveur range les joueurs par `hub.partie`. Tout le salon connaît `hub.moi.id` : pour rendre sa place à quelqu'un, demande aussi une clé au hasard, gardée dans `sessionStorage`.

```js
const cle = (sessionStorage.cle ??= crypto.getRandomValues(new Uint32Array(4)).join("-"));
const adresse = new URL("ws", location.href);           // relative : important
adresse.protocol = adresse.protocol.replace("http", "ws");
const ws = new WebSocket(adresse);
ws.onopen = () => ws.send(JSON.stringify({ t: "entrer", salle: hub.partie, cle, ...hub.moi }));
```

Si quelqu'un revient avec le même `id` et la même clé, rends-lui sa place. C'est tout ce qu'il faut pour qu'un Alt+F4 ne soit pas grave.

### Un jeu qui a déjà ses salons à code

Ne change pas ton jeu : écris `hub/pont.js`, chargé avant lui. L'hôte crée le salon et partage son code, les autres entrent avec.

```js
if (window.hub) {
  hub.ecouter({
    // Chaque message JSON reçu par le jeu sur son WebSocket
    recu(m, parler) {
      if (m.type === "salon" && hub.moi.hote) hub.partager(m.code);
      if (m.type === "fin") hub.fini(m.classement.map((j) => ({ nom: j.nom, score: j.points })));
    },
  });
  addEventListener("load", () => hub.entrer(
    () => document.querySelector("#creer").click(),                  // je suis l'hôte
    (code) => { champ.value = code; document.querySelector("#rejoindre").click(); },
  ));
  hub.retours("#quitter");       // ces boutons ramènent au salon
  hub.cacher("#copier-lien");    // ce qui ne sert plus à rien
}
```

`ecouter` accepte aussi `ouvert(parler)` (la connexion est faite) et `envoye(m)` (ce que le jeu envoie). `parler(objet)` envoie un message au serveur du jeu.

### Un jeu à un seul écran

Avec `"ecran": "commun"`, le hub ouvre la même page partout, et `hub.role` dit quoi montrer :

| `hub.role` | Où | `hub.moi` |
| --- | --- | --- |
| `"ecran"` | La télé ou le beamer. Il montre le jeu, et ne joue pas. | `{ id: "ecran", … }` |
| `"manette"` | Le téléphone de chaque joueur | Le joueur |
| `"joueur"` | Un jeu normal, où chacun a son écran | Le joueur |

```js
if (hub.role === "ecran") montrerLeJeu(); else montrerLaManette();
```

Le serveur du jeu réunit tout le monde avec `hub.partie`, comme d'habitude. C'est l'écran qui appelle `hub.fini(…)`. Avec un pont et des salons à code, c'est aussi l'écran qui crée le salon : `hub.entrer(creer, rejoindre)` s'en occupe.

L'écran peut être rechargé en pleine partie : il doit pouvoir tout redessiner à partir de ce que dit le serveur. La partie ne se lance que si un grand écran est ouvert, et les téléphones sont prévenus s'il s'éteint.

### Un jeu qui écoute la musique

Un cadre isolé n'a pas le droit de capter un onglet : le hub le fait à sa place. Il faut `"son": true` dans la fiche, un clic du maître du salon, et Chrome ou Edge. Le navigateur demande quel onglet partager ; le jeu ne reçoit que le son, jamais l'image. C'est toujours un onglet, jamais une fenêtre ni tout l'ordinateur, et une seule demande à la fois.

```js
bouton.onclick = async () => {
  try {
    const { port, frequence } = await hub.partagerSon();   // 48000
    port.onmessage = ({ data }) => { if (data) jouer(data[0], data[1]); else fini(); };   // gauche et droite, 1024 échantillons
  } catch (e) { montrer(e.message); }   // refusé, annulé, ou pas de son coché
};
```

L'onglet partagé se tait chez le maître du salon : au jeu de rejouer le son, pour lui aussi. `hub.arreterSon()` arrête le partage ; quitter le jeu ou changer de maître du salon aussi : ton jeu reçoit alors `null`, et doit continuer sans planter.

Si tu envoies la musique aux autres joueurs, compresse-la (`AudioEncoder`, en Opus) : brute, elle prend environ 3 Mbit/s par joueur. Ne l'enregistre pas.

## 5. Ce qui change dans le cadre du hub

`localStorage`, `sessionStorage` et les Workers marchent comme d'habitude. Pour les adresses, préfère `assets/x.png` à `/assets/x.png` : le hub corrige les deuxièmes presque partout, mais les premières marchent toujours.

## 6. Essayer avant d'envoyer

Ton jeu lancé de ton côté (disons sur le port 3000), depuis le dossier du hub :

```sh
npm install
npm run essayer -- ../mon-jeu http://localhost:3000
```

La commande dit ce qui manque dans ta fiche et ce qui ne respecte pas les règles. Puis ouvre `http://localhost:8080` et crée un salon. Pour le deuxième joueur, ouvre le lien du salon dans une fenêtre privée. Pour un jeu à un seul écran : « Menu », puis « Montrer sur une télé ». À vérifier :

- [ ] « La fiche est complète », et rien à corriger
- [ ] « Comment on joue ? » suffit à quelqu'un qui n'a jamais vu le jeu
- [ ] À deux, on arrive ensemble dans la même partie
- [ ] S'il y a des réglages : le maître du salon les voit en arrivant, les autres voient ses choix, et lui seul lance
- [ ] Je ferme l'onglet en pleine partie, je reviens : je retrouve ma place
- [ ] « Quitter » dans ton jeu : le hub demande, puis on est au salon
- [ ] Un ami quitte le jeu tout seul : la partie continue, et il peut y revenir si ton jeu le permet
- [ ] « Recommencer » : une nouvelle partie démarre tout de suite, sans rien garder de l'ancienne
- [ ] Quelqu'un entre en cours de partie (ou `enCours` est à `false`)
- [ ] Jeu à un seul écran : je recharge la télé en pleine partie, le jeu revient
- [ ] À la fin, le classement s'affiche en haut
- [ ] Aucune erreur dans la console du navigateur (F12)
- [ ] `docker build .` passe

## 7. Mettre en ligne

Envoie sur GitHub, puis donne l'adresse du dépôt à l'admin. Pour les mises à jour : tu envoies ta nouvelle version, l'admin voit « Une nouvelle version est disponible » et clique sur « Mettre à jour ».
