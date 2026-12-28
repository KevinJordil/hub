// Les jeux : un dossier par jeu dans jeux/, avec sa fiche (jeu.json), et s'il y en a, son pont (pont.js) et sa vignette.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

export type Option = { id: string; nom: string; choix: { valeur: string; nom: string }[]; defaut: string };
export type Entre = { min: number; max: number };
export const GENRES = ["course", "adresse", "combat", "stratégie", "réflexion", "ambiance", "sport", "aventure", "cartes", "quiz"], NIVEAUX = ["facile", "moyen", "exigeant"], CAMPS = ["chacun", "equipes", "ensemble"];
export type Jeu = {
  slug: string; url: string; enLigne: boolean; nom: string; description: string; couleur: string;
  /** En minutes. */
  duree: Entre | null;
  min: number; max: number; ideal: Entre | null;
  /** L'ordinateur peut compléter avec des robots. */
  robots: boolean;
  niveau: string; genres: string[]; camps: string;
  /** Comment on gagne, en une phrase ; les règles ; ce que fait chaque touche. */
  but: string; regles: string[]; commandes: { action: string; ordinateur: string; telephone: string }[];
  /** Ce qui manque dans la fiche, dit à l'admin et à celui qui fait le jeu. */
  manque: string[];
  options: Option[]; pont: boolean; vignette: string | null;
  /** On peut entrer quand la partie a commencé. */
  enCours: boolean;
  /** « chacun » : chacun joue sur son écran. « commun » : le jeu est sur le grand écran, les téléphones sont les manettes. */
  ecran: "chacun" | "commun";
  /** Se joue bien sur un téléphone. */
  telephone: boolean;
  /** Sur un téléphone, il faut le coucher. */
  paysage: boolean;
  /** Le jeu peut demander le son d'un onglet au maître du salon (hub.partagerSon). */
  son: boolean;
};

export const SLUG = /^[a-z0-9][a-z0-9-]{0,30}$/;
const VIGNETTE = /^vignette\.(webp|png|jpg|svg)$/;
const texte = (v: unknown, n: number, sinon = "") => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "") || sinon;
const entier = (v: unknown, sinon: number) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 64 ? (v as number) : sinon);

/** Des minutes : { "min": 5, "max": 10 }, ou 5, ou « 5 à 10 min » comme avant. */
function minutes(v: any): Entre | null {
  const [a, b = a] = typeof v === "number" ? [v] : typeof v === "string" ? (v.match(/\d+/g) ?? []).map(Number) : [v?.min ?? v?.max, v?.max ?? v?.min];
  return Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= a && b <= 600 ? { min: a, max: b } : null;
}
const parmi = (v: unknown, l: string[], sinon = "") => (typeof v === "string" && l.includes(v.trim().toLowerCase()) ? v.trim().toLowerCase() : sinon);

