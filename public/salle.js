// Les personnages : qui est où, comment ils marchent, ce qu'ils disent.
const FIGURES = {
  rien: "", casquette: '<path d="M16 25q24-20 48 0l3 3H16z" fill="#1f2a30"/><path d="M58 23h20q4 5-2 6H56z" fill="#1f2a30"/>',
  couronne: '<path d="M21 26V8l9 8 10-12 10 12 9-8v18z" fill="#f0b429" stroke="#a87200" stroke-width="2"/>',
  bonnet: '<path d="M17 28q0-24 23-24t23 24z" fill="#c9402a"/><rect x="14" y="23" width="52" height="8" rx="4" fill="#f2f6f3"/><circle cx="40" cy="4" r="6" fill="#f2f6f3"/>',
  casque: '<path d="M14 42V34a26 26 0 0 1 52 0v8" fill="none" stroke="#1f2a30" stroke-width="6"/><rect x="8" y="36" width="11" height="19" rx="5" fill="#c9402a"/><rect x="61" y="36" width="11" height="19" rx="5" fill="#c9402a"/>',
  fleur: '<g transform="translate(58 20)" fill="#f7a8c9"><circle cy="-7" r="6"/><circle cx="7" cy="-2" r="6"/><circle cx="4" cy="6" r="6"/><circle cx="-4" cy="6" r="6"/><circle cx="-7" cy="-2" r="6"/><circle r="5" fill="#f0b429"/></g>',
  cornes: '<path d="M22 28Q8 22 11 4q9 12 18 16zM58 28q14-6 11-24-9 12-18 16z" fill="#f2f6f3" stroke="#54646b" stroke-width="2"/>',
  melon: '<path d="M22 26q0-22 18-22t18 22z" fill="#1f2a30"/><rect x="11" y="23" width="58" height="6" rx="3" fill="#1f2a30"/><path d="M22 18h36v5H22z" fill="#c9402a"/>',
};
export const NOMS_CHAPEAUX = { rien: "Aucun", casquette: "Casquette", couronne: "Couronne", bonnet: "Bonnet", casque: "Casque audio", fleur: "Fleur", cornes: "Cornes", melon: "Melon" };
export const dessiner = (couleur, chapeau) => `<svg viewBox="0 0 80 104" aria-hidden="true"><ellipse cx="40" cy="100" rx="25" ry="4" fill="#0004"/><g class="corps">
  <rect x="24" y="88" width="12" height="12" rx="5" fill="#1f2a30"/><rect x="44" y="88" width="12" height="12" rx="5" fill="#1f2a30"/>
  <path d="M14 92V46a26 26 0 0 1 52 0v46q-13 6-26 0-13 6-26 0z" fill="${couleur}"/><path d="M54 24q12 8 12 22v46q-6 3-12 3z" fill="#0002"/>
  <circle cx="33" cy="47" r="7" fill="#fff"/><circle cx="51" cy="47" r="7" fill="#fff"/><circle cx="35" cy="48" r="3.4" fill="#1f2a30"/><circle cx="53" cy="48" r="3.4" fill="#1f2a30"/><path d="M37 61q5 5 10 0" fill="none" stroke="#1f2a30" stroke-width="3" stroke-linecap="round"/>
  ${FIGURES[chapeau] ?? ""}</g></svg>`;

const GESTES = { salut: "👋", rire: "😂", coeur: "❤️" };
export class Personnages {
  gens = new Map(); boite; piece; sol; bornes; moi = "";
  constructor(boite, piece, sol, bornes) { this.boite = boite; this.piece = piece; this.sol = sol; this.bornes = bornes; new ResizeObserver(() => { for (const g of this.gens.values()) this.placer(g, true); }).observe(piece); }

