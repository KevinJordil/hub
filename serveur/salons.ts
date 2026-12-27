// Les salons ouverts. Un salon qui se vide reste sur le disque : le même lien le rouvre plus tard.
import type { Base } from "./base.ts";
import type { Jeux } from "./jeux.ts";
import { Salle } from "./salle.ts";

const REPOS = 5 * 60_000;
export class Salons {
  ouverts = new Map<string, Salle>(); base: Base; jeux: Jeux; version: string;
  private minuteur = setInterval(() => this.balayer(), 30_000).unref();
  constructor(base: Base, jeux: Jeux, version = "") { this.base = base; this.jeux = jeux; this.version = version; }
  trouver(code: unknown): Salle | null {
    const c = String(code ?? "").trim().toUpperCase(), deja = this.ouverts.get(c); if (deja) return deja;
    if (!/^[A-Z]{4}$/.test(c) || !this.base.salon(c)) return null;
    const s = new Salle(this.base, this.jeux, c, this.version); this.ouverts.set(c, s); return s;
  }
  creer() { return this.trouver(this.base.creerSalon())!; }
  /** Là où sa place l'attend. */
  ouEst(qui: string) { return [...this.ouverts.values()].find((s) => s.presents.has(qui)) ?? null; }
  balayer(t = Date.now()) { for (const [c, s] of this.ouverts) if (!s.presents.size && !s.ecrans.size && t - s.vide > REPOS) { s.fermer(); this.ouverts.delete(c); } }
  jouentA(slug: string) { let n = 0; for (const s of this.ouverts.values()) n += s.jouentA(slug); return n; }
  vider(slug: string) { for (const s of this.ouverts.values()) s.vider(slug); }
  changer = () => { for (const s of this.ouverts.values()) s.changer(); };
  fermer() { clearInterval(this.minuteur); for (const s of this.ouverts.values()) s.fermer(); }
}
