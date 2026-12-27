// La salle commune : qui est là, où il se tient, les tables ouvertes et les parties en cours.
import { randomBytes } from "node:crypto";
import type { Base, Joueur, Resultat } from "./base.ts";
import type { Jeux, Jeu } from "./jeux.ts";

export type Ligne = { joueur: Joueur; envoyer: (m: unknown) => void; couper: () => void };
type Present = { joueur: Joueur; lignes: Set<Ligne>; x: number; y: number; parti: number };
type Place = { nom: string; dedans: boolean; session: Record<string, string> };
type Table = {
  id: string; slug: string; hote: string; places: Map<string, Place>; options: Record<string, string>; ouverte: number;
  /** null : on attend. Sinon la partie, et ce que l'hôte a partagé pour que les autres y entrent. */
  partie: { id: string; code: string | null; manches: number; fermee: boolean | null; debut: number } | null;
  bilan: { cle: string; liste: (Resultat & { nom: string; couleur: string })[] } | null;
};

/** Onglet fermé, Alt+F4, réseau qui tousse : la place attend. En partie, bien plus longtemps. */
export const ATTENTE = { salle: 12_000, table: 45_000, partie: 15 * 60_000 };
const FOULE = 100, SESSION_MAX = 60_000;
const id = (n = 6) => randomBytes(n).toString("hex");
const borne = (v: unknown, a: number, b: number) => Math.min(b, Math.max(a, Number(v) || 0));

/** Accepte [{ id ou nom, rang?, score? }]. Sans rang, le meilleur score gagne ; sans score, l'ordre de la liste compte. */
export function lireResultats(corps: unknown, joueurs: { id: string; nom: string }[]): Resultat[] {
  const vus = new Set<string>(), liste: Resultat[] = [];
  for (const r of (Array.isArray(corps) ? corps.slice(0, 64) : []) as any[]) {
    const nom = String(r?.nom ?? "").trim().toLowerCase(), qui = joueurs.find((j) => j.id === r?.id || (nom && j.nom.toLowerCase() === nom))?.id;
    if (!qui || vus.has(qui)) continue;
    vus.add(qui); liste.push({ id: qui, rang: Number.isInteger(r.rang) && r.rang > 0 && r.rang < 100 ? r.rang : 0, score: Number.isFinite(r.score) ? r.score : null });
  }
  if (!liste.every((r) => r.rang > 0)) {
    const auScore = liste.every((r) => r.score !== null);
    liste.forEach((r, i) => { r.rang = auScore ? 1 + liste.filter((x) => x.score! > r.score!).length : i + 1; });
  }
  return liste.sort((a, b) => a.rang - b.rang);
}

export class Salle {
  presents = new Map<string, Present>(); tables = new Map<string, Table>(); chat: { qui: string; nom: string; couleur: string; texte: string; t: number }[] = [];
  base: Base; jeux: Jeux; private prevu: NodeJS.Timeout | null = null;
  private minuteur = setInterval(() => this.battre(), 1000).unref();
  constructor(base: Base, jeux: Jeux) { this.base = base; this.jeux = jeux; }
  fermer() { clearInterval(this.minuteur); if (this.prevu) clearTimeout(this.prevu); }

  // --- Arriver, partir
  entrer(l: Ligne): boolean {
    let p = this.presents.get(l.joueur.id);
    if (!p) {
      if (this.presents.size >= FOULE) return false;
      this.presents.set(l.joueur.id, (p = { joueur: l.joueur, lignes: new Set(), x: 20 + Math.random() * 60, y: 30 + Math.random() * 60, parti: 0 }));
    }
    // Un joueur, un onglet : le dernier ouvert prend la main. C'est aussi ce qui libère la place après un Alt+F4.
    for (const vieille of p.lignes) { vieille.envoyer({ t: "ailleurs" }); vieille.couper(); }
    p.lignes.clear();
    p.joueur = l.joueur; p.lignes.add(l); p.parti = 0;
    l.envoyer({ t: "chat", tout: this.chat }); l.envoyer(this.vue(l.joueur.id));
    this.changer(); return true;
  }
  perdre(l: Ligne) {
    const p = this.presents.get(l.joueur.id); if (!p) return;
    if (!p.lignes.delete(l)) return;
    if (!p.lignes.size) { p.parti = Date.now(); this.changer(); }
  }
  /** Compte supprimé ou déconnexion demandée. */
  chasser(qui: string) { this.quitterTable(qui); const p = this.presents.get(qui); this.presents.delete(qui); for (const l of p?.lignes ?? []) l.envoyer({ t: "dehors" }); this.changer(); }
  battre(t = Date.now()) {
    for (const [qui, p] of this.presents) {
      if (p.lignes.size) continue;
      const table = this.tableDe(qui), delai = !table ? ATTENTE.salle : table.partie && table.places.get(qui)!.dedans ? ATTENTE.partie : ATTENTE.table;
      if (t - p.parti > delai) { this.quitterTable(qui); this.presents.delete(qui); this.changer(); }
    }
    // Une partie que tout le monde a quittée ne tourne pas pour rien.
    for (const x of this.tables.values()) if (![...x.places.keys()].some((q) => this.la(q)) && ![...x.places.keys()].some((q) => this.presents.has(q))) this.fermerTable(x);
  }
  private la(qui: string) { return !!this.presents.get(qui)?.lignes.size; }
  tableDe(qui: string) { return [...this.tables.values()].find((t) => t.places.has(qui)); }
  jouentA(slug: string) { return [...this.tables.values()].filter((t) => t.slug === slug && t.partie).reduce((n, t) => n + [...t.places.values()].filter((p) => p.dedans).length, 0); }