  majour(liste, tables, moi) {
    this.moi = moi; const vus = new Set();
    for (const p of liste) {
      vus.add(p.id); let g = this.gens.get(p.id); const neuf = !g;
      if (!g) { const el = document.createElement("div"); el.className = "perso"; el.innerHTML = '<div class="fig"></div><span class="nom"></span>'; this.boite.append(el); this.gens.set(p.id, (g = { el, x: p.x, y: p.y, look: "" })); }
      const look = p.couleur + p.chapeau;
      if (look !== g.look) { g.look = look; g.el.firstChild.innerHTML = dessiner(p.couleur, p.chapeau); }
      g.el.children[1].textContent = p.nom; g.el.classList.toggle("moi", p.id === moi); g.el.classList.toggle("absent", !p.la);
      // À une table, on se tient devant la borne.
      const t = tables.find((x) => x.places.some((y) => y.id === p.id)), rang = t ? t.places.findIndex((y) => y.id === p.id) : 0;
      const poste = t ? `${t.slug}/${t.id}/${rang}/${t.places.length}` : "";
      if (p.id !== moi || neuf || poste !== g.poste) { if (!t) { g.x = p.x; g.y = p.y; } }
      const bouge = poste !== g.poste; g.poste = poste; g.table = t && { slug: t.slug, rang, n: t.places.length, decalage: tables.filter((x) => x.slug === t.slug).indexOf(t) };
      if (neuf) { this.placer(g, true); if (p.id === moi) this.montrer(g); } else if (bouge || !t) this.placer(g);
    }
    for (const [id, g] of this.gens) if (!vus.has(id)) { g.el.remove(); this.gens.delete(id); }
  }
  placer(g, net = false) {
    const P = this.piece.getBoundingClientRect(), S = this.sol.getBoundingClientRect(), haut = S.top - P.top;
    if (!P.width) { g.px = undefined; return; } // la salle est cachée : on se placera à son retour
    let x = (g.x / 100) * (P.width - 90) + 45, y = haut + 46 + (g.y / 100) * Math.max(8, S.height - 125);
    const borne = g.table && this.bornes.querySelector(`[data-slug="${g.table.slug}"]`)?.getBoundingClientRect();
    if (borne) { x = borne.left - P.left + borne.width / 2 + (g.table.rang - (g.table.n - 1) / 2) * Math.min(48, 210 / g.table.n); y = haut + 48 + g.table.decalage * 34 + (g.table.rang % 2) * 8; }
    const loin = Math.hypot(x - (g.px ?? x), y - (g.py ?? y)), duree = net ? 0 : Math.min(1.6, loin / 330);
    if (!net && loin < 1) return;
    g.el.style.setProperty("--marche", `${duree}s`); g.el.style.transform = `translate(${x}px, ${y}px)`; g.el.style.zIndex = Math.round(y); g.px = x; g.py = y;
    if (duree) { g.el.classList.remove("danse"); g.el.classList.add("marche"); clearTimeout(g.fin); g.fin = setTimeout(() => g.el.classList.remove("marche"), duree * 1000); }
  }
  /** Sur un petit écran, la salle déborde : on la fait glisser jusqu'à soi. */
  montrer(g) { const s = this.piece.parentElement; if (g.px) s.scrollLeft = g.px - s.clientWidth / 2; }
  bouger(id, x, y) { const g = this.gens.get(id); if (g) { g.x = x; g.y = y; if (!g.table) this.placer(g); } }
  parler(id, texte, geste = false) {
    const g = this.gens.get(id); if (!g) return;
    g.bulle?.remove(); clearTimeout(g.tait);
    const b = (g.bulle = document.createElement("div")); b.className = geste ? "bulle geste" : "bulle"; b.textContent = texte.length > 90 ? `${texte.slice(0, 88)}…` : texte;
    g.el.append(b); g.tait = setTimeout(() => b.remove(), geste ? 1800 : 3000 + texte.length * 45);
  }
  gestuer(id, quoi) {
    const g = this.gens.get(id); if (!g) return;
    if (GESTES[quoi]) return this.parler(id, GESTES[quoi], true);
    if (quoi === "danse") return void g.el.classList.toggle("danse");
    if (quoi === "saute") { g.el.classList.remove("saute"); void g.el.offsetWidth; g.el.classList.add("saute"); setTimeout(() => g.el.classList.remove("saute"), 620); }
  }
}
