# Ajouter un jeu au hub

Il faut deux choses dans ton dépôt : **un `Dockerfile`** et **un dossier `hub/`**. Ensuite, l'admin colle l'adresse du dépôt, et c'est en ligne.

```
mon-jeu/
  Dockerfile
  hub/
    jeu.json        le nom, la description, les réglages        (obligatoire)
    vignette.webp   l'image sur la borne, 640 × 400             (conseillé)
    pont.js         le lien entre ton jeu et la salle           (si ton jeu a déjà ses salons)
  …ton jeu
```

Le plus rapide : partir de [`modele/`](../modele), un petit jeu complet.

## 1. Le Dockerfile

- Il est à la racine du dépôt.
- Le jeu écoute en HTTP et WebSocket sur le port donné par `PORT` (8080), sur toutes les adresses (`0.0.0.0`, pas `127.0.0.1`).
- `GET /` renvoie la page du jeu.

Le conteneur est enfermé : pas d'Internet, et rien à écrire ailleurs que dans `/tmp`. Tout ce dont le jeu a besoin est donc dans l'image.

## 2. `hub/jeu.json`

```json
{
  "nom": "Mon jeu",
  "description": "Une phrase ou deux : ce qu'on fait, et comment on gagne.",
  "couleur": "#e4572e",
  "duree": "10 min",
  "joueurs": { "min": 1, "max": 8 },
  "enCours": true,
  "options": [
    { "id": "carte", "nom": "Carte", "defaut": "foret", "choix": [
      { "valeur": "foret", "nom": "La forêt" },
      { "valeur": "ville", "nom": "La ville" }
    ] }
  ]
}
```

- `enCours` : peut-on entrer quand la partie a commencé ?
- `options` : les réglages que le créateur du salon choisit avant la partie. Ton jeu les reçoit dans `hub.options`.
- `ecran` : `"chacun"` (d'origine) si chacun joue sur son écran, `"commun"` si le jeu est sur la télé et que les téléphones servent de manettes. Voir [plus bas](#un-jeu-à-un-seul-écran).
- `telephone: true` si ton jeu se joue bien au doigt. Sinon, le hub prévient ceux qui sont sur téléphone.
- Au besoin : `port` (si ce n'est pas 8080), `memoire` (`"512m"` d'origine), `env` (des variables pour le conteneur), `donnees: true` (un dossier `/data` qui survit aux mises à jour).

## 3. Parler à la salle

Dans la page du jeu, le hub ajoute `window.hub`. **Pas de pseudo à demander, pas de code à partager** : le hub sait déjà qui joue ensemble.

| | |
| --- | --- |
| `hub.partie` | L'identifiant de la partie. Tous ceux qui ont le même jouent ensemble. |
| `hub.moi` | `{ id, nom, couleur, hote }` |
| `hub.joueurs` | Tous ceux qui jouent, au moment d'entrer : tout le salon |
| `hub.options` | Les réglages choisis, par exemple `{ "carte": "foret" }` |
| `hub.fini(resultats)` | La partie est finie : `[{ id, score }]`, ou `[{ id, rang }]`. À la place de `id`, tu peux donner `nom`. |
| `hub.quitter()` | Retour au salon du jeu, pour tout le monde. Seul le créateur du salon le peut. |
| `hub.fermer()` | Plus personne ne peut entrer dans cette partie. `hub.fermer(false)` : on peut de nouveau. |

### Un jeu neuf

Le serveur range les joueurs par `hub.partie`, et reconnaît chacun à `hub.moi.id` :

```js
const adresse = new URL("ws", location.href);           // relative : important
adresse.protocol = adresse.protocol.replace("http", "ws");
const ws = new WebSocket(adresse);
ws.onopen = () => ws.send(JSON.stringify({ t: "entrer", salle: hub.partie, ...hub.moi }));
```

Si quelqu'un revient avec le même `id`, rends-lui sa place. C'est tout ce qu'il faut pour qu'un Alt+F4 ne soit pas grave.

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
  hub.retours("#quitter");       // ces boutons ramènent à la salle
  hub.cacher("#copier-lien");    // ce qui ne sert plus à rien
}
```

`ecouter` accepte aussi `ouvert(parler)` (la connexion est faite) et `envoye(m)` (ce que le jeu envoie). `parler(objet)` envoie un message au serveur du jeu. Des exemples qui tournent : [`catalogue/`](../catalogue).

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

## 4. Ce qui change dans le cadre du hub

Ton jeu tourne dans un cadre isolé. `localStorage`, `sessionStorage` et les Workers marchent comme d'habitude. Trois choses à savoir :

- **Adresses** : préfère `assets/x.png` à `/assets/x.png`. Le hub corrige les deuxièmes dans le HTML, le CSS et les modules, mais les premières marchent toujours.
- **Pas de cookies, et pas d'appel à d'autres sites.** Polices et bibliothèques vont dans ton dépôt.
- `localStorage` est limité à 300 Ko par jeu.

## 5. Essayer avant d'envoyer

Ton jeu lancé de ton côté (disons sur le port 3000), depuis le dossier du hub :

```sh
npm install
npm run essayer -- ../mon-jeu http://localhost:3000
```

Ouvre `http://localhost:8080` et crée un salon. Pour le deuxième joueur, ouvre le lien du salon dans une fenêtre privée. Pour un jeu à un seul écran : « Inviter », puis « Afficher sur grand écran ». À vérifier :

- [ ] À deux, on arrive ensemble dans la même partie
- [ ] Je ferme l'onglet en pleine partie, je reviens : je retrouve ma place
- [ ] « Rejouer » : tout le monde redit « Prêt », et une nouvelle partie démarre
- [ ] Quelqu'un entre en cours de partie (ou `enCours` est à `false`)
- [ ] Jeu à un seul écran : je recharge le grand écran en pleine partie, le jeu revient
- [ ] À la fin, le classement s'affiche en haut
- [ ] `docker build .` passe

## 6. Mettre en ligne

Envoie sur GitHub, puis donne l'adresse du dépôt à l'admin. Pour les mises à jour : tu envoies ta nouvelle version, l'admin voit « Une nouvelle version est disponible » et clique sur « Mettre à jour ».
