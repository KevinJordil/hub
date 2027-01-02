# Comment le code est rangé

| Dossier | Rôle |
| --- | --- |
| `serveur/` | Le hub. `salle.ts` : les gens d'un salon, leur maître, les votes, le jeu choisi. `jeux.ts` : la fiche de chaque jeu. `hub.ts` assemble. |
| `atelier/` | Installe les jeux et les met à jour. `controle.ts` : ce qui est vérifié sur chacun. |
| `public/` | Le site, sans étape de compilation. `ver.js` dessine les vers, `cadre.js` est ajouté dans la page de chaque jeu. |
| `catalogue/` | Les adresses des premiers jeux. |
| `modele/` | Un petit jeu à copier. |

## Les choix, et pourquoi

**Les jeux n'ont presque rien à changer.** Un jeu garde son serveur et ses salons ; `pont.js` appuie sur les boutons à la place du joueur. Un jeu marche donc toujours sans le hub.

**Tout ce qu'on montre d'un jeu vient de sa fiche** (`hub/jeu.json`), et de nulle part ailleurs. Un champ absent ne casse rien : il n'est pas affiché, et l'admin voit ce qui manque.

**« Pour vous » range les jeux selon qui est là** : d'abord ceux qui vont au nombre de gens et à leurs appareils, puis ceux qui sont les meilleurs à ce nombre, puis les plus courts. Les envies n'y changent rien, sinon les images bougeraient sous le doigt.

**Un salon, un jeu, un bouton.** Le maître du salon choisit, tout le monde joue, et la partie part quand chacun a dit « Je suis prêt ». Pas de tables à ouvrir ni à rejoindre : personne ne se perd. Quand le maître du salon quitte le jeu, tout le monde revient au salon ; quand c'est un autre, il sort seul et la partie continue. Un mot veut dire la même chose partout, dans la barre, dans le menu et sur les boutons du jeu : tout passe par `sortirDuJeu()` dans `hub.js`. S'il s'en va, le plus ancien le remplace jusqu'à son retour.

**L'écran prend la couleur du jeu.** `teinte()` dans `hub.js` part de `couleur` dans `jeu.json` et l'assombrit jusqu'à ce que le blanc se lise. Un nouveau jeu n'a rien d'autre à fournir que sa couleur et son image.

**Reprendre sa place.** La place d'un joueur appartient au joueur, pas à son onglet. Après une coupure, elle l'attend, plus longtemps en partie que dans le salon. Le `sessionStorage` du jeu est gardé pour la durée de la partie : on peut donc finir sur un autre appareil.

**Une mise à jour ne casse rien.** La nouvelle version démarre à côté de l'ancienne, et ne la remplace que si elle répond.

**Un seul serveur, la salle en mémoire.** C'est fait pour une bande de copains. Si le hub redémarre, on garde les joueurs, les salons et les scores, pas les parties en cours.
