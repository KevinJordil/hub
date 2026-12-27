// La musique de la salle, jouée en direct par le navigateur : aucun fichier, aucun droit d'auteur.
// Un petit groove de sous-sol en la mineur : batterie, basse, piano électrique, et une mélodie qui change d'une boucle à l'autre.
export const TEMPO = 108;
const PAS = 60 / TEMPO / 4;
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
// Accords (notes MIDI) et basse, une mesure chacun.
const GRILLE = [
  { b: 45, a: [60, 64, 67, 71] }, { b: 50, a: [60, 64, 66, 69] }, { b: 43, a: [59, 62, 66, 69] }, { b: 48, a: [59, 62, 64, 67] },
  { b: 41, a: [57, 60, 64, 67] }, { b: 47, a: [57, 62, 65, 69] }, { b: 40, a: [59, 62, 64, 68] }, { b: 45, a: [60, 64, 67, 71] },
];
const BASSE = "x..x..x...x.x.o.", GROSSE = "x..x..x...x.....", CAISSE = "....x.......x..x", CHARLEY = "x.xxx.xxx.xxx.xo", PIANO = "..x...x....x..x.";
const GAMME = [69, 72, 74, 76, 79, 81, 84];

let ctx = null, sortie, salle, filtre, bruit, pas = 0, prochain = 0, minuteur = 0, volume = 0.5, active = false, enJeu = false, air = [];
function preparer() {
  ctx = new AudioContext();
  sortie = ctx.createGain(); sortie.gain.value = 0;
  filtre = ctx.createBiquadFilter(); filtre.type = "lowpass"; filtre.frequency.value = 9000;
  const presse = ctx.createDynamicsCompressor(); presse.threshold.value = -16; presse.ratio.value = 4;
  salle = ctx.createGain(); salle.connect(filtre).connect(presse).connect(sortie).connect(ctx.destination);
  // Un écho court, pour l'air de la pièce.
  const echo = ctx.createDelay(1), retour = ctx.createGain(); echo.delayTime.value = PAS * 3; retour.gain.value = 0.28;
  salle.echo = ctx.createGain(); salle.echo.gain.value = 0.35; salle.echo.connect(echo).connect(retour).connect(echo); echo.connect(salle);
  bruit = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = bruit.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
const enveloppe = (t, force, attaque, duree, vers) => { const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(force, t + attaque); g.gain.exponentialRampToValueAtTime(0.0001, t + attaque + duree); g.connect(vers); return g; };
function note(t, f, type, force, attaque, duree, vers = salle, coupe = 0) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
  let g = enveloppe(t, force, attaque, duree, vers);
  if (coupe) { const c = ctx.createBiquadFilter(); c.type = "lowpass"; c.Q.value = 4; c.frequency.setValueAtTime(coupe, t); c.frequency.exponentialRampToValueAtTime(coupe / 4, t + duree); c.connect(g); g = c; }
  o.connect(g); o.start(t); o.stop(t + attaque + duree + 0.05); return o;
}
function souffle(t, force, duree, freq, type = "highpass") {
  const s = ctx.createBufferSource(), c = ctx.createBiquadFilter(); s.buffer = bruit; c.type = type; c.frequency.value = freq;
  s.connect(c).connect(enveloppe(t, force, 0.001, duree, salle)); s.start(t, Math.random() * 0.5); s.stop(t + duree + 0.05);
}
function inventer() {
  let i = 3; air = Array.from({ length: 32 }, (_, k) => { if (Math.random() > (k % 4 === 0 ? 0.55 : 0.24)) return null; i = Math.min(6, Math.max(0, i + Math.round(Math.random() * 4 - 2))); return GAMME[i]; });
}
function jouer(n, t) {
  const p = n % 16, mesure = Math.floor(n / 16), tour = Math.floor(mesure / 8), { b, a } = GRILLE[mesure % 8], calme = tour % 4 === 3 && mesure % 8 < 4;
  t += p % 2 ? PAS * 0.16 : 0; // un peu de swing
  if (n % 128 === 0) inventer();
  if (!calme && GROSSE[p] === "x") { const o = note(t, 130, "sine", 0.85, 0.002, 0.24); o.frequency.exponentialRampToValueAtTime(45, t + 0.12); }
  if (CAISSE[p] === "x" && !(calme && p === 15)) { souffle(t, p === 15 ? 0.09 : 0.3, 0.15, 1500); note(t, 190, "triangle", p === 15 ? 0.07 : 0.24, 0.001, 0.09); }
  if (CHARLEY[p] !== ".") souffle(t, p % 4 === 2 ? 0.12 : 0.065, CHARLEY[p] === "o" ? 0.17 : 0.035, 7500);
  if (BASSE[p] !== ".") note(t, hz(BASSE[p] === "o" ? b + 7 : p === 10 ? b + 12 : b), "sawtooth", 0.3, 0.005, 0.2, salle, 620);
  if (PIANO[p] === "x") for (const x of a) { note(t, hz(x), "sine", 0.085, 0.006, 0.34); note(t, hz(x) * 2, "sine", 0.02, 0.003, 0.16); }
  // La mélodie se tait un tour sur deux.
  const m = tour % 2 && p % 2 === 0 ? air[(n / 2) % 32] : null;
  if (m) { note(t, hz(m), "triangle", 0.12, 0.01, 0.26); note(t, hz(m), "triangle", 0.1, 0.01, 0.22, salle.echo); }
}
function avancer() { while (prochain < ctx.currentTime + 0.18) { jouer(pas++, prochain); prochain += PAS; } }

function regler() {
  if (!ctx) return;
  const joue = active && !enJeu;
  sortie.gain.cancelScheduledValues(ctx.currentTime); sortie.gain.setTargetAtTime(joue ? volume * 0.7 : 0, ctx.currentTime, joue ? 0.4 : 0.12);
  clearInterval(minuteur); minuteur = 0;
  if (joue) { void ctx.resume(); prochain = Math.max(prochain, ctx.currentTime + 0.05); minuteur = setInterval(avancer, 50); }
}
// Un onglet caché n'a pas à jouer (et son horloge ralentit).
document.addEventListener("visibilitychange", () => { if (document.hidden) { clearInterval(minuteur); minuteur = 0; if (ctx) sortie.gain.setTargetAtTime(0, ctx.currentTime, 0.05); } else regler(); });

export const musique = {
  get active() { return active; },
  /** À appeler après un geste du joueur : avant, le navigateur refuse tout son. */
  mettre(oui) { active = oui; if (oui && !ctx) preparer(); regler(); },
  volume(v) { volume = v; regler(); },
  enJeu(oui) { if (enJeu !== oui) { enJeu = oui; regler(); } },
  /** Petits sons de la salle. */
  son(quoi) {
    if (!ctx || !active || enJeu || document.hidden) return;
    const t = ctx.currentTime, suite = { arrive: [76, 81], parti: [74, 69], table: [72, 76, 79], victoire: [72, 76, 79, 84, 88] }[quoi] ?? [];
    suite.forEach((n, i) => note(t + i * 0.08, hz(n), "triangle", 0.2, 0.004, 0.2));
  },
};
