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
| `serveur/` | Le hub. `base.ts` les joueurs, les salons et les scores (SQLite), `salons.ts` les salons ouverts, `salle.ts` les gens, leur maître, les votes, le jeu choisi, qui est prêt et les grands écrans d'un salon, `relais.ts` le passage vers les jeux, `jeux.ts` la liste des jeux, `hub.ts` assemble. |
| `atelier/` | Va chercher un jeu, le construit, remplace son conteneur. |
| `public/` | Le site, sans étape de compilation. `ver.js` dessine les vers, `cadre.js` est ajouté dans la page de chaque jeu. |
| `catalogue/` | Les adresses des quatre premiers jeux, et la fiche de ceux dont le dépôt n'a pas encore de dossier `hub/` (sinon c'est lui qui compte). |
| `modele/` | Un petit jeu à copier. |

## Les choix, et pourquoi

**Un seul domaine, un chemin par jeu (`/g/<jeu>/`).** Ajouter un jeu ne demande ni DNS ni certificat.

**Chaque jeu dans un cadre isolé** (`sandbox`, sans `allow-same-origin`). Tous les jeux partagent le domaine du hub : sans isolation, n'importe lequel pourrait lire la session des joueurs et agir à leur place. Isolé, il ne voit que lui-même. Ce que l'isolation enlève (`localStorage`, Workers, adresses absolues), `cadre.js` et le relais le rendent.

**Le hub ne touche jamais à Docker.** Parler à Docker, c'est pouvoir tout faire sur la machine. Seul l'atelier le peut ; il n'a pas de port, et n'accepte du hub que six demandes : ajouter, mettre à jour, redémarrer, retirer, vérifier, et mettre à jour le hub lui-même.

**Une mise à jour ne casse rien.** La nouvelle version démarre à côté de l'ancienne. Elle ne la remplace que si elle répond. Pour le hub, c'est pareil : construit depuis `main`, essayé à part, puis remplacé par un petit conteneur qui survit au remplacement de l'atelier. Les pages ouvertes se rechargent toutes seules.

**Les jeux n'ont presque rien à changer.** Un jeu garde son serveur et ses salons ; `pont.js` appuie sur les boutons à la place du joueur. Un jeu marche donc toujours sans le hub.

**Pas de compte pour jouer.** L'appareil reçoit un jeton au hasard, dans un cookie que les pages ne peuvent pas lire ; le hub n'en garde que l'empreinte. C'est ce jeton qui rend sa place à quelqu'un, jamais le pseudo : sinon il suffirait de taper le nom d'un autre pour jouer à sa place. Pour changer d'appareil, un lien à usage unique en relie un deuxième.

**L'admin est à part.** Un seul mot de passe, une session séparée de celle du joueur, et rien d'autre dessus : on peut être admin sans jouer, et jouer sans l'être.

**Un salon est un lien.** Quatre lettres, donc devinables : c'est voulu, un salon n'a rien de secret, et les essais sont freinés. Vide, il quitte la mémoire mais son code et son classement restent trois mois après la dernière visite.

**Un salon, un jeu, un bouton.** Le maître du salon choisit, tout le monde joue, et la partie part quand chacun a dit « Je suis prêt ». Pas de tables à ouvrir ni à rejoindre : personne ne se perd. Seul le maître du salon arrête le jeu, et il emmène tout le monde. S'il quitte ou ferme sa page plus de cinq secondes, la partie continue et le plus ancien le remplace, jusqu'à son retour.

**Le maître du salon est écrit dans la base** (`salons.createur`). Un vote ou un don de rôle y change le nom : l'ancien ne reprend pas sa place en revenant. Un vote à la fois, 45 secondes au plus ; il faut plus de la moitié de ceux qui sont connectés, et il s'arrête dès qu'il ne peut plus passer. Celui qui l'a proposé attend ensuite une minute.

**Sortir quelqu'un vise l'appareil, pas la personne.** Sans compte, on ne peut pas faire mieux : avec une fenêtre privée, elle peut revenir. C'est fait pour les malentendus entre copains. La liste vit avec la salle, en mémoire.

**L'écran prend la couleur du jeu.** `teinte()` dans `hub.js` part de `couleur` dans `jeu.json` et l'assombrit jusqu'à ce que le blanc se lise. Un nouveau jeu n'a rien d'autre à fournir que sa couleur et son image.

**Le grand écran n'est pas un joueur.** Il se connecte au salon sans identité et ne peut que regarder. Seule exception : pendant un jeu à un seul écran, c'est lui qui montre la partie, l'arrête et annonce le résultat.

**Reprendre sa place.** La place d'un joueur appartient au joueur, pas à son onglet. Après une coupure, elle attend 12 secondes dans le salon, 15 minutes en partie. Le `sessionStorage` du jeu (là où les jeux rangent leur jeton de reprise) est gardé par le hub pour la durée de la partie : on peut donc finir sur un autre appareil. Un jeu peut avoir une limite plus courte.

**Un seul serveur, la salle en mémoire.** C'est fait pour une bande de copains. Si le hub redémarre, on garde les joueurs, les salons et les scores, pas les parties en cours.
