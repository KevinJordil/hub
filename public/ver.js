// Les petits vers de terre, dessinés à la volée, et de quoi les habiller.
const N = "#1f2a30", B = "#f7faf8", R = "#c9402a", J = "#f0b429";
const CORPS = "M34 31V63Q34 83 53 83H63";
const etoile = (x, y, r, c) => `<path d="M${x} ${y - r}l${r * 0.3} ${r * 0.68} ${r * 0.7} ${r * 0.1}-${r * 0.52} ${r * 0.5} ${r * 0.14} ${r * 0.72}-${r * 0.62}-${r * 0.36}-${r * 0.62} ${r * 0.36} ${r * 0.14}-${r * 0.72}-${r * 0.52}-${r * 0.5} ${r * 0.7}-${r * 0.1}z" fill="${c}"/>`;
const coeur = (x, y, r, c) => `<path d="M${x} ${y + r}C${x - r * 2} ${y - r * 0.4} ${x - r * 0.7} ${y - r * 1.4} ${x} ${y - r * 0.4}C${x + r * 0.7} ${y - r * 1.4} ${x + r * 2} ${y - r * 0.4} ${x} ${y + r}z" fill="${c}"/>`;
const trait = (d, c, l) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${l}" stroke-linecap="round" stroke-linejoin="round"/>`;