  // --- Tables
  private asseoir(t: Table, j: Joueur) {
    // Jamais deux fois le même nom dans une partie, même raccourci : c'est à lui que les jeux reconnaissent les joueurs.
    t.places.set(j.id, { nom: j.nom, dedans: !!t.partie, session: {} });
  }
  quitterTable(qui: string) {
    const t = this.tableDe(qui); if (!t) return;
    t.places.delete(qui);
    if (!t.places.size) return this.fermerTable(t);
    if (t.hote === qui) {
      t.hote = [...t.places.keys()].find((q) => this.la(q)) ?? [...t.places.keys()][0];
      // L'hôte est parti avant d'avoir ouvert la partie : personne ne pourrait y entrer.
      if (t.partie && !t.partie.code && this.jeux.liste.get(t.slug)?.pont) this.reposer(t);
    }
    this.siVide(t); this.changer();
  }
  private fermerTable(t: Table) { this.tables.delete(t.id); this.changer(); }
  private reposer(t: Table) { t.partie = null; for (const p of t.places.values()) { p.dedans = false; p.session = {}; } }
  /** Tout le monde est revenu dans la salle : la table attend une nouvelle partie. */
  private siVide(t: Table) { if (t.partie && ![...t.places.values()].some((p) => p.dedans)) this.reposer(t); }

  blocage(t: Table): string | null {
    const j = this.jeux.liste.get(t.slug), n = [...t.places.keys()].filter((q) => this.la(q)).length;
    if (!j) return "Ce jeu a été retiré.";
    if (!j.enLigne) return "Ce jeu redémarre, un instant.";
    if (n < j.min) return `Il manque ${j.min - n} joueur${j.min - n > 1 ? "s" : ""}.`;
    return null;
  }

