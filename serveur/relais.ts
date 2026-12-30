// Le relais : /g/<jeu>/… va au conteneur du jeu, en HTTP et en WebSocket.
// Chaque jeu tourne dans un cadre isolé (CSP sandbox) : il ne voit ni la session ni la page du hub.
import http from "node:http";
import type net from "node:net";
import type { Duplex } from "node:stream";
import type { Jeux, Jeu } from "./jeux.ts";
import { masque } from "./visiteur.ts";

const BAC = "allow-scripts allow-forms allow-popups allow-pointer-lock allow-downloads";
/** Tout le reste est jeté : le jeu ne pose rien sur le domaine du hub, et ne choisit pas sa propre protection. */
const GARDES = ["content-type", "content-length", "content-encoding", "content-range", "content-disposition", "content-language", "accept-ranges", "cache-control", "expires", "etag", "last-modified", "vary", "location", "retry-after"];
/** Ce qu'un jeu reçoit d'une demande. Le reste concerne le joueur ou le hub, pas lui. */
const UTILES = /^(accept(-.+)?|cache-control|connection|content-.+|expect|host|if-.+|origin|pragma|range|sec-.+|transfer-encoding|upgrade|user-agent|x-(?!real-|forwarded-for|client-).+)$/;
const LIEN = /^\/g\/([a-z0-9][a-z0-9-]{0,30})(\/[^?#]*)?(\?.*)?$/;
const HOTE = /^[\w.-]+(:\d+)?$|^\[[0-9a-f:]+\](:\d+)?$/i;
const TEXTE_MAX = 8 * 1024 * 1024;
/** « url(/… » et « @import "/… » dans une feuille de style. */
const CSS = /(url\(\s*["']?|@import\s+["'])\/(?!\/)/gi;

/** Découpe une adresse /g/<jeu>/… */
export function viser(url: string): { slug: string; chemin: string } | null {
  const m = LIEN.exec(url);
  return m && { slug: m[1], chemin: (m[2] ?? "") + (m[3] ?? "") };
}

export function enTetesCadre(slug: string, hote: string): Record<string, string> {
  const ici = HOTE.test(hote) ? ["http", "https", "ws", "wss"].map((p) => `${p}://${hote}/g/${slug}/`).join(" ") : "'none'";
  const hub = HOTE.test(hote) ? ["http", "https"].flatMap((p) => [`${p}://${hote}/cadre.js`, `${p}://${hote}/jeux/${slug}/pont.js`]).join(" ") : "";
  return {
    // Un jeu ne charge et n'envoie rien ailleurs que chez lui : tout ce qu'il lui faut est dans son dépôt.
    "content-security-policy": `sandbox ${BAC}; default-src ${ici} ${hub} blob: data: 'unsafe-inline' 'unsafe-eval'; connect-src ${ici} blob: data:; form-action ${ici}; base-uri ${ici}; frame-ancestors 'self'; object-src 'none'`,
    // Le cadre est « de nulle part » : sans ça, il ne pourrait pas lire ses propres fichiers.
    "access-control-allow-origin": "*",
    "x-content-type-options": "nosniff",
  };
}

const versJeu = (req: http.IncomingMessage) => {
  const h = { ...req.headers };
  for (const k of Object.keys(h)) if (!UTILES.test(k)) delete h[k];
  h["x-forwarded-for"] = masque(req);
  // Un cadre isolé s'annonce « null ». Beaucoup de jeux refusent les pages venues d'ailleurs : on leur dit qu'il vient bien d'ici.
  if (h.origin) h.origin = `${req.headers["x-forwarded-proto"] === "https" ? "https" : "http"}://${req.headers.host}`;
  return h;
};
/** Une page d'un autre site ne doit pas parler aux jeux : seuls un cadre isolé ou le hub le peuvent. */
const dIci = (req: http.IncomingMessage) => {
  const o = req.headers.origin;
  if (!o || o === "null") return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
};

export class Relais {
  jeux: Jeux;
  constructor(jeux: Jeux) { this.jeux = jeux; }

  private cible(slug: string): Jeu | null { return this.jeux.liste.get(slug) ?? null; }

  /** Vrai si la demande était pour un jeu. */
  http(req: http.IncomingMessage, res: http.ServerResponse): boolean {
    const url = req.url ?? "/";
    const v = viser(url);
    if (!v) return false;
    const jeu = this.cible(v.slug), cadre = enTetesCadre(v.slug, req.headers.host ?? "");
    const dire = (code: number, mot: string) => { res.writeHead(code, { ...cadre, "content-type": "text/plain; charset=utf-8" }); res.end(mot); };
    if (!jeu) return dire(404, "Jeu inconnu."), true;
    if (!dIci(req)) return dire(403, "Refusé."), true;
    if (!v.chemin.startsWith("/")) { res.writeHead(302, { ...cadre, location: `/g/${v.slug}/` }); res.end(); return true; }
    // Un jeu ne s'ouvre que dans le salon.
    if (req.headers["sec-fetch-dest"] === "document") { res.writeHead(302, { location: "/" }); res.end(); return true; }

    const page = /text\/html/.test(req.headers.accept ?? "");
    const headers = versJeu(req), style = req.headers["sec-fetch-dest"] === "style" || /\.css$/.test(v.chemin.split("?")[0]);
    if (page || style) { headers["accept-encoding"] = "identity"; delete headers["if-none-match"]; delete headers["if-modified-since"]; }
    const cible = new URL(jeu.url);
    const amont = http.request({ host: cible.hostname, port: cible.port || 80, path: v.chemin, method: req.method, headers, timeout: 30_000 }, (r) => {
      const code = r.statusCode ?? 502; if (code < 200 || code > 599) { r.destroy(); return dire(502, "Le jeu ne répond pas."); }
      const h: http.OutgoingHttpHeaders = {}; for (const k of GARDES) if (r.headers[k] !== undefined) h[k] = r.headers[k];
      // Le code d'un jeu change à chaque mise à jour. « private » : personne n'en garde une vieille copie en route.
      const garde = String(h["cache-control"] ?? ""); if (/no-cache|max-age=0\b/.test(garde) ? !/private|no-store/.test(garde) : !garde && /\.(m?js|css|json|wasm)$/.test(v.chemin.split("?")[0])) h["cache-control"] = "private, no-cache";
      Object.assign(h, cadre);
      if (typeof h.location === "string") h.location = this.renvoi(h.location, v.slug, jeu);
      if (page && /text\/html/.test(String(h["content-type"] ?? "")) && req.method === "GET" && !h["content-encoding"]) return this.refaire(r, res, h, (t) => this.injecter(jeu, t));
      if (style && /text\/css/.test(String(h["content-type"] ?? "")) && req.method === "GET" && !h["content-encoding"]) return this.refaire(r, res, h, (t) => t.replace(CSS, `$1/g/${jeu.slug}/`));
      res.writeHead(r.statusCode ?? 502, h);
      r.pipe(res);
      r.on("error", () => res.destroy());
    });
    amont.on("timeout", () => amont.destroy(new Error("trop long")));
    amont.on("error", () => (res.headersSent ? res.destroy() : dire(502, "Le jeu ne répond pas.")));
    res.on("close", () => amont.destroy());
    req.pipe(amont);
    return true;
  }

  private renvoi(vers: string, slug: string, jeu: Jeu) {
    if (vers.startsWith(jeu.url + "/")) vers = vers.slice(jeu.url.length);
    return vers.startsWith("/") && !vers.startsWith("//") && !vers.startsWith(`/g/${slug}/`) ? `/g/${slug}${vers}` : vers;
  }

  /** Lit tout le texte, le change, le renvoie. latin1 garde chaque octet tel quel, quel que soit l'encodage. */
  private refaire(r: http.IncomingMessage, res: http.ServerResponse, h: http.OutgoingHttpHeaders, change: (t: string) => string) {
    const bouts: Buffer[] = []; let taille = 0;
    r.on("data", (b: Buffer) => { if ((taille += b.length) > TEXTE_MAX) { r.destroy(); res.destroy(); } else bouts.push(b); });
    r.on("error", () => res.destroy());
    r.on("end", () => {
      const corps = Buffer.from(change(Buffer.concat(bouts).toString("latin1")), "latin1");
      delete h.etag; delete h["last-modified"];
      res.writeHead(r.statusCode ?? 200, { ...h, "content-length": corps.length, "cache-control": "no-store" });
      res.end(corps);
    });
  }

  /**
   * La page d'un jeu, prête pour son cadre : cadre.js en tête (localStorage, Workers, window.hub), et « /assets/… » qui
   * devient « /g/<jeu>/assets/… ». Un cadre isolé n'envoie pas d'adresse d'origine : impossible de le deviner plus tard.
   */
  private injecter(jeu: Jeu, html: string) {
    const base = `/g/${jeu.slug}/`;
    html = html.replace(/(<(?:script|link|img|source|audio|video|image|use|object|embed|a|form|input|base)\b[^<>]*?\s(?:src|href|poster|action|xlink:href)\s*=\s*["']?)\/(?![/])/gi, `$1${base}`)
      .split(/(?<=<\/style>)/i).map((t) => { const i = t.search(/<style\b/i); return i < 0 ? t : t.slice(0, i) + t.slice(i).replace(CSS, `$1${base}`); }).join("");
    // Même chose pour les « import … from "/x.js" » des modules, sauf si le jeu a déjà sa propre carte.
    const carte = /<script[^<>]*type\s*=\s*["']?importmap/i.test(html) ? "" : `<script type="importmap">{"imports":{"/":"${base}","${base}":"${base}"}}</script>`;
    const balise = `<script src="/cadre.js"></script>${jeu.pont ? `<script src="/jeux/${jeu.slug}/pont.js"></script>` : ""}${carte}`;
    const m = /<head(\s[^<>]*)?>/i.exec(html) ?? /<html(\s[^<>]*)?>/i.exec(html) ?? /<!doctype[^<>]*>/i.exec(html), ou = m ? m.index + m[0].length : 0;
    return html.slice(0, ou) + balise + html.slice(ou);
  }

  /** Vrai si la connexion était pour un jeu. */
  ws(req: http.IncomingMessage, prise: Duplex, tete: Buffer): boolean {
    const v = viser(req.url ?? "/");
    if (!v) return false;
    const jeu = this.cible(v.slug);
    prise.on("error", () => prise.destroy());
    const non = (code: string) => { prise.end(`HTTP/1.1 ${code}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); return true; };
    if (!jeu || !dIci(req) || req.headers.upgrade?.toLowerCase() !== "websocket") return non("403 Forbidden");
    const cible = new URL(jeu.url);
    // Seul un vrai « 101 » ouvre le tuyau entre le jeu et le navigateur, et on n'en garde que ce qui sert au WebSocket.
    const amont = http.request({ host: cible.hostname, port: cible.port || 80, path: v.chemin || "/", headers: versJeu(req), timeout: 30_000 });
    amont.on("upgrade", (r, jeuPrise, debut) => {
      const plus = ["sec-websocket-accept", "sec-websocket-protocol", "sec-websocket-extensions"].filter((k) => r.headers[k]).map((k) => `${k}: ${r.headers[k]}\r\n`).join("");
      jeuPrise.setTimeout(0); jeuPrise.setNoDelay(true); (prise as net.Socket).setNoDelay?.(true);
      prise.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n${plus}\r\n`);
      if (debut.length) prise.write(debut); if (tete.length) jeuPrise.write(tete);
      jeuPrise.pipe(prise); prise.pipe(jeuPrise);
      jeuPrise.on("error", () => prise.destroy()); jeuPrise.on("close", () => prise.destroy()); prise.on("close", () => jeuPrise.destroy());
    });
    amont.on("response", (r) => { r.destroy(); non("502 Bad Gateway"); });
    amont.on("timeout", () => amont.destroy()); amont.on("error", () => prise.destroy()); prise.on("close", () => amont.destroy());
    amont.end(); return true;
  }
}
