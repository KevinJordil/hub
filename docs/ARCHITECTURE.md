# Comment c'est fait

```
Internet ── ton proxy HTTPS ── hub ──┬── jeu-apex-rush      un réseau privé
                                │    ├── jeu-colosses       par jeu, sans
                                │    └── jeu-…              accès à Internet
                                │
                             atelier ── Docker              aucun port ouvert
```

| Partie | Rôle |
| --- | --- |
| `serveur/` | Le hub. `base.ts` les comptes et les scores (SQLite), `salle.ts` les gens et les tables, `relais.ts` le passage vers les jeux, `jeux.ts` la liste des jeux, `hub.ts` assemble. |
| `atelier/` | Va chercher un jeu, le construit, remplace son conteneur. |
| `public/` | Le site, sans étape de compilation. `cadre.js` est ajouté dans la page de chaque jeu. |
| `catalogue/` | Les fiches des quatre premiers jeux. Le dossier `hub/` du dépôt d'un jeu passe avant. |
| `modele/` | Un petit jeu à copier. |

## Les choix, et pourquoi

**Un seul domaine, un chemin par jeu (`/g/<jeu>/`).** Ajouter un jeu ne demande ni DNS ni certificat.

**Chaque jeu dans un cadre isolé** (`sandbox`, sans `allow-same-origin`). Tous les jeux partagent le domaine du hub : sans isolation, n'importe lequel pourrait lire la session des joueurs et agir à leur place. Isolé, il ne voit que lui-même. Ce que l'isolation enlève (`localStorage`, Workers, adresses absolues), `cadre.js` et le relais le rendent.

**Le hub ne touche jamais à Docker.** Parler à Docker, c'est pouvoir tout faire sur la machine. Seul l'atelier le peut ; il n'a pas de port, et n'accepte du hub que cinq demandes : ajouter, mettre à jour, redémarrer, retirer, vérifier.

**Une mise à jour ne casse rien.** La nouvelle version démarre à côté de l'ancienne. Elle ne la remplace que si elle répond.

**Les jeux n'ont presque rien à changer.** Un jeu garde son serveur et ses salons ; `pont.js` appuie sur les boutons à la place du joueur. Un jeu marche donc toujours sans le hub.

**Reprendre sa place.** La place d'un joueur appartient à son compte, pas à son onglet. Après une coupure, elle attend 12 secondes dans la salle, 45 secondes à une table, 15 minutes en partie. Le `sessionStorage` du jeu (là où les jeux rangent leur jeton de reprise) est gardé par le hub pour la durée de la partie : on peut donc finir sur un autre appareil. Un jeu peut avoir une limite plus courte.

**Un seul serveur, la salle en mémoire.** C'est fait pour une bande de copains. Si le hub redémarre, on garde les comptes et les scores, pas les parties en cours.
