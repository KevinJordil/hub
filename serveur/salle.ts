// La salle d'un salon : qui est là, où il se tient, le jeu choisi, qui est prêt, la partie en cours, et les grands écrans qui montrent tout ça.
import { randomBytes } from "node:crypto";
import type { Base, Joueur, Resultat } from "./base.ts";
import type { Jeux, Jeu } from "./jeux.ts";

export type Sortie = { envoyer: (m: unknown) => void; couper: () => void };
export type Ligne = Sortie & { joueur: Joueur };
type Present = { joueur: Joueur; lignes: Set<Ligne>; x: number; y: number; parti: number };
type Place = { nom: string; session: Record<string, string> };
/** Le jeu choisi pour tout le salon. Il n'y en a qu'un à la fois : tous les présents y jouent. */
type Table = {
  slug: string; options: Record<string, string>;
  /** Ceux qui ont dit « Prêt ». Quand tout le monde l'a dit, ça part. */
  prets: Set<string>;
  /** Pendant une partie : ceux que l'hôte n'a pas attendus. Ils n'entrent que s'ils cliquent. */
  laisses: Set<string>;
  /** Pendant une partie : ceux qui y jouent, et celui qui l'ouvre pour les autres. */
  places: Map<string, Place>; hote: string;
  /** null : on attend. Sinon la partie, et ce que l'hôte a partagé pour que les autres y entrent. */
  partie: { id: string; code: string | null; manches: number; fermee: boolean | null; ecran: Record<string, string> } | null;
  bilan: { cle: string; liste: (Resultat & { nom: string; couleur: string })[] } | null;
};