/** La fiche est écrite par quelqu'un d'autre : on ne garde que ce qui a du sens. */
export function lireFiche(slug: string, f: any, fichiers: string[] = []): Omit<Jeu, "enLigne"> {
  const options: Option[] = (Array.isArray(f?.options) ? f.options : []).slice(0, 8).flatMap((o: any) => {
    const choix = (Array.isArray(o?.choix) ? o.choix : []).slice(0, 40).map((c: any) => (typeof c === "object" && c ? { valeur: texte(String(c.valeur ?? ""), 40), nom: texte(c.nom, 40, String(c.valeur ?? "")) } : { valeur: texte(String(c), 40), nom: texte(String(c), 40) })).filter((c: any) => c.valeur);
    const id = texte(o?.id, 30);
    if (!id || !choix.length) return [];
    return [{ id, nom: texte(o.nom, 40, id), choix, defaut: choix.find((c: any) => c.valeur === String(o.defaut))?.valeur ?? choix[0].valeur }];
  });
  const regles = (Array.isArray(f?.regles) ? f.regles : []).map((r: unknown) => texte(r, 200)).filter(Boolean).slice(0, 8);
  const commandes = (Array.isArray(f?.commandes) ? f.commandes : []).map((c: any) => ({ action: texte(c?.action, 60), ordinateur: texte(c?.ordinateur, 40), telephone: texte(c?.telephone, 60) })).filter((c: any) => c.action && (c.ordinateur || c.telephone)).slice(0, 12);
  const voulus: unknown[] = Array.isArray(f?.genres) ? f.genres : [], genres = [...new Set(voulus.map((g) => parmi(g, GENRES)).filter(Boolean))].slice(0, 3);
  const duree = minutes(f?.duree), niveau = parmi(f?.niveau, NIVEAUX), but = texte(f?.but, 160), vignette = fichiers.find((x) => VIGNETTE.test(x)) ?? null;
  const manque = Object.entries({ "la description": texte(f?.description, 240), "le nombre de joueurs": f?.joueurs?.max, "la durée": duree, "le niveau": niveau, "les genres": genres.length, "le but": but, "les règles": regles.length, "les commandes": commandes.length, "l'image": vignette }).filter(([, v]) => !v).map(([k]) => k);
  for (const g of voulus) if (!parmi(g, GENRES)) manque.push(`un genre connu (« ${texte(String(g), 20)} » ne l'est pas)`);
  const min = entier(f?.joueurs?.min, 1), max = Math.max(min, entier(f?.joueurs?.max, 16)), port = Number.isInteger(f?.port) && f.port > 0 && f.port < 65536 ? f.port : 8080;
  return {
    slug, url: `http://jeu-${slug}:${port}`, min, max, options, duree, niveau, genres, but, regles, commandes, manque, vignette,
    ideal: ((i) => (i && i.min >= min && i.max <= max ? i : null))(minutes(f?.joueurs?.ideal)), robots: f?.joueurs?.robots === true, camps: parmi(f?.camps, CAMPS, "chacun"),
    nom: texte(f?.nom, 40, slug), description: texte(f?.description, 240),
    couleur: /^#[0-9a-f]{6}$/i.test(f?.couleur) ? f.couleur : "#5b6cff",
    enCours: f?.enCours !== false, ecran: f?.ecran === "commun" ? "commun" : "chacun", telephone: f?.ecran === "commun" || f?.telephone === true || f?.telephone === "paysage", paysage: f?.telephone === "paysage", son: f?.son === true,
    pont: fichiers.includes("pont.js"),
  };
}

export class Jeux {
  liste = new Map<string, Jeu>(); dossier: string; surChangement: () => void = () => {};
  /** Pour travailler sans Docker : { yolo: "http://localhost:9001" }. */
  adresses: Record<string, string>;
  private minuteur: NodeJS.Timeout | null = null;
  constructor(dossier: string, adresses: Record<string, string> = {}) { this.dossier = dossier; this.adresses = adresses; }

  async demarrer() { await this.relire(); this.minuteur = setInterval(() => void this.relire(), 5000); this.minuteur.unref(); }
  arreter() { if (this.minuteur) clearInterval(this.minuteur); }

  async relire() {
    try {
      const dossiers = (await readdir(this.dossier, { withFileTypes: true })).filter((d) => d.isDirectory() && SLUG.test(d.name)).map((d) => d.name).sort();
      const jeux = (await Promise.all(dossiers.map((slug) => this.lire(slug)))).filter((j) => j !== null);
      const avant = JSON.stringify([...this.liste.values()]);
      this.liste = new Map(jeux.map((j) => [j.slug, j]));
      if (JSON.stringify(jeux) !== avant) this.surChangement();
    } catch (e) { console.error(`Dossier ${this.dossier} illisible :`, (e as Error).message); }
  }
  private async lire(slug: string): Promise<Jeu | null> {
    let fiche: Omit<Jeu, "enLigne">;
    try {
      const dossier = join(this.dossier, slug), fichiers = await readdir(dossier);
      if (!fichiers.includes("jeu.json")) return null;
      fiche = lireFiche(slug, JSON.parse(await readFile(join(dossier, "jeu.json"), "utf8")), fichiers);
    } catch (e) { console.error(`jeux/${slug}/jeu.json :`, (e as Error).message); return this.liste.get(slug) ?? null; }
    const url = this.adresses[slug] ?? fiche.url;
    // N'importe quelle réponse suffit : il est debout.
    const enLigne = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(2500), redirect: "manual" }).then((r) => r.status < 500, () => false);
    return { ...fiche, url, enLigne };
  }
  /** Les seuls fichiers d'un dossier de jeu que le hub donne aux navigateurs. */
  async fichier(slug: string, nom: string): Promise<Buffer | null> {
    const j = this.liste.get(slug);
    return j && ((nom === "pont.js" && j.pont) || nom === j.vignette) ? readFile(join(this.dossier, slug, nom)).catch(() => null) : null;
  }
}
