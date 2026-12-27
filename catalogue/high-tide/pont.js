// Pont entre le salon du hub et High Tide. On arrive tous dans son salon : chacun choisit son héros, l'hôte lance.
if (window.hub) {
  hub.retours(`#out, [data-sys="leave"]`); hub.cacher(".room-code, [data-tab]");
  let noms = [];
  hub.ecouter({
    recu(m) {
      if (m.t === "room") { noms = m.room.seats.map((s) => s.name); if (m.room.you === 0) { hub.partager(m.room.code); hub.fermer(false); } }
      if (m.t === "start") { noms = m.start.players.map((p) => (p.bot ? "" : p.name)); hub.fermer(); }
      const fin = m.t === "s" && m.ev?.find((e) => e.type === "over");
      if (fin) hub.fini(noms.map((nom, i) => ({ nom, rang: i === fin.winner ? 1 : 2 })));
    },
  });
  // Le jeu se souvient du nom ici, et du dernier héros choisi.
  localStorage.setItem("hightide.name", hub.moi.nom);
  const attendre = (quoi) => new Promise((ok) => { const v = setInterval(() => { const e = document.querySelector(quoi); if (e) { clearInterval(v); ok(e); } }, 50); });
  // Page rechargée en pleine partie : le jeu reprend sa place tout seul.
  if (!sessionStorage.getItem("hightide.seat")) hub.entrer(
    async () => { (await attendre('[data-tab="online"]')).click(); (await attendre("#create")).click(); },
    async (code) => {
      (await attendre('[data-tab="online"]')).click();
      const champ = await attendre("#code");
      champ.value = code; champ.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector("#join").click();
    },
  );
}