/** Onglet fermé, Alt+F4, réseau qui tousse : la place attend. En partie, bien plus longtemps. */
export const ATTENTE = { hote: 5_000, salle: 12_000, partie: 15 * 60_000 };
const FOULE = 60, ECRANS = 6, SESSION_MAX = 60_000;
const id = (n = 6) => randomBytes(n).toString("hex");
const sessionValable = (s: unknown) => !!s && typeof s === "object" && JSON.stringify(s).length <= SESSION_MAX;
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
  presents = new Map<string, Present>(); table: Table | null = null;
  ecrans = new Set<Sortie>(); private dernierChef: string | null = null; base: Base; jeux: Jeux; code: string; version: string; vide = Date.now(); private prevu: NodeJS.Timeout | null = null;
  private minuteur = setInterval(() => this.battre(), 1000).unref();
  constructor(base: Base, jeux: Jeux, code: string, version = "") { this.base = base; this.jeux = jeux; this.code = code; this.version = version; }
  fermer() { clearInterval(this.minuteur); if (this.prevu) clearTimeout(this.prevu); }

  // --- Arriver, partir
  /** Deux « Kevin » dans le même salon : le deuxième devient « Kevin 2 ». Les jeux reconnaissent les joueurs à leur nom. */
  private nomLibre(nom: string, qui: string) {
    const pris = new Set([...this.presents.values()].filter((p) => p.joueur.id !== qui).map((p) => p.joueur.nom.toLowerCase()));
    for (const [q, x] of this.table?.places ?? []) if (q !== qui) pris.add(x.nom.toLowerCase());
    let essai = nom; for (let i = 2; pris.has(essai.toLowerCase()); i++) essai = `${[...nom].slice(0, 11 - String(i).length).join("").trim()} ${i}`;
    return essai;
  }
  rhabiller(j: Joueur) { const p = this.presents.get(j.id); if (p) { Object.assign(p.joueur, j, { nom: this.nomLibre(j.nom, j.id) }); this.changer(); } }
  allumer(e: Sortie) { if (this.ecrans.size >= ECRANS) return false; this.ecrans.add(e); e.envoyer(this.vueEcran()); this.changer(); return true; }
  eteindre(e: Sortie) { if (this.ecrans.delete(e)) this.changer(); }
  entrer(l: Ligne): boolean {
    let p = this.presents.get(l.joueur.id);
    l.joueur.nom = this.nomLibre(l.joueur.nom, l.joueur.id);
    if (!p) {
      if (this.presents.size >= FOULE) return false;
      this.presents.set(l.joueur.id, (p = { joueur: l.joueur, lignes: new Set(), x: 20 + Math.random() * 60, y: 30 + Math.random() * 60, parti: 0 }));
      this.base.signer(this.code, l.joueur.id);
    }
    // Un joueur, un onglet : le dernier ouvert prend la main. C'est aussi ce qui libère la place après un Alt+F4.
    for (const vieille of p.lignes) { vieille.envoyer({ t: "ailleurs" }); vieille.couper(); }
    p.lignes.clear();
    p.joueur = l.joueur; p.lignes.add(l); p.parti = 0;
    l.envoyer(this.vue(l.joueur.id));
    this.changer(); return true;
  }
  perdre(l: Ligne) {
    const p = this.presents.get(l.joueur.id); if (!p) return;
    if (!p.lignes.delete(l)) return;
    if (!p.lignes.size) { p.parti = Date.now(); this.changer(); }
  }
  /** Il quitte le salon pour de bon. */
  chasser(qui: string) { this.quitterPartie(qui); this.table?.laisses.delete(qui); const p = this.presents.get(qui); this.presents.delete(qui); for (const l of p?.lignes ?? []) l.envoyer({ t: "dehors" }); this.changer(); }
  battre(t = Date.now()) {
    for (const [qui, p] of this.presents) {
      if (p.lignes.size) continue;
      const delai = this.table?.places.has(qui) ? ATTENTE.partie : ATTENTE.salle;
      if (t - p.parti > delai) { this.quitterPartie(qui); this.table?.laisses.delete(qui); this.presents.delete(qui); this.changer(); }
    }
    if (this.chef !== this.dernierChef) this.changer();
    if (this.presents.size || this.ecrans.size) this.vide = t;
    // Plus personne : la prochaine fois, on repart sans jeu choisi.
    else if (this.table) { this.table = null; this.changer(); }
  }
  private la(qui: string) { return !!this.presents.get(qui)?.lignes.size; }
  /** L'hôte du salon, celui qui choisit le jeu : le créateur du salon. S'il s'en va, le plus ancien le remplace jusqu'à son retour. Une page qui se recharge ne change rien. */
  get chef() { const c = this.base.createur(this.code); return c && this.tient(c) ? c : ([...this.presents.keys()].find((q) => this.tient(q)) ?? null); }
  private tient(qui: string) { const p = this.presents.get(qui); return !!p && (p.lignes.size > 0 || Date.now() - p.parti < ATTENTE.hote); }
  jouentA(slug: string) { const t = this.table; return t?.slug === slug && t.partie ? t.places.size : 0; }

  // --- Le jeu
  private asseoir(t: Table, j: Joueur) { t.places.set(j.id, { nom: this.nomLibre(j.nom, j.id), session: {} }); }
  private quitterPartie(qui: string) {
    const t = this.table; if (!t?.places.delete(qui)) return;
    if (!t.places.size) this.reposer(t);
    this.changer();
  }
  /** L'hôte est parti en pleine partie : elle continue, avec un autre. */
  private relever(t: Table) {
    if (t.places.has(t.hote) && this.tient(t.hote)) return;
    const reste = [...t.places.keys()].filter((q) => this.tient(q)), chef = this.chef, neuf = chef && reste.includes(chef) ? chef : reste[0]; if (!neuf) return;
    t.hote = neuf;
    // Il n'avait pas encore ouvert la partie dans le jeu : personne ne pourrait y entrer. On la rouvre avec ceux qui restent.
    if (!t.partie!.code && this.jeux.liste.get(t.slug)?.pont && !this.surEcran()) { const laisses = new Set(t.laisses); t.places.clear(); this.commencer(t, neuf, reste); t.laisses = laisses; }
  }
  /** Retour au salon du jeu : il reste choisi, et chacun redit « Prêt » pour rejouer. */
  private reposer(t: Table) { t.partie = null; t.places.clear(); t.prets.clear(); t.laisses.clear(); }

  /** La partie qui occupe le grand écran. */
  private surEcran() { const t = this.table; return t?.partie && this.jeux.liste.get(t.slug)?.ecran === "commun" ? t : undefined; }
  blocage(t: Table, n = this.presents.size): string | null {
    const j = this.jeux.liste.get(t.slug);
    if (!j) return "Ce jeu a été retiré.";
    if (!j.enLigne) return "Ce jeu redémarre, un instant.";
    if (j.ecran === "commun" && !this.ecrans.size) return "Ce jeu se joue sur un grand écran : ouvre le salon sur une télé ou un beamer.";
    if (n < j.min) return `Il manque ${j.min - n} joueur${j.min - n > 1 ? "s" : ""}.`;
    return n > j.max ? `${j.nom} se joue à ${j.max} au maximum, et vous êtes ${n}.` : null;
  }
  /** Tout le monde a dit « Prêt » : ça part tout seul. Quelqu'un vient de se déconnecter ? On lui laisse le temps de revenir. */
  private lancer() {
    const t = this.table, chef = this.chef; if (!t || !chef) return;
    if (t.partie) this.relever(t);
    // Arrivé en pleine partie : on y va tout de suite, si le jeu le permet.
    if (t.partie) { for (const [q, p] of this.presents) if (p.lignes.size && !t.places.has(q) && !t.laisses.has(q) && !this.fermeeA(t)) this.asseoir(t, p.joueur); return; }
    for (const [q, p] of this.presents) if (!p.lignes.size || !t.prets.has(q)) return;
    if (!this.blocage(t)) this.commencer(t, chef, [...this.presents.keys()]);
  }
  private commencer(t: Table, chef: string, qui: string[]) {
    t.partie = { id: id(9), code: null, manches: 0, fermee: null, ecran: {} }; t.bilan = null; t.hote = chef;
    for (const [q, p] of this.presents) if (qui.includes(q)) this.asseoir(t, p.joueur); else t.laisses.add(q);
  }

  action(l: Ligne, m: any): string | null {
    const j = l.joueur, p = this.presents.get(j.id); if (!p) return null;
    const t = this.table, place = t?.places.get(j.id), hote = !!t?.partie && t.hote === j.id, chef = this.chef === j.id;
    switch (m.t) {
      case "bouge": p.x = borne(m.x, 0, 100); p.y = borne(m.y, 0, 100); this.tous({ t: "bouge", qui: j.id, x: p.x, y: p.y }, l); return null;
      case "geste": this.tous({ t: "geste", qui: j.id, quoi: String(m.quoi ?? "").slice(0, 12) }); return null;
      case "choisir": {
        const jeu = this.jeux.liste.get(String(m.slug)); if (!jeu) return "Jeu inconnu.";
        if (!chef) return "C'est l'hôte qui choisit le jeu.";
        if (t?.slug === jeu.slug && !t.partie) return null;
        this.table = { slug: jeu.slug, options: Object.fromEntries(jeu.options.map((o) => [o.id, o.defaut])), prets: new Set(), laisses: new Set(), places: new Map(), hote: j.id, partie: null, bilan: null }; break;
      }
      // On ne revient pas dessus : un « Prêt » reste.
      case "pret": if (!t) return null; if (t.partie) t.laisses.delete(j.id); else t.prets.add(j.id); break;
      // Quelqu'un est parti en laissant la page ouverte : l'hôte n'attend pas ceux qui n'ont rien dit.
      case "commencer": {
        if (!chef) return "Seul l'hôte peut commencer sans tout le monde."; if (!t || t.partie) return null;
        const qui = [...this.presents.keys()].filter((q) => q === j.id || (t.prets.has(q) && this.la(q))), non = this.blocage(t, qui.length); if (non) return non;
        this.commencer(t, j.id, qui); break;
      }
      case "partir": this.chasser(j.id); return null;
      case "option": {
        if (!t || !chef || t.partie) return "Seul l'hôte change les réglages, avant la partie.";
        const o = this.jeux.liste.get(t.slug)?.options.find((x) => x.id === m.id);
        if (!o?.choix.some((c) => c.valeur === m.valeur)) return "Réglage inconnu.";
        t.options = { ...t.options, [o.id]: m.valeur }; break;
      }
      // --- Depuis la partie
      case "entrer": if (t?.partie && place) l.envoyer({ t: "fiche", partie: this.vue(j.id).partie, session: place.session }); return null;
      // Pas de sortie chacun de son côté : le créateur emmène tout le monde. « arreter » : au salon du jeu, pour rejouer ; « salle » : au salon général, pour en changer.
      case "arreter": if (!chef) return "Seul l'hôte peut quitter le jeu."; if (!t?.partie) return null; this.reposer(t); break;
      case "salle": if (!chef) return "Seul l'hôte peut changer de jeu."; this.table = null; break;
      case "code": {
        const code = String(m.code ?? "").slice(0, 200);
        // Le premier qui partage le fait pour tout le monde ; ensuite, seul l'hôte (ou l'écran, si c'est lui qui montre le jeu) peut changer.
        if (!t?.partie || !place || m.partie !== t.partie.id || !code || (t.partie.code && !hote)) return null;
        t.partie.code = code; break;
      }
      case "fermee": if (!t?.partie || !place || m.partie !== t.partie.id) return null; t.partie.fermee = m.v === true; break;
      case "session": {
        if (!t?.partie || !place || m.partie !== t.partie.id || !sessionValable(m.session)) return null;
        // Gardé ici, pas dans le navigateur : on retrouve sa place dans le jeu même depuis un autre appareil.
        place.session = m.session; return null;
      }
      // Chaque navigateur annonce la fin ; le premier compte, les suivants redisent la même manche.
      case "fini": if (t?.partie && place && m.partie === t.partie.id) this.noter(t, m); return null;
      default: return "Demande inconnue.";
    }
    this.changer(); return null;
  }
  /** Ce que dit un grand écran. Il ne joue pas : il montre, et pour un jeu « commun » il annonce le code et le résultat. */
  actionEcran(e: Sortie, m: any) {
    const t = this.surEcran(); if (!t?.partie) return;
    if (m.t === "entrer") return e.envoyer({ t: "fiche", partie: this.vueEcran().partie, session: t.partie.ecran });
    if (m.t === "arreter") { this.reposer(t); return this.changer(); }
    if (m.partie !== t.partie.id) return;
    if (m.t === "code" && m.code) t.partie.code = String(m.code).slice(0, 200);
    else if (m.t === "fermee") t.partie.fermee = m.v === true;
    else if (m.t === "session" && sessionValable(m.session)) { t.partie.ecran = m.session; return; }
    else if (m.t === "fini") return this.noter(t, m);
    else return;
    this.changer();
  }
  fermeeA(t: Table): string | null {
    const jeu = this.jeux.liste.get(t.slug);
    if (!jeu) return "Ce jeu a été retiré.";
    if (t.places.size >= jeu.max) return "La partie est complète.";
    // Ce que dit le jeu pendant la partie passe avant sa fiche.
    if (t.partie && (t.partie.fermee ?? !jeu.enCours)) return "On n'entre pas dans ce jeu en cours de partie.";
    return null;
  }
  private noter(t: Table, m: any) {
    const p = t.partie!; if (m.manche !== p.manches + 1) return;
    const qui = [...t.places].map(([q, x]) => ({ id: q, nom: x.nom, couleur: this.couleurDe(q) })), liste = lireResultats(m.resultats, qui);
    if (!liste.length) return;
    const cle = `${p.id}-${++p.manches}`;
    this.base.noter(cle, this.code, t.slug, liste);
    t.bilan = { cle, liste: liste.map((r) => { const x = qui.find((y) => y.id === r.id)!; return { ...r, nom: x.nom, couleur: x.couleur }; }) };
    this.changer();
  }
  /** Le jeu va redémarrer : les parties en cours sont perdues, on ramène tout le monde. */
  vider(slug: string) { const t = this.table; if (t?.slug === slug && t.partie) this.reposer(t); this.changer(); }

  // --- Raconter
  private couleurDe(qui: string) { return this.presents.get(qui)?.joueur.look.couleur ?? "#888888"; }
  private commun() {
    const x = this.table;
    return {
      t: "salle", version: this.version, salon: this.code, chef: this.chef, ecrans: this.ecrans.size, jeux: [...this.jeux.liste.values()].map(({ url: _, ...j }: Jeu) => j),
      gens: [...this.presents.values()].map((p) => ({ ...p.joueur, x: p.x, y: p.y, la: p.lignes.size > 0 })),
      table: x && { slug: x.slug, options: x.options, prets: [...x.prets].filter((q) => this.presents.has(q)), enJeu: !!x.partie, blocage: x.partie ? null : this.blocage(x), fermee: x.partie ? this.fermeeA(x) : null, places: [...x.places.keys()].map((q) => ({ id: q, la: this.la(q) })), bilan: x.bilan },
    };
  }
  private partie(t: Table, role: "joueur" | "manette" | "ecran", hote: boolean) {
    return { id: t.partie!.id, slug: t.slug, role, hote, code: t.partie!.code, options: t.options, manche: t.partie!.manches, joueurs: [...t.places].map(([q, x]) => ({ id: q, nom: x.nom, couleur: this.couleurDe(q), hote: q === t.hote })) };
  }
  vue(qui: string, commun = this.commun()) {
    const t = this.table;
    return { ...commun, moi: this.presents.get(qui)?.joueur ?? null, partie: t?.partie && t.places.has(qui) ? this.partie(t, this.jeux.liste.get(t.slug)?.ecran === "commun" ? "manette" : "joueur", t.hote === qui) : null };
  }
  vueEcran(commun = this.commun()) { const t = this.surEcran(); return { ...commun, moi: null, partie: t ? this.partie(t, "ecran", true) : null }; }
  tous(m: unknown, sauf?: Ligne) { for (const p of this.presents.values()) for (const l of p.lignes) if (l !== sauf) l.envoyer(m); for (const e of this.ecrans) e.envoyer(m); }
  /** Plusieurs changements d'affilée ne partent qu'une fois. */
  changer = () => { this.prevu ??= setTimeout(() => {
    this.prevu = null; this.lancer(); this.dernierChef = this.chef; const commun = this.commun();
    for (const [q, p] of this.presents) if (p.lignes.size) { const v = this.vue(q, commun); for (const l of p.lignes) l.envoyer(v); }
    if (this.ecrans.size) { const v = this.vueEcran(commun); for (const e of this.ecrans) e.envoyer(v); }
  }, 30); };
}