const DESSINS = {
  motif: {
    uni: ["Uni", ""],
    rayures: ["Rayures", `<path d="${CORPS}" fill="none" stroke="#fff9" stroke-width="34" stroke-dasharray="6 9"/>`],
    pois: ["Pois", [[24, 58, 4], [42, 61, 3.4], [30, 71, 3], [45, 77, 4.4], [57, 75, 3.2], [61, 89, 4], [39, 89, 3.4], [71, 80, 3]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fffb"/>`).join("")],
    ventre: ["Ventre clair", trait("M44 50V62Q44 73 56 73H64", "#fff9", 9)],
    etoiles: ["Étoiles", [[26, 60, 5], [42, 66, 4], [40, 85, 5], [57, 80, 5.5], [70, 86, 4]].map((x) => etoile(...x, "#fffc")).join("")],
  },
  chapeau: {
    rien: ["Sans chapeau", ""],
    casquette: ["Casquette", `<path d="M15 23Q34 4 53 23l2 3H15z" fill="${R}"/><path d="M46 22h20q5 4-1 6H46z" fill="#a8301e"/>`],
    couronne: ["Couronne", `<path d="M19 23V6l7 7 8-11 8 11 7-7v17z" fill="${J}" stroke="#a87200" stroke-width="2" stroke-linejoin="round"/>`],
    bonnet: ["Bonnet", `<path d="M17 24Q17 3 34 3t17 21z" fill="#3d8bfd"/><rect x="14" y="20" width="40" height="7" rx="3.5" fill="${B}"/><circle cx="34" cy="3" r="5" fill="${B}"/>`],
    casque: ["Casque audio", `${trait("M14 36V30a20 20 0 0 1 40 0v6", N, 5)}<rect x="9" y="30" width="9" height="16" rx="4" fill="${R}"/><rect x="50" y="30" width="9" height="16" rx="4" fill="${R}"/>`],
    fleur: ["Fleur", `<g transform="translate(47 15)">${[[0, -6], [6, -2], [4, 5], [-4, 5], [-6, -2]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#ffd9ea"/>`).join("")}<circle r="4" fill="${J}"/></g>`],
    cornes: ["Cornes", `<path d="M22 20Q9 15 11 1q8 10 17 13zM46 20q13-5 11-19-8 10-17 13z" fill="${B}" stroke="#8a979c" stroke-width="1.5"/>`],
    melon: ["Chapeau melon", `<path d="M19 21Q19 3 34 3t15 18z" fill="${N}"/><path d="M19 16h30v5H19z" fill="${R}"/><rect x="11" y="19" width="46" height="5" rx="2.5" fill="${N}"/>`],
    fete: ["Chapeau de fête", `<path d="M22 21L34-7l12 28z" fill="#7d5ba6"/><path d="M27 9l14 0M24 16h20" stroke="${J}" stroke-width="3"/>${etoile(34, -7, 6, J)}`],
    chef: ["Toque de chef", `<path d="M22 22V13Q12 11 15 4t11-3q8-7 15 0 9-4 12 3t-7 9v9z" fill="${B}" stroke="#c7d2ce" stroke-width="1.5"/>`],
    pirate: ["Pirate", `<path d="M8 22Q14 0 34 2q20-2 26 20-13-7-26-7T8 22z" fill="${N}"/><circle cx="34" cy="9" r="3.6" fill="${B}"/>${trait("M28 14l12-1M28 13l12 2", B, 1.6)}`],
    haut: ["Haut-de-forme", `<path d="M21 21L19-3h30l-2 24z" fill="${N}"/><path d="M20.5 13h27l-.6 6H21z" fill="#7d5ba6"/><rect x="11" y="19" width="46" height="5" rx="2.5" fill="${N}"/>`],
    sorcier: ["Sorcier", `<path d="M18 21Q30 5 28-8q12 6 22 29z" fill="#3a3f8f"/><path d="M8 23q26-9 52 0-26 7-52 0z" fill="#2b2f70"/>${etoile(33, 9, 5, J)}`],
    aureole: ["Auréole", `<ellipse cx="34" cy="4" rx="15" ry="4" fill="none" stroke="${J}" stroke-width="3.5"/>`],
  },
  lunettes: {
    rien: ["Sans lunettes", ""],
    rondes: ["Rondes", `<g fill="#fff3" stroke="${N}" stroke-width="2.5"><circle cx="28" cy="34" r="9"/><circle cx="46" cy="34" r="9"/></g>`],
    soleil: ["De soleil", `<path d="M17 28h38v5q-1 9-9 9-7 0-8-8h-2q-1 8-8 8-9 0-11-9z" fill="${N}"/>${trait("M23 32l4 5M42 32l4 5", "#fff8", 2)}`],
    coeurs: ["Cœurs", `${coeur(27, 34, 7.5, "#e0315c")}${coeur(46, 34, 7.5, "#e0315c")}${trait("M34 33h5", "#e0315c", 2.5)}`],
    etoiles: ["Étoiles", `${etoile(27, 33, 12, J)}${etoile(46, 33, 12, J)}<circle cx="27" cy="34" r="3" fill="${N}"/><circle cx="46" cy="34" r="3" fill="${N}"/>`],
    relief: ["3D", `<path d="M16 27h40v14H41l-4-5h-2l-4 5H16z" fill="${B}" stroke="#c7d2ce"/><rect x="19" y="30" width="12" height="8" fill="#e0315ccc"/><rect x="41" y="30" width="12" height="8" fill="#28a9e0cc"/>`],
    monocle: ["Monocle", `<circle cx="46" cy="34" r="9" fill="#fff4" stroke="#a87200" stroke-width="2.5"/>${trait("M54 39q5 12-1 20", "#a87200", 1.5)}`],
    plongee: ["Masque de plongée", `<rect x="16" y="24" width="42" height="20" rx="9" fill="#8fd6ee77" stroke="${J}" stroke-width="3.5"/>${trait("M60 44V14", J, 4)}`],
    bandeau: ["Bandeau de pirate", `${trait("M17 26L52 24", N, 2.5)}<path d="M37 26h17q1 15-8 15t-9-15z" fill="${N}"/>`],
  },
  accessoire: {
    rien: ["Rien d'autre", ""],
    moustache: ["Moustache", `<path d="M37 45q-5-5-11 0-4 3-7 0 1 8 9 7 6 0 9-4 3 4 9 4 8 1 9-7-3 3-7 0-6-5-11 0z" fill="#4a2e1f"/>`],
    barbe: ["Barbe", `<path d="M18 40q3 5 10 4 9-3 18 0 5 1 5-4 3 22-16 23Q16 61 18 40z" fill="#e9e2d6"/>${trait("M32 50q5 4 10 0", N, 2.5)}`],
    noeud: ["Nœud papillon", `<path d="M34 59l-13-7v14zM34 59l13-7v14z" fill="${R}"/><circle cx="34" cy="59" r="4" fill="#8e2a1b"/>`],
    echarpe: ["Écharpe", `${trait("M19 57q15 7 30 0", R, 9)}${trait("M43 60l3 15", R, 8)}${trait("M42 72l8-1", B, 3)}`],
    langue: ["Tire la langue", `<path d="M33 48h10v7q-1 5-5 5t-5-5z" fill="#e0315c"/>${trait("M38 50v5", "#a81f42", 1.5)}`],
    clown: ["Nez de clown", `<circle cx="38" cy="41" r="6.5" fill="#e8372c"/><circle cx="36" cy="39" r="1.8" fill="#fff9"/>`],
    medaille: ["Médaille", `${trait("M21 53l13 12 13-12", "#3d8bfd", 4)}<circle cx="34" cy="69" r="7" fill="${J}" stroke="#a87200" stroke-width="2"/>`],
  },
};
export const CATEGORIES = { motif: "Peau", chapeau: "Chapeau", lunettes: "Lunettes", accessoire: "Et avec ça" };
export const nomDe = (quoi, choix) => DESSINS[quoi][choix]?.[0] ?? choix;

/** Un ver entier. Les anneaux, la bague plus claire près du cou : comme un vrai, en plus souriant. */
export const dessiner = (look) => `<svg viewBox="-2 -12 88 116" aria-hidden="true"><ellipse cx="46" cy="100" rx="36" ry="4" fill="#0004"/><g class="corps">
  ${trait(CORPS, look.couleur, 34)}${trait("M22 31V64Q23 86 45 95H63", "#0000001c", 7)}${DESSINS.motif[look.motif]?.[1] ?? ""}
  <path d="${CORPS}" fill="none" stroke="#0002" stroke-width="34" stroke-dasharray="1.6 9" stroke-dashoffset="-22"/>
  <circle cx="28" cy="34" r="7" fill="#fff"/><circle cx="46" cy="34" r="7" fill="#fff"/><g class="yeux"><circle cx="30" cy="35" r="3.5" fill="${N}"/><circle cx="48" cy="35" r="3.5" fill="${N}"/></g>${trait("M32 46q5 5 10 0", N, 2.8)}
  ${["accessoire", "lunettes", "chapeau"].map((q) => DESSINS[q][look[q]]?.[1] ?? "").join("")}</g></svg>`;

/** L'atelier de couture : la couleur, puis une ligne par vêtement, avec avant et après. */
export function habiller(boite, choix, look, change) {
  const peindre = () => {
    const garde = boite.contains(document.activeElement) ? document.activeElement.dataset.cle : null;
    boite.innerHTML = `<div class="apercu">${dessiner(look)}<button type="button" data-cle="hasard">Au hasard</button></div><div class="garde-robe">
      <div class="couleurs" role="group" aria-label="Couleur">${choix.couleur.map((c, i) => `<button type="button" class="pastille" data-cle="c${i}" data-couleur="${c}" style="--c:${c}" aria-label="Couleur ${i + 1}" aria-pressed="${c === look.couleur}"></button>`).join("")}</div>
      ${Object.entries(CATEGORIES).map(([k, nom]) => `<div class="rayon" role="group" aria-label="${nom}"><button type="button" data-cle="${k}-" data-quoi="${k}" data-sens="-1" aria-label="${nom} : précédent">‹</button><span aria-live="polite">${nomDe(k, look[k])}</span><button type="button" data-cle="${k}+" data-quoi="${k}" data-sens="1" aria-label="${nom} : suivant">›</button></div>`).join("")}</div>`;
    if (garde) boite.querySelector(`[data-cle="${garde}"]`)?.focus();
  };
  boite.onclick = (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    if (b.dataset.couleur) look.couleur = b.dataset.couleur;
    else if (b.dataset.quoi) { const l = choix[b.dataset.quoi]; look[b.dataset.quoi] = l[(l.indexOf(look[b.dataset.quoi]) + Number(b.dataset.sens) + l.length) % l.length]; }
    else Object.assign(look, auHasard(choix));
    peindre(); change?.(look);
  };
  peindre();
}
export const auHasard = (choix) => Object.fromEntries(Object.entries(choix).map(([k, l]) => [k, l[Math.floor(Math.random() * l.length)]]));
