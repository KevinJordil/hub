// Pont entre le salon du hub et Colosses. On arrive tous dans son salon : chacun choisit sa machine, l'hôte lance.
if (window.hub) {
  hub.retours("#leave, #quit"); hub.cacher("#copy");
  let places = [];
  const fin = (m) => {
    const e = m.k === "e" && Array.isArray(m.l) && m.l.find((x) => x?.[0] === "over");
    if (e) hub.fini(e[1].result.rank.map((r, i) => ({ nom: places.find((p) => p.id === r.who && !p.bot)?.name, rang: i + 1 })));
  };
  hub.ecouter({
    recu(m) {
      if (m.k === "welcome" && hub.moi.hote) hub.partager(m.code);
      if (m.k === "room" || m.k === "begin") places = m.seats;
      fin(m);
    },
    envoye: fin, // l'hôte annonce la fin lui-même
  });
  localStorage.setItem("colosses.pseudo", hub.moi.nom);
  addEventListener("load", () => hub.entrer(() => document.querySelector("#friends").click(), (code) => { if (location.hash !== `#${code}`) location.hash = code; }));
}
