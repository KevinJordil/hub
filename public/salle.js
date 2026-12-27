// Les vers dans la salle : qui est où, comment ils rampent, ce qu'ils disent.
import { dessiner } from "/ver.js";
const GESTES = { salut: "👋", rire: "😂", coeur: "❤️" };
export class Personnages {
  gens = new Map(); boite; piece; sol; bornes; moi = "";
  constructor(boite, piece, sol, bornes) { this.boite = boite; this.piece = piece; this.sol = sol; this.bornes = bornes; new ResizeObserver(() => { for (const g of this.gens.values()) this.placer(g, true); }).observe(piece); }

  majour(liste, tables, moi, hote) {
    this.moi = moi; const vus = new Set();
    for (const p of liste) {
      vus.add(p.id); let g = this.gens.get(p.id); const neuf = !g;
      if (!g) { const el = document.createElement("div"); el.className = "perso"; el.innerHTML = '<div class="fig"></div><span class="nom"></span>'; this.boite.append(el); this.gens.set(p.id, (g = { el, x: p.x, y: p.y, look: "" })); }
      const look = JSON.stringify(p.look);
      if (look !== g.look) { g.look = look; g.el.firstChild.innerHTML = dessiner(p.look); }
      g.el.children[1].textContent = p.nom; g.el.classList.toggle("moi", p.id === moi); g.el.classList.toggle("absent", !p.la); g.el.classList.toggle("chef", p.id === hote);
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
    const avant = g.px ?? x, loin = Math.hypot(x - (g.px ?? x), y - (g.py ?? y)), duree = net ? 0 : Math.min(1.6, loin / 330);
    if (!net && loin < 1) return;
    g.el.style.setProperty("--marche", `${duree}s`); g.el.style.transform = `translate(${x}px, ${y}px)`; g.el.style.zIndex = Math.round(y); g.px = x; g.py = y;
    if (duree && Math.abs(x - avant) > 4) g.el.firstChild.style.scale = x > avant ? "-1 1" : "";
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
