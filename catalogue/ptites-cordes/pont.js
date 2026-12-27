// Pont entre le salon du hub et P'tites Cordes.
if (window.hub) {
  const $ = (id) => document.getElementById(id);
  hub.retours("#room-back, #on-back, #home"); hub.cacher("#on-copy");
  let moi = -1, salon = null, lancee = false, debut = 0;
  hub.ecouter({
    recu(m, parler) {
      if (m.t === "hi") { moi = m.you; debut ||= Date.now(); }
      if (m.t === "round") lancee = true;
      if (m.t === "lobby") {
        salon = m;
        if (m.playing) lancee = true;
        if (m.host !== moi) return;
        hub.partager(m.code);
        if (lancee) return;
        const la = m.players.filter((p) => p.on).length;
        if (la < hub.joueurs.length && Date.now() - debut < 20000) return void setTimeout(() => !lancee && this.recu(salon, parler), 1000);
        lancee = true;
        parler({ t: "map", id: hub.options.map });
        parler({ t: "bots", n: Math.max(Number(hub.options.robots), la < 2 ? 1 : 0), level: hub.options.niveau });
        parler({ t: "start" });
      }
      if (m.t === "end") hub.fini(m.ids.map((id) => ({ nom: salon?.players.find((p) => p.id === id)?.name, score: m.scores[id] })));
    },
  });
  addEventListener("load", () => {
    $("net").click();
    $("on-name").value = hub.moi.nom;
    hub.entrer(() => $("on-create").click(), (code) => { $("on-code-in").value = code; $("on-form").requestSubmit(); });
  });
}
