// La vitrine : tous les jeux sur une grande roue. Celui qu'on regarde est au milieu, les voisins dépassent de chaque côté.
// Elle ne connaît que des cartes et une position ; ce qu'il y a sur les cartes, et ce qui se passe quand on s'arrête, c'est hub.js.
const VOISINS = 4, calme = matchMedia("(prefers-reduced-motion: reduce)"), borner = (x, a, b) => Math.min(b, Math.max(a, x)), modulo = (x, n) => ((x % n) + n) % n;

export function vitrine(boite, { arrive }) {
  /** pos : où en est la roue, en nombre de cartes. but : où elle va. */
  let ordre = [], cartes = new Map(), pos = 0, but = 0, large = 300, trame = 0, avant = 0, elan = null, glisse = null, vientDeGlisser = false, rangement = 0;
  // À partir de cinq cartes, la roue fait le tour : après la dernière, la première revient.
  const tourne = () => ordre.length > 4, ecart = (i, p) => (tourne() ? modulo(i - p + ordre.length / 2, ordre.length) - ordre.length / 2 : i - p);

  function placer() {
    const n = ordre.length;
    ordre.forEach((cle, i) => {
      const c = cartes.get(cle), d = ecart(i, pos), a = Math.abs(d), voir = borner(Math.min(VOISINS + 0.5 - a, tourne() ? (n / 2 - a) * 2 : 1), 0, 1);
      if (!voir) { if (c.voir !== 0) { c.voir = 0; c.el.style.visibility = "hidden"; c.el.style.opacity = 0; } return; }
      // L'image n'est chargée que lorsque la carte approche.
      if (!c.image) { c.image = true; c.el.querySelector(".vignette").style.backgroundImage = c.el.dataset.image ? `url(${c.el.dataset.image})` : ""; }
      const pres = Math.min(a, 1), loin = Math.max(a - 1, 0), sens = Math.sign(d);
      c.voir = voir; Object.assign(c.el.style, { visibility: "", opacity: voir, zIndex: 100 - Math.round(a * 10), transform: `translate(-50%, 0) translateX(${sens * large * (pres * 0.66 + loin * 0.4)}px) perspective(${large * 2.4}px) rotateY(${-sens * pres * 20}deg) scale(${1 - pres * 0.26 - loin * 0.09})` });
      c.el.style.setProperty("--loin", pres); c.el.dataset.cote = d < -0.5 ? "gauche" : d > 0.5 ? "droite" : "";
    });
  }
  function avancer(t) {
    const dt = Math.max(0, t - avant) / 1000; avant = t; trame = 0; // même sur un appareil lent, la roue arrive à l'heure
    if (elan) { const x = borner((t - elan.t0) / elan.ms, 0, 1); pos = elan.de + (but - elan.de) * (1 - (1 - x) ** 4); if (x === 1) { const fini = elan.fini; elan = null; pos = but; placer(); return fini(true); } }
    else { pos += (but - pos) * (1 - Math.exp(-dt * 11)); if (Math.abs(but - pos) < 0.002) pos = but; }
    placer(); if (pos !== but && !glisse?.pris) lancer(); else avant = 0;
  }
  // Page cachée ou « moins d'animations » : on y est tout de suite.
  function lancer() { if (calme.matches || document.hidden) { pos = but; const fini = elan?.fini; elan = null; placer(); return fini?.(true); } if (!trame) { avant ||= performance.now(); trame = requestAnimationFrame(avancer); } }
  function arreter() { cancelAnimationFrame(trame); trame = 0; avant = 0; const fini = elan?.fini; elan = null; fini?.(false); }
  const iciEst = () => ordre[modulo(Math.round(but), ordre.length)], versIndex = (i) => { but = pos + ecart(i, pos); lancer(); };
  function mesurer() { large = Math.max(120, Math.min((boite.clientHeight - parseFloat(getComputedStyle(boite).paddingTop) - parseFloat(getComputedStyle(boite).paddingBottom)) * 1.6, boite.clientWidth * (boite.clientWidth < 700 ? 0.68 : 0.4))); boite.parentElement.style.setProperty("--large", `${large}px`); boite.parentElement.style.setProperty("--demi", `${large / 2 - 29}px`); placer(); }
  new ResizeObserver(mesurer).observe(boite);

  // --- Au doigt ou à la souris : on attrape la roue, elle suit, puis se cale sur une carte.
  boite.addEventListener("pointerdown", (ev) => { vientDeGlisser = false; if (ev.button || elan || ordre.length < 2) return; glisse = { id: ev.pointerId, x: ev.clientX, de: pos, vite: 0, dernier: ev.clientX, t: ev.timeStamp, pris: false }; });
  boite.addEventListener("pointermove", (ev) => {
    if (glisse?.id !== ev.pointerId) return; const dx = ev.clientX - glisse.x;
    if (!glisse.pris) { if (Math.abs(dx) < 8) return; glisse.pris = true; boite.setPointerCapture(ev.pointerId); boite.classList.add("prise"); arreter(); glisse.de = pos; glisse.x = ev.clientX; return; }
    const dt = Math.max(1, ev.timeStamp - glisse.t); glisse.vite = glisse.vite * 0.6 + ((ev.clientX - glisse.dernier) / dt) * 0.4; glisse.dernier = ev.clientX; glisse.t = ev.timeStamp;
    pos = glisse.de - dx / (large * 0.55); if (!tourne()) pos = borner(pos, -0.4, ordre.length - 0.6); placer();
  });
  function lacher(ev) {
    if (glisse?.id !== ev.pointerId) return; const { pris, vite, t } = glisse; glisse = null; if (!pris) return;
    boite.classList.remove("prise"); vientDeGlisser = true; setTimeout(() => (vientDeGlisser = false), 60); const jet = ev.timeStamp - t > 80 ? 0 : borner((-vite * 160) / (large * 0.55), -3, 3);
    but = Math.round(pos + jet); if (!tourne()) but = borner(but, 0, ordre.length - 1); lancer(); arrive(iciEst());
  }
  boite.addEventListener("pointerup", lacher); boite.addEventListener("pointercancel", lacher);
  // Le clic qui suit un glissement n'en est pas un.
  boite.addEventListener("click", (ev) => { if (vientDeGlisser || elan) { ev.stopImmediatePropagation(); ev.preventDefault(); vientDeGlisser = false; } }, true);
  // À la molette aussi, sauf si elle sert à faire défiler la page.
  let cran = 0, repos = 0;
  boite.addEventListener("wheel", (ev) => {
    const hall = boite.closest(".hall"), v = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : hall.scrollHeight > hall.clientHeight + 2 || document.documentElement.scrollHeight > innerHeight + 2 ? 0 : ev.deltaY; if (!v || ev.ctrlKey || elan) return;
    ev.preventDefault(); if (ev.timeStamp < repos) return; cran += ev.deltaMode ? v * 30 : v; if (Math.abs(cran) < 40) return; repos = ev.timeStamp + 170; pas(Math.sign(cran)); cran = 0;
  }, { passive: false });
  function pas(sens) { const n = ordre.length; if (n < 2 || elan) return; if (tourne()) { but = Math.round(but) + sens; lancer(); } else versIndex(modulo(Math.round(but) + sens, n)); arrive(iciEst()); }

  return {
    pas, get occupee() { return !!elan; }, carte: (cle) => cartes.get(cle)?.el,
    /** Les cartes à montrer, dans l'ordre, et celle du milieu. « dessiner » fait le HTML d'une carte nouvelle ou changée. */
    montrer(jeux, ici, dessiner) {
      const cles = jeux.map((j) => j.slug), change = cles.join() !== ordre.join();
      for (const j of jeux) {
        const html = dessiner(j), c = cartes.get(j.slug); if (c?.html === html) continue;
        const m = document.createElement("template"); m.innerHTML = html; const el = m.content.firstElementChild; if (c) c.el.replaceWith(el); else boite.append(el); cartes.set(j.slug, { el, html });
      }
      if (change) {
        // Les cartes gardées vont à leur nouvelle place sans que celle du milieu bouge ; les autres s'effacent.
        for (const [cle, c] of cartes) if (!cles.includes(cle)) { c.el.remove(); cartes.delete(cle); }
        arreter(); glisse = null; const neuve = !ordre.length; ordre = cles; pos = but = Math.max(0, cles.indexOf(ici));
        if (!neuve) { boite.classList.add("range"); clearTimeout(rangement); rangement = setTimeout(() => boite.classList.remove("range"), 450); }
      } else if (ici && !glisse && !elan && iciEst() !== ici) versIndex(ordre.indexOf(ici));
      placer();
    },
    /** On y est, sans attendre que la roue tourne. */
    poser() { arreter(); pos = but; placer(); },
    /** Un grand tour de roue, qui s'arrête sur cette carte. Faux si quelque chose l'a interrompu. */
    tourner(cle) {
      const i = ordre.indexOf(cle), n = ordre.length; if (i < 0 || elan) return Promise.resolve(false);
      arreter(); return new Promise((fini) => { but = tourne() ? Math.round(pos) + modulo(i - Math.round(pos), n) + n * Math.max(1, Math.round(14 / n)) : i; elan = { de: pos, t0: performance.now(), ms: 2600, fini }; lancer(); });
    },
  };
}
