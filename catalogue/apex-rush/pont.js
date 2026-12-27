// Pont entre le salon du hub et Apex Rush : crée ou rejoint la course, la lance quand tout le monde est là, note le résultat.
if (window.hub) {
  hub.retours("#exit, .leave"); hub.cacher("#copy, .back.leave");
  let salle = null, entre = false, lancee = false, debut = 0, finie = false;
  hub.ecouter({
    ouvert(parler) {
      debut ||= Date.now();
      if (entre) return; // après une coupure, le jeu revient tout seul
      entre = true;
      const { nom } = hub.moi;
      hub.entrer(() => parler({ type: "create", name: nom }), (code) => parler({ type: "join", name: nom, code }));
    },
    recu(m, parler) {
      if (m.type === "room") {
        salle = m;
        if (m.playing) lancee = true;
        if (m.id !== m.host) return;
        hub.partager(m.code);
        if (lancee) return;
        const la = m.players.filter((p) => !p.bot).length;
        // Quelqu'un ne charge pas : au bout de 20 secondes on part sans lui, il pourra entrer en route.
        if (la < hub.joueurs.length && Date.now() - debut < 20000) return void setTimeout(() => !lancee && this.recu(salle, parler), 1000);
        lancee = true;
        parler({ type: "map", map: Number(hub.options.circuit) });
        parler({ type: "mode", mode: hub.options.mode });
        const robots = Math.min(Math.max(Number(hub.options.robots), la < 2 ? 1 : 0), 8 - la);
        for (let i = 0; i < robots; i++) parler({ type: "add" });
        parler({ type: "start" });
      }
      if (m.type === "state") {
        if (m.phase !== "over") finie = false;
        else if (m.time <= 0 && !finie && salle && (!m.cup || m.cup.done)) {
          finie = true;
          const points = (c) => (m.cup ? (m.cup.points[c.id] ?? 0) : c.score);
          hub.fini(m.cars.map((c) => ({ nom: salle.players.find((p) => p.id === c.id)?.name, score: points(c) })));
        }
      }
    },
  });
}
