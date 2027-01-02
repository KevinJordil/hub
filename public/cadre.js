// Ajouté par le hub en tête de la page de chaque jeu. Le jeu tourne dans un cadre isolé : ce fichier lui rend ce que
// l'isolation enlève (localStorage, Workers, adresses « /… ») et lui donne window.hub pour parler au salon.
(() => {
  const m = /^\/g\/[^/]+\//.exec(location.pathname);
  if (!m || parent === window) return;
  const base = m[0];
  // Le hub range tout dans le nom de la fenêtre : lisible tout de suite, et gardé si la page du jeu se recharge.
  let fiche = {};
  try { fiche = JSON.parse(window.name) || {}; } catch {}
  fiche.local ??= {}; fiche.session ??= {}; fiche.manche ??= 0;
  const dire = (quoi, plus) => parent.postMessage({ hub: quoi, ...plus }, "*");

  let prevu = 0;
  const ranger = () => { clearTimeout(prevu); prevu = 0; dire("stock", { local: fiche.local, session: fiche.session }); };
  const garder = () => { window.name = JSON.stringify(fiche); prevu ||= setTimeout(ranger, 250); };
  addEventListener("pagehide", () => prevu && ranger());

  // --- localStorage, sessionStorage, cookies
  const stockage = (sac) => {
    const outils = {
      getItem: (k) => (Object.hasOwn(sac, String(k)) ? sac[String(k)] : null),
      setItem: (k, v) => { sac[String(k)] = String(v); garder(); },
      removeItem: (k) => { delete sac[String(k)]; garder(); },
      clear: () => { for (const k of Object.keys(sac)) delete sac[k]; garder(); },
      key: (i) => Object.keys(sac)[i] ?? null,
    };
    return new Proxy(sac, {
      get: (_, k) => (k === "length" ? Object.keys(sac).length : (Object.hasOwn(outils, k) ? outils[k] : Object.hasOwn(sac, k) ? sac[k] : undefined)),
      set: (_, k, v) => { outils.setItem(k, v); return true; },
      deleteProperty: (_, k) => { outils.removeItem(k); return true; },
    });
  };
  const poser = (ou, nom, quoi) => { try { Object.defineProperty(ou, nom, { configurable: true, ...quoi }); } catch {} };
  poser(window, "localStorage", { value: stockage(fiche.local) });
  poser(window, "sessionStorage", { value: stockage(fiche.session) });
  poser(document, "cookie", { get: () => "", set: () => {} });

  // --- « /assets » et « /ws » deviennent « /g/<jeu>/assets » et « /g/<jeu>/ws »
  const corriger = (u) => {
    try {
      const x = new URL(u, document.baseURI);
      if (x.host !== location.host || x.pathname.startsWith(base)) return x.href;
      x.pathname = base + x.pathname.slice(1);
      return x.href;
    } catch { return u; }
  };
  const vrai = { fetch: window.fetch, WebSocket: window.WebSocket, Worker: window.Worker, EventSource: window.EventSource, ouvrir: XMLHttpRequest.prototype.open };
  window.fetch = (u, o) => vrai.fetch.call(window, u instanceof Request ? u : corriger(u), o);
  XMLHttpRequest.prototype.open = function (methode, u, ...reste) { return vrai.ouvrir.call(this, methode, corriger(u), ...reste); };
  window.EventSource = class extends vrai.EventSource { constructor(u, o) { super(corriger(u), o); } };
  for (const nom of ["pushState", "replaceState"]) {
    const avant = history[nom].bind(history);
    history[nom] = (etat, titre, u) => { try { avant(etat, titre, u == null ? u : corriger(u)); } catch {} };
  }
  // Les images de fond écrites dans du HTML fait par le jeu : style="background:url(/fond.webp)"
  const dedans = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
  Object.defineProperty(Element.prototype, "innerHTML", { ...dedans, set(v) { dedans.set.call(this, typeof v === "string" && v.includes("url(") ? v.replace(/(url\(\s*(?:["']|&quot;)?)\/(?!\/|g\/)/g, `$1${base}`) : v); } });
  // Images, sons et scripts créés par le jeu
  for (const [quoi, attribut] of [["Image", "src"], ["Media", "src"], ["Script", "src"], ["Source", "src"], ["Link", "href"]]) {
    const modele = window[`HTML${quoi}Element`].prototype, d = Object.getOwnPropertyDescriptor(modele, attribut);
    Object.defineProperty(modele, attribut, { ...d, set(v) { d.set.call(this, corriger(v)); } });
    modele.setAttribute = function (k, v) { Element.prototype.setAttribute.call(this, k, String(k).toLowerCase() === attribut ? corriger(v) : v); };
  }
  window.Audio = new Proxy(window.Audio, { construct: (T, [u]) => { const a = new T(); a.preload = "auto"; if (u !== undefined) a.src = u; return a; } });
  // Et ceux écrits en HTML par le jeu : la première demande échoue, la deuxième est la bonne.
  addEventListener("error", (e) => { const t = e.target, u = t?.currentSrc || t?.src; if (typeof u === "string" && u && t.tagName !== "SCRIPT" && corriger(u) !== u) t.src = u; }, true);
  // Un cadre isolé n'a pas le droit de lancer un Worker depuis une adresse : on passe par un petit fichier créé ici.
  window.Worker = class extends vrai.Worker {
    constructor(u, o) {
      const adresse = corriger(u);
      if (/^(blob|data):/.test(adresse)) return super(adresse, o), this;
      // Les Workers « module » y sont refusés aussi : on démarre en classique, puis on charge le module en gardant les messages arrivés entre-temps.
      const code = o?.type !== "module" ? `importScripts(${JSON.stringify(adresse)});` : `const q = [], garde = (e) => { e.stopImmediatePropagation(); q.push(e); };
        addEventListener("message", garde);
        import(${JSON.stringify(adresse)}).then(() => { removeEventListener("message", garde); for (const e of q) dispatchEvent(new MessageEvent("message", { data: e.data, ports: e.ports })); }, (e) => setTimeout(() => { throw e; }));`;
      super(URL.createObjectURL(new Blob([code], { type: "text/javascript" })), { ...o, type: "classic" });
    }
  };

  const oreilles = [];
  const lire = (d) => { if (typeof d !== "string") return null; try { return JSON.parse(d); } catch { return null; } };
  window.WebSocket = class extends vrai.WebSocket {
    #parler = (o) => super.send(JSON.stringify(o));
    constructor(u, p) {
      super(corriger(u), p ?? []);
      if (!oreilles.length) return;
      this.addEventListener("open", () => { for (const o of oreilles) o.ouvert?.(this.#parler); });
      this.addEventListener("message", (e) => { const v = lire(e.data); if (v) for (const o of oreilles) o.recu?.(v, this.#parler); });
    }
    send(d) {
      super.send(d);
      if (oreilles.some((o) => o.envoye)) { const v = lire(d); if (v) for (const o of oreilles) o.envoye?.(v, this.#parler); }
    }
  };

  // Les fenêtres du navigateur sont bloquées dans un cadre : « confirm » dirait toujours non, et bloquerait le jeu.
  window.alert = () => {}; window.confirm = () => true; window.prompt = () => null;

  // --- window.hub
  if (!fiche.partie) return;
  let donner, dernier = "";
  const code = new Promise((ok) => (donner = ok));
  if (fiche.code) donner(fiche.code);
  addEventListener("message", (e) => {
    if (e.source !== parent || e.data?.hub !== "code") return;
    fiche.code = e.data.code; garder(); donner(fiche.code);
  });
  // L'hôte a pu ouvrir la partie pendant que cette page chargeait : on redemande son code.
  if (!fiche.code) dire("pret");
  window.hub = Object.freeze({
    /** Identifiant de la partie, le même pour tous. */
    partie: fiche.partie,
    /** « joueur » : il joue sur son écran. Pour un jeu sur grand écran : « ecran » pour celui qui montre, « manette » pour chaque téléphone. */
    role: fiche.role ?? "joueur", moi: fiche.moi, joueurs: fiche.joueurs, options: fiche.options,
    /** Le code (ou le lien) de la partie, dès que l'hôte l'a partagé. */
    code,
    partager(c) { c = String(c); if (!c || c === fiche.code) return; fiche.code = c; garder(); donner(c); dire("code", { code: c }); },
    /** L'hôte crée, les autres rejoignent. Après un rechargement, l'hôte rejoint aussi sa propre partie. */
    entrer(creer, rejoindre) { const ouvre = fiche.role === "ecran" || (fiche.role !== "manette" && fiche.moi.hote); if (ouvre && !fiche.code) creer(); else code.then(rejoindre); },
    /** Pour un pont : écouter ce que le jeu et son serveur se disent. { ouvert(parler), recu(message, parler), envoye(message, parler) } */
    ecouter(o) { oreilles.push(o); },
    /** Fin d'une manche : [{ id ou nom, rang?, score? }]. Chaque navigateur peut l'annoncer, elle ne compte qu'une fois. */
    fini(resultats) {
      const liste = [...resultats], cle = JSON.stringify(liste);
      if (!liste.length || cle === dernier) return;
      dernier = cle; setTimeout(() => (dernier = ""), 3000);
      fiche.manche++; garder(); dire("fini", { manche: fiche.manche, resultats: liste });
    },
    /** Plus personne ne peut entrer dans cette partie (false : on peut de nouveau). */
    fermer(oui = true) { dire("fermee", { v: !!oui }); },
    /**
     * Le son d'un onglet du maître du salon. À appeler depuis un clic, avec "son": true dans jeu.json.
     * Rend { port, frequence, surface }. port.onmessage reçoit { data: [gauche, droite] } (Float32Array), puis { data: null } quand le partage s'arrête.
     */
    partagerSon() {
      return new Promise((ok, non) => {
        const { port1: port, port2 } = new MessageChannel();
        port.onmessage = ({ data }) => { port.onmessage = null; if (data?.erreur || !data) non(new Error(data?.erreur ?? "Le partage a été annulé.")); else ok({ port, ...data }); };
        parent.postMessage({ hub: "son" }, "*", [port2]);
      });
    },
    arreterSon() { dire("son"); },
    /** Comme « Quitter le jeu » en haut : le hub demande, puis on revient au salon. Le maître du salon ramène tout le monde, un autre sort seul. */
    quitter() { dire("quitter"); },
    /** Ces boutons du jeu font comme « Quitter le jeu », au lieu d'ouvrir le menu du jeu : hub.retours("#quit, .menu"). */
    retours(boutons) { addEventListener("click", (e) => { if (e.target.closest?.(boutons)) { e.preventDefault(); e.stopImmediatePropagation(); dire("quitter"); } }, true); },
    /** Ce qui ne sert à rien dans le hub, comme un lien d'invitation. */
    cacher(quoi) { const s = document.createElement("style"); s.textContent = `${quoi}{display:none!important}`; document.documentElement.append(s); },
  });
})();