  action(l: Ligne, m: any): string | null {
    const j = l.joueur, p = this.presents.get(j.id); if (!p) return null;
    const t = this.tableDe(j.id), hote = t?.hote === j.id, place = t?.places.get(j.id);
    switch (m.t) {
      case "bouge": p.x = borne(m.x, 0, 100); p.y = borne(m.y, 0, 100); this.tous({ t: "bouge", qui: j.id, x: p.x, y: p.y }, l); return null;
      case "geste": this.tous({ t: "geste", qui: j.id, quoi: String(m.quoi ?? "").slice(0, 12) }); return null;
      case "chat": {
        const texte = String(m.texte ?? "").replace(/\s+/g, " ").trim().slice(0, 240); if (!texte) return null;
        const mot = { qui: j.id, nom: j.nom, couleur: j.couleur, texte, t: Date.now() };
        this.chat = [...this.chat, mot].slice(-80); this.tous({ t: "chat", mot }); return null;
      }
      case "ouvrir": {
        const jeu = this.jeux.liste.get(String(m.slug)); if (!jeu) return "Jeu inconnu.";
        if (t?.partie && place!.dedans) return "Quitte d'abord ta partie.";
        this.quitterTable(j.id);
        const neuve: Table = { id: id(), slug: jeu.slug, hote: j.id, places: new Map(), options: Object.fromEntries(jeu.options.map((o) => [o.id, o.defaut])), ouverte: Date.now(), partie: null, bilan: null };
        this.asseoir(neuve, j); this.tables.set(neuve.id, neuve); break;
      }
      case "rejoindre": {
        const autre = this.tables.get(String(m.table)); if (!autre) return "Cette table n'existe plus.";
        if (autre === t) { if (t.partie) place!.dedans = true; break; }
        const non = this.fermeeA(autre); if (non) return non;
        this.quitterTable(j.id); this.asseoir(autre, j); break;
      }
      case "quitter": this.quitterTable(j.id); return null;
      case "option": {
        if (!t || !hote || t.partie) return "Seul l'hôte change les réglages, avant de lancer.";
        const o = this.jeux.liste.get(t.slug)?.options.find((x) => x.id === m.id);
        if (!o?.choix.some((c) => c.valeur === m.valeur)) return "Réglage inconnu.";
        t.options = { ...t.options, [o.id]: m.valeur }; break;
      }
      case "lancer": {
        if (!t || !hote || t.partie) return "Seul l'hôte lance la partie.";
        const non = this.blocage(t); if (non) return non;
        // Celui qui n'est plus là ne bloque pas les autres.
        for (const q of [...t.places.keys()]) if (!this.la(q)) t.places.delete(q);
        t.partie = { id: id(9), code: null, manches: 0, fermee: null, debut: Date.now() }; t.bilan = null;
        for (const x of t.places.values()) { x.dedans = true; x.session = {}; }
        break;
      }
      // --- Depuis la partie
      case "entrer": if (t?.partie && place!.dedans) l.envoyer({ t: "fiche", partie: this.vue(j.id).partie, session: place!.session }); return null;
      case "salle": if (!t?.partie || !place) return null; place.dedans = false; this.siVide(t); break;
      case "arreter": if (!t?.partie || !hote) return "Seul l'hôte arrête la partie."; this.reposer(t); break;
      case "code": {
        const code = String(m.code ?? "").slice(0, 200);
        if (!t?.partie || m.partie !== t.partie.id || !code || (t.partie.code && !hote)) return null;
        t.partie.code = code; break;
      }
      case "fermee": if (!t?.partie || m.partie !== t.partie.id) return null; t.partie.fermee = m.v === true; break;
      case "session": {
        if (!t?.partie || m.partie !== t.partie.id || !m.session || typeof m.session !== "object" || JSON.stringify(m.session).length > SESSION_MAX) return null;
        // Gardé ici, pas dans le navigateur : on retrouve sa place dans le jeu même depuis un autre appareil.
        place!.session = m.session; return null;
      }
      // Chaque navigateur annonce la fin ; le premier compte, les suivants redisent la même manche.
      case "fini": if (t?.partie && m.partie === t.partie.id) this.noter(t, m); return null;
      default: return "Demande inconnue.";
    }
    this.changer(); return null;
  }
  fermeeA(t: Table): string | null {
    const jeu = this.jeux.liste.get(t.slug);
    if (!jeu) return "Ce jeu a été retiré.";
    if (t.places.size >= jeu.max) return "Cette table est complète.";
    // Ce que dit le jeu pendant la partie passe avant sa fiche.
    if (t.partie && (t.partie.fermee ?? !jeu.enCours)) return "On n'entre pas dans ce jeu en cours de partie.";
    return null;
  }
  private noter(t: Table, m: any) {
    const p = t.partie!; if (m.manche !== p.manches + 1) return;
    const qui = [...t.places].map(([q, x]) => ({ id: q, nom: x.nom, couleur: this.presents.get(q)?.joueur.couleur ?? "#888888" })), liste = lireResultats(m.resultats, qui);
    if (!liste.length) return;
    const cle = `${p.id}-${++p.manches}`;
    this.base.noter(cle, t.slug, liste);
    t.bilan = { cle, liste: liste.map((r) => { const x = qui.find((y) => y.id === r.id)!; return { ...r, nom: x.nom, couleur: x.couleur }; }) };
    this.changer();
  }
  /** Le jeu va redémarrer : les parties en cours sont perdues, on ramène tout le monde. */
  vider(slug: string) { for (const t of this.tables.values()) if (t.slug === slug && t.partie) this.reposer(t); this.changer(); }

  // --- Raconter
  vue(qui: string) {
    const t = this.tableDe(qui), place = t?.places.get(qui), jeux = [...this.jeux.liste.values()];
    return {
      t: "salle", moi: this.presents.get(qui)?.joueur ?? null,
      jeux: jeux.map(({ url: _, ...j }: Jeu) => j),
      gens: [...this.presents.values()].map((p) => ({ id: p.joueur.id, nom: p.joueur.nom, couleur: p.joueur.couleur, chapeau: p.joueur.chapeau, x: p.x, y: p.y, la: p.lignes.size > 0 })),
      tables: [...this.tables.values()].map((x) => ({ id: x.id, slug: x.slug, hote: x.hote, options: x.options, enJeu: !!x.partie, blocage: x.partie ? null : this.blocage(x), fermee: this.fermeeA(x), places: [...x.places].map(([q, y]) => ({ id: q, dedans: y.dedans, la: this.la(q) })), bilan: x.bilan })),
      partie: t?.partie && place!.dedans ? { id: t.partie.id, slug: t.slug, hote: t.hote === qui, code: t.partie.code, options: t.options, manche: t.partie.manches, joueurs: [...t.places].map(([q, x]) => ({ id: q, nom: x.nom, couleur: this.presents.get(q)?.joueur.couleur ?? "#888888", hote: q === t.hote })) } : null,
    };
  }
  tous(m: unknown, sauf?: Ligne) { for (const p of this.presents.values()) for (const l of p.lignes) if (l !== sauf) l.envoyer(m); }
  /** Plusieurs changements d'affilée ne partent qu'une fois. */
  changer = () => { this.prevu ??= setTimeout(() => { this.prevu = null; for (const [q, p] of this.presents) { if (!p.lignes.size) continue; const v = this.vue(q); for (const l of p.lignes) l.envoyer(v); } }, 30); };
}
