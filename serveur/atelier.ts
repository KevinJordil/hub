// Le hub parle à l'atelier (atelier/index.ts), le seul à toucher Docker. Il lui demande un jeu, jamais une commande.
import { readFileSync } from "node:fs";

export type EtatJeu = {
  slug: string; git: string; branche: string; sous: string; etat: "attente" | "travail" | "marche" | "erreur"; etape: string; erreur: string | null;
  version: { commit: string; sujet: string; date: string } | null; dispo: string | null; bascules: number; journal: string[];
  /** Ce que l'atelier a remarqué, pour la sécurité (atelier/controle.ts). */
  conseils: string[];
};

/** Le hub lui-même : sa version, et s'il y en a une plus récente sur main. */
export type EtatHub = Pick<EtatJeu, "etape" | "erreur" | "version" | "dispo" | "journal"> & { etat: "marche" | "travail" | "erreur" };

export class Atelier {
  etats: EtatJeu[] = []; hub: EtatHub | null = null; joignable = false; surChangement: () => void = () => {}; surBascule: (slug: string) => void = () => {};
  private url: string | null; private cle: string; private minuteur: NodeJS.Timeout | null = null;
  constructor(url: string | null, fichierCle: string) { this.url = url; this.cle = fichierCle; }
  demarrer() { if (this.url) { void this.lire(); this.minuteur = setInterval(() => void this.lire(), 1500); this.minuteur.unref(); } }
  arreter() { if (this.minuteur) clearInterval(this.minuteur); }

  private async appeler(chemin: string, corps?: unknown) {
    if (!this.url) throw new Error("L'atelier n'est pas installé.");
    const r = await fetch(this.url + chemin, { method: corps ? "POST" : "GET", headers: { authorization: `Bearer ${readFileSync(this.cle, "utf8").trim()}`, "content-type": "application/json" }, body: corps ? JSON.stringify(corps) : undefined, signal: AbortSignal.timeout(8000) });
    const j: any = await r.json(); if (!r.ok) throw new Error(j.erreur ?? "L'atelier a refusé."); return j;
  }
  async lire() {
    try {
      const etat = await this.appeler("/etat"), neufs: EtatJeu[] = etat.jeux, avant = this.etats; this.hub = etat.hub ?? null;
      this.joignable = true; this.etats = neufs;
      for (const j of neufs) { const v = avant.find((x) => x.slug === j.slug); if (v && j.bascules !== v.bascules) this.surBascule(j.slug); }
      if (JSON.stringify(avant) !== JSON.stringify(neufs)) this.surChangement();
    } catch { this.joignable = false; }
  }
  async demander(action: string, quoi: object) { const r = await this.appeler(`/${action}`, quoi); void this.lire(); return r; }
}
