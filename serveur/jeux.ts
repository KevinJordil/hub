// Les jeux : un dossier par jeu dans jeux/, avec sa fiche (jeu.json), et s'il y en a, son pont (pont.js) et sa vignette.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

export type Option = { id: string; nom: string; choix: { valeur: string; nom: string }[]; defaut: string };
export type Jeu = {
  slug: string; url: string; enLigne: boolean; nom: string; description: string; couleur: string; duree: string;
  min: number; max: number; options: Option[]; pont: boolean; vignette: string | null;
  /** On peut entrer quand la partie a commencé. */
  enCours: boolean;
  /** « chacun » : chacun joue sur son écran. « commun » : le jeu est sur le grand écran, les téléphones sont les manettes. */
  ecran: "chacun" | "commun";
  /** Se joue bien sur un téléphone. */
  telephone: boolean;
};

export const SLUG = /^[a-z0-9][a-z0-9-]{0,30}$/;
const VIGNETTE = /^vignette\.(webp|png|jpg|svg)$/;
const texte = (v: unknown, n: number, sinon = "") => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "") || sinon;
const entier = (v: unknown, sinon: number) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 64 ? (v as number) : sinon);

/** La fiche est écrite par quelqu'un d'autre : on ne garde que ce qui a du sens. */
export function lireFiche(slug: string, f: any, fichiers: string[] = []): Omit<Jeu, "enLigne"> {
  const options: Option[] = (Array.isArray(f?.options) ? f.options : []).slice(0, 8).flatMap((o: any) => {
    const choix = (Array.isArray(o?.choix) ? o.choix : []).slice(0, 40).map((c: any) => (typeof c === "object" && c ? { valeur: texte(String(c.valeur ?? ""), 40), nom: texte(c.nom, 40, String(c.valeur ?? "")) } : { valeur: texte(String(c), 40), nom: texte(String(c), 40) })).filter((c: any) => c.valeur);
    const id = texte(o?.id, 30);
    if (!id || !choix.length) return [];
    return [{ id, nom: texte(o.nom, 40, id), choix, defaut: choix.find((c: any) => c.valeur === String(o.defaut))?.valeur ?? choix[0].valeur }];
  });
  const min = entier(f?.joueurs?.min, 1), port = Number.isInteger(f?.port) ? f.port : 8080;
  return {
    slug, url: `http://jeu-${slug}:${port}`, min, max: Math.max(min, entier(f?.joueurs?.max, 16)), options,
    nom: texte(f?.nom, 40, slug), description: texte(f?.description, 240), duree: texte(f?.duree, 20),
    couleur: /^#[0-9a-f]{6}$/i.test(f?.couleur) ? f.couleur : "#5b6cff",
    enCours: f?.enCours !== false, ecran: f?.ecran === "commun" ? "commun" : "chacun", telephone: f?.ecran === "commun" || f?.telephone === true,
    pont: fichiers.includes("pont.js"), vignette: fichiers.find((x) => VIGNETTE.test(x)) ?? null,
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
