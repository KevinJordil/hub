// La salle d'un salon : qui est là, qui en est le maître, qui a envie de quoi, le jeu choisi, qui est prêt, la partie en cours, et les grands écrans qui montrent tout ça.
import { randomBytes } from "node:crypto";
import type { Base, Joueur, Resultat } from "./base.ts";
import type { Jeux, Jeu } from "./jeux.ts";

export type Sortie = { envoyer: (m: unknown) => void; couper: (code?: number) => void };
/** `tel` : il est venu avec un téléphone ou une tablette. */
export type Ligne = Sortie & { joueur: Joueur; tel: boolean };
type Present = { joueur: Joueur; lignes: Set<Ligne>; parti: number; tel: boolean; arrive: number };
type Place = { nom: string; session: Record<string, string> };
/** Le jeu choisi pour tout le salon. Il n'y en a qu'un à la fois : tous les présents y jouent. */
type Table = {
  slug: string; options: Record<string, string>;
  /** Ceux qui ont dit « Prêt ». Quand tout le monde l'a dit, ça part. */
  prets: Set<string>;
  /** Ceux qui regardent cette fois : on ne les attend pas. */
  passe: Set<string>;
  /** Pendant une partie : ceux que le maître du salon n'a pas attendus. Ils n'entrent que s'ils cliquent. */
  laisses: Set<string>;
  /** Pendant une partie : ceux qui y jouent, et celui qui l'ouvre pour les autres. */
  places: Map<string, Place>; hote: string;
  /** null : on attend. Sinon la partie, et ce que l'hôte a partagé pour que les autres y entrent. */
  partie: { id: string; code: string | null; manches: number; fermee: boolean | null; ecran: Record<string, string>; debut: number } | null;
  bilan: { cle: string; liste: (Resultat & { nom: string; couleur: string })[] } | null;
};

// `ancien` : il faut être là depuis ce temps pour voter, sinon un inconnu viendrait avec quatre faux amis. `manche` : pas deux résultats de suite.
/** Onglet fermé, Alt+F4, réseau qui tousse : la place attend. En partie, bien plus longtemps. */
export const ATTENTE = { hote: 5_000, salle: 12_000, partie: 15 * 60_000, vote: 45_000, revote: 60_000, manche: 3_000, ancien: 120_000 };
const FOULE = 60, ECRANS = 6, SESSION_MAX = 60_000;
const id = (n = 6) => randomBytes(n).toString("hex");
const sessionValable = (s: unknown) => !!s && typeof s === "object" && !Array.isArray(s) && Object.values(s).every((v) => typeof v === "string") && JSON.stringify(s).length <= SESSION_MAX;

/** Accepte [{ id ou nom, rang?, score? }]. Sans rang, le meilleur score gagne ; sans score, l'ordre de la liste compte. */
export function lireResultats(corps: unknown, joueurs: { id: string; nom: string }[]): Resultat[] {
  const vus = new Set<string>(), liste: Resultat[] = [];
  for (const r of (Array.isArray(corps) ? corps.slice(0, 64) : []) as any[]) {
    const nom = typeof r?.nom === "string" ? r.nom.trim().toLowerCase() : "", qui = joueurs.find((j) => j.id === r?.id || (nom && j.nom.toLowerCase() === nom))?.id;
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
  /** Ce que chacun aimerait jouer, et le jeu que le maître du salon est en train de regarder. */
  envies = new Map<string, string>(); regarde: string | null = null;
  /** « Untel devient maître du salon ? » Un vote à la fois ; celui qui vient d'en perdre un attend un peu avant le suivant. */
  vote: { qui: string; par: string; oui: Set<string>; non: Set<string>; fin: number } | null = null; private perdus = new Map<string, number>();
  /** Sortis du salon sans pouvoir y revenir, avec leur nom. */
  bloques = new Map<string, string>();
  /** Salon fermé : seuls ceux qui y étaient déjà peuvent entrer. */
  private connus: Set<string> | null = null; private note = 0;
  ecrans = new Set<Sortie>(); private dernierChef: string | null = null; base: Base; jeux: Jeux; code: string; version: string; vide = Date.now(); private prevu: NodeJS.Timeout | null = null;
  private minuteur = setInterval(() => this.battre(), 1000).unref();
  constructor(base: Base, jeux: Jeux, code: string, version = "") { this.base = base; this.jeux = jeux; this.code = code; this.version = version; }
  readonly ouvert = Date.now(); private eteinte = false;
  fermer() { this.eteinte = true; clearInterval(this.minuteur); if (this.prevu) clearTimeout(this.prevu); }

  // --- Arriver, partir
  /** Deux « Kevin » dans le même salon : le deuxième devient « Kevin 2 ». Les jeux reconnaissent les joueurs à leur nom. */
  private nomLibre(nom: string, qui: string) {
    const pris = new Set([...this.presents.values()].filter((p) => p.joueur.id !== qui).map((p) => p.joueur.nom.toLowerCase()));
    for (const [q, x] of this.table?.places ?? []) if (q !== qui) pris.add(x.nom.toLowerCase());
    let essai = nom; for (let i = 2; pris.has(essai.toLowerCase()); i++) essai = `${[...nom].slice(0, 11 - String(i).length).join("").trim()} ${i}`;
    return essai;
  }
  rhabiller(j: Joueur) { const p = this.presents.get(j.id); if (p) { Object.assign(p.joueur, j, { nom: this.nomLibre(j.nom, j.id) }); this.changer(); } }
  allumer(e: Sortie) { this.ecrans.add(e); e.envoyer(this.vueEcran(e)); this.changer(); }
  eteindre(e: Sortie) { if (this.ecrans.delete(e)) this.changer(); }
  /** Pourquoi il ne peut pas entrer (null : un grand écran). 4002 : plein, 4003 : sorti par le maître du salon, 4004 : salon fermé. */
  refus(qui: string | null) {
    if (qui && this.bloques.has(qui)) return 4003; if (this.connus && !(qui && this.connus.has(qui))) return 4004;
    return qui ? (!this.presents.has(qui) && this.presents.size >= FOULE ? 4002 : 0) : this.ecrans.size >= ECRANS ? 4002 : 0;
  }
  entrer(l: Ligne) {
    let p = this.presents.get(l.joueur.id);
    l.joueur.nom = this.nomLibre(l.joueur.nom, l.joueur.id);
    if (!p) {
      this.presents.set(l.joueur.id, (p = { joueur: l.joueur, lignes: new Set(), parti: 0, tel: false, arrive: Date.now() }));
      this.base.signer(this.code, l.joueur.id);
    }
    // Un joueur, un onglet : le dernier ouvert prend la main. C'est aussi ce qui libère la place après un Alt+F4.
    for (const vieille of p.lignes) { vieille.envoyer({ t: "ailleurs" }); vieille.couper(); }
    p.lignes.clear();
    p.joueur = l.joueur; p.lignes.add(l); p.parti = 0; p.tel = l.tel;
    l.envoyer(this.vue(l.joueur.id)); this.changer();
  }
  perdre(l: Ligne) {
    const p = this.presents.get(l.joueur.id); if (!p) return;
    if (!p.lignes.delete(l)) return;
    if (!p.lignes.size) { p.parti = Date.now(); this.changer(); }
  }
  /** Il quitte le salon pour de bon, ou on l'en sort. */
  chasser(qui: string, mot: object = {}) { this.quitterPartie(qui); this.table?.laisses.delete(qui); const p = this.presents.get(qui); this.presents.delete(qui); for (const l of p?.lignes ?? []) { l.envoyer({ t: "dehors", ...mot }); l.couper(); } this.changer(); }
  battre(t = Date.now()) {
    for (const [qui, p] of this.presents) {
      if (p.lignes.size) continue;
      const delai = this.table?.places.has(qui) ? ATTENTE.partie : ATTENTE.salle;
      if (t - p.parti > delai) { this.quitterPartie(qui); this.table?.laisses.delete(qui); this.presents.delete(qui); this.changer(); }
    }
    if (this.chef !== this.dernierChef || (this.vote && t > this.vote.fin)) this.changer();
    if (this.presents.size || this.ecrans.size) this.vide = t;
    // Plus personne : la prochaine fois, on repart sans jeu choisi.
    else if (this.table || this.regarde || this.connus) { this.table = null; this.regarde = null; this.connus = null; this.changer(); }
  }
  private la(qui: string) { return !!this.presents.get(qui)?.lignes.size; }
  /** Le maître du salon, celui qui choisit le jeu : son créateur, ou celui que le salon a choisi depuis. S'il s'en va, le plus ancien le remplace jusqu'à son retour. Une page qui se recharge ne change rien. */
  get chef() { const c = this.base.createur(this.code); return c && this.tient(c) ? c : ([...this.presents.keys()].find((q) => this.tient(q)) ?? null); }
  private tient(qui: string) { const p = this.presents.get(qui); return !!p && (p.lignes.size > 0 || Date.now() - p.parti < ATTENTE.hote); }
  jouentA(slug: string) { const t = this.table; return t?.slug === slug && t.partie ? t.places.size : 0; }

  // --- Choisir un autre maître du salon
  /** Ceux qui sont là depuis un moment, ou arrivés avant le maître du salon. */
  private votants(t = Date.now()) { const depuis = this.presents.get(this.chef ?? "")?.arrive ?? 0; return [...this.presents].filter(([q, p]) => p.lignes.size && (t - p.arrive >= ATTENTE.ancien || p.arrive <= depuis)).map(([q]) => q); }
  private tropNeuf(qui: string) { return this.votants().includes(qui) ? null : `Il faut être là depuis deux minutes pour voter. Encore ${Math.max(1, Math.ceil((ATTENTE.ancien - Date.now() + (this.presents.get(qui)?.arrive ?? 0)) / 1000))} secondes.`; }
  /** Il faut plus de la moitié de ceux qui peuvent voter. */
  private majorite() { return Math.floor(this.votants().length / 2) + 1; }
  private compterVote(t = Date.now()) {
    const v = this.vote; if (!v) return;
    if (!this.presents.has(v.qui) || this.chef === v.qui) { this.vote = null; return; }
    const la = this.votants(t), faut = this.majorite();
    if (la.filter((q) => v.oui.has(q)).length >= faut) { this.vote = null; this.base.nommer(this.code, v.qui); }
    else if (la.filter((q) => v.non.has(q)).length > la.length - faut || t > v.fin) {
      this.vote = null; this.perdus.set(v.par, t + ATTENTE.revote); this.tous({ t: "avis", texte: `Le vote n'est pas passé : ${this.presents.get(this.chef ?? "")?.joueur.nom} reste maître du salon.` });
    }
  }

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
  /** « Recommencer », « Rejouer » : une nouvelle partie tout de suite, avec ceux qui jouaient et ceux qui attendaient d'entrer. Ceux qui regardent ou sont sortis du jeu restent dehors, et peuvent entrer. */
  private relancer(t: Table): string | null {
    const laisses = new Set(t.laisses), la = [...this.presents.keys()].filter((q) => this.la(q) && !laisses.has(q)), max = this.jeux.liste.get(t.slug)?.max ?? 0, qui = la.length > max ? la.filter((q) => t.places.has(q)) : la;
    const non = this.blocage(t, qui.length); if (non) return non;
    t.places.clear(); this.commencer(t, this.chef!, qui); t.laisses = laisses; return null;
  }
  /** Plus personne ne joue : le jeu reste choisi, et chacun redit « Prêt » pour rejouer. */
  private reposer(t: Table) { t.partie = null; t.places.clear(); t.prets.clear(); t.passe.clear(); t.laisses.clear(); }

  /** Ceux qu'on attend pour jouer : tout le salon, sauf ceux qui regardent. */
  private joueurs(t: Table) { return [...this.presents.keys()].filter((q) => !t.passe.has(q)); }
  /** La partie qui occupe le grand écran. */
  private surEcran() { const t = this.table; return t?.partie && this.jeux.liste.get(t.slug)?.ecran === "commun" ? t : undefined; }
  blocage(t: Table, n = this.joueurs(t).length): string | null {
    const j = this.jeux.liste.get(t.slug);
    if (!j) return "Ce jeu a été retiré.";
    if (!j.enLigne) return "Ce jeu redémarre, un instant.";
    if (j.ecran === "commun" && !this.ecrans.size) return "Ce jeu se joue sur un grand écran : ouvre le salon sur une télé ou un beamer.";
    if (n < j.min) return `Il manque ${j.min - n} joueur${j.min - n > 1 ? "s" : ""}.`;
    return n > j.max ? `${j.nom} se joue à ${j.max} au maximum, et vous êtes ${n}. ${n - j.max > 1 ? `${n - j.max} personnes doivent` : "Quelqu'un doit"} regarder cette fois.` : null;
  }
  /** Tout le monde a dit « Prêt » : ça part tout seul. Quelqu'un vient de se déconnecter ? On lui laisse le temps de revenir. */
  private lancer() {
    const t = this.table, chef = this.chef; if (!t || !chef) return;
    if (t.partie) this.relever(t);
    // Arrivé en pleine partie : on y va tout de suite, si le jeu le permet.
    if (t.partie) { for (const [q, p] of this.presents) if (p.lignes.size && !t.places.has(q) && !t.laisses.has(q) && !this.fermeeA(t)) this.asseoir(t, p.joueur); return; }
    const qui = this.joueurs(t); if (!qui.length || !qui.every((q) => this.la(q) && t.prets.has(q))) return;
    if (!this.blocage(t)) this.commencer(t, chef, qui);
  }
  private commencer(t: Table, chef: string, qui: string[]) {
    t.partie = { id: id(9), code: null, manches: 0, fermee: null, ecran: {}, debut: Date.now() }; t.bilan = null; t.hote = qui.includes(chef) ? chef : qui[0]; this.envies.clear();
    for (const [q, p] of this.presents) if (qui.includes(q)) this.asseoir(t, p.joueur); else t.laisses.add(q);
  }

  action(l: Ligne, m: any): string | null {
    const j = l.joueur, p = this.presents.get(j.id); if (!p?.lignes.has(l)) return null;
    const t = this.table, place = t?.places.get(j.id), hote = !!t?.partie && t.hote === j.id, chef = this.chef === j.id;
    switch (m.t) {
      case "geste": this.tous({ t: "geste", qui: j.id, quoi: String(m.quoi ?? "").slice(0, 12) }); return null;
      // --- Avant de jouer : chacun dit son envie, le maître du salon parcourt les jeux.
      case "envie": { const slug = String(m.slug ?? ""); if (this.jeux.liste.has(slug) && this.envies.get(j.id) !== slug) this.envies.set(j.id, slug); else this.envies.delete(j.id); break; }
      case "regarder": if (!chef || !this.jeux.liste.has(String(m.slug))) return null; this.regarde = String(m.slug); break;
      // --- Les gens
      case "proposer": {
        const qui = String(m.qui), attente = (this.perdus.get(j.id) ?? 0) - Date.now(); if (!this.presents.has(qui) || this.chef === qui) return null; const neuf = this.tropNeuf(j.id); if (neuf) return neuf;
        if (this.vote) return "Un vote est déjà en cours."; if (attente > 0) return `Le dernier vote n'est pas passé. Tu pourras en proposer un autre dans ${Math.ceil(attente / 1000)} secondes.`;
        this.vote = { qui, par: j.id, oui: new Set([j.id]), non: new Set(), fin: Date.now() + ATTENTE.vote }; break;
      }
      case "voter": if (!this.vote || this.vote.oui.has(j.id) || this.vote.non.has(j.id)) return null; { const neuf = this.tropNeuf(j.id); if (neuf) return neuf; } (m.oui === true ? this.vote.oui : this.vote.non).add(j.id); break;
      case "nommer": if (!chef) return "Seul le maître du salon peut donner sa place."; if (!this.presents.has(String(m.qui))) return null; this.base.nommer(this.code, String(m.qui)); break;
      case "sortir": {
        const qui = String(m.qui), lui = this.presents.get(qui); if (!chef) return "Seul le maître du salon peut sortir quelqu'un."; if (!lui || qui === j.id) return null;
        if (m.bloquer === true) this.bloques.set(qui, lui.joueur.nom); this.chasser(qui, { par: j.nom, bloque: m.bloquer === true }); return null;
      }
      case "debloquer": if (!chef) return null; this.bloques.delete(String(m.qui)); break;
      case "fermer": if (!chef) return "Seul le maître du salon peut fermer le salon."; this.connus = m.v === true ? new Set([...this.presents.keys(), this.base.createur(this.code) ?? ""]) : null; break;
      case "eteindre": if (!chef) return "Seul le maître du salon peut éteindre les télés."; for (const e of this.ecrans) e.couper(4005); return null;
      case "choisir": {
        const jeu = this.jeux.liste.get(String(m.slug)); if (!jeu) return "Jeu inconnu.";
        if (!chef) return "C'est le maître du salon qui choisit le jeu.";
        if (t?.slug === jeu.slug && !t.partie) return null;
        this.table = { slug: jeu.slug, options: Object.fromEntries(jeu.options.map((o) => [o.id, o.defaut])), prets: new Set(), passe: new Set(), laisses: new Set(), places: new Map(), hote: j.id, partie: null, bilan: null }; this.regarde = jeu.slug; break;
      }
      // On ne revient pas dessus : un « Prêt » reste.
      case "pret": if (!t) return null; if (t.partie) t.laisses.delete(j.id); else { t.passe.delete(j.id); t.prets.add(j.id); } break;
      case "passer": if (!t || t.partie) return null; t.prets.delete(j.id); t.passe.add(j.id); break;
      // Quelqu'un est parti en laissant la page ouverte : le maître du salon n'attend pas ceux qui n'ont rien dit.
      case "commencer": {
        if (!chef) return "Seul le maître du salon peut commencer sans tout le monde."; if (!t || t.partie) return null;
        const qui = [...this.presents.keys()].filter((q) => !t.passe.has(q) && (q === j.id || (t.prets.has(q) && this.la(q)))); if (!qui.length) return "Personne n'est prêt."; const non = this.blocage(t, qui.length); if (non) return non;
        this.commencer(t, j.id, qui); break;
      }
      case "partir": this.chasser(j.id); return null;
      case "option": {
        if (!t || !chef || t.partie) return "Seul le maître du salon change les réglages, avant la partie.";
        const o = this.jeux.liste.get(t.slug)?.options.find((x) => x.id === m.id);
        if (!o?.choix.some((c) => c.valeur === m.valeur)) return "Réglage inconnu.";
        t.options = { ...t.options, [o.id]: m.valeur }; break;
      }
      // --- Depuis la partie
      case "entrer": if (t?.partie && place) l.envoyer({ t: "fiche", partie: this.vue(j.id).partie, session: place.session }); return null;
      // Quitter le jeu : le maître du salon ramène tout le monde (« salle »), un autre sort seul (« sortie ») et la partie continue.
      case "salle": if (!chef) return "Seul le maître du salon peut arrêter le jeu."; this.table = null; break;
      case "sortie": if (!t?.partie || !place) return null; t.laisses.add(j.id); this.quitterPartie(j.id); break;
      case "rejouer": { if (!chef) return "Seul le maître du salon peut recommencer."; if (!t?.partie) return null; const non = this.relancer(t); if (non) return non; break; }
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
    const t = this.surEcran(), tient = this.principal(e); if (!t?.partie) return;
    if (m.t === "entrer") return e.envoyer({ t: "fiche", partie: this.vueEcran(e).partie, session: tient ? t.partie.ecran : {} });
    // N'importe qui peut ouvrir un écran avec le code du salon : seul le premier branché fait tourner le jeu, les autres regardent.
    if (!tient) return;
    if (m.t === "salle") { this.table = null; return this.changer(); }
    if (m.t === "rejouer") { const non = this.relancer(t); return non ? e.envoyer({ t: "erreur", texte: non }) : this.changer(); }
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
    if (this.sansRetour(t)) return "On n'entre pas dans ce jeu en cours de partie.";
    return null;
  }
  /** On n'entre plus dans la partie, même avec une place libre. Ce que dit le jeu pendant la partie passe avant sa fiche. */
  private sansRetour(t: Table) { return !!t.partie && (t.partie.fermee ?? !this.jeux.liste.get(t.slug)?.enCours); }
  private noter(t: Table, m: any) {
    const p = t.partie!; if (!Number.isInteger(m.manche) || m.manche <= p.manches || m.manche > p.manches + 5 || Date.now() - this.note < ATTENTE.manche) return;
    const qui = [...t.places].map(([q, x]) => ({ id: q, nom: x.nom, couleur: this.couleurDe(q) })), liste = lireResultats(m.resultats, qui);
    if (!liste.length) return;
    const cle = `${p.id}-${(p.manches = m.manche)}`; this.note = Date.now();
    this.base.noter(cle, this.code, t.slug, liste);
    t.bilan = { cle, liste: liste.map((r) => { const x = qui.find((y) => y.id === r.id)!; return { ...r, nom: x.nom, couleur: x.couleur }; }) };
    this.changer();
  }
  /** Le jeu va redémarrer : les parties en cours sont perdues, on ramène tout le monde. */
  vider(slug: string) { const t = this.table; if (t?.slug === slug && t.partie) this.reposer(t); this.changer(); }

  // --- Raconter
  /** Pour l'admin : ce qui se passe ici, et avec qui. */
  resume() {
    const t = this.table, chef = this.chef, nom = (slug?: string | null) => (slug ? (this.jeux.liste.get(slug)?.nom ?? slug) : null);
    return {
      code: this.code, ouvert: this.ouvert, ferme: !!this.connus, ecrans: this.ecrans.size, jeu: nom(t?.slug), depuis: t?.partie?.debut ?? null, regarde: t ? null : nom(this.regarde),
      gens: [...this.presents.values()].map((p) => ({ nom: p.joueur.nom, look: p.joueur.look, la: p.lignes.size > 0, tel: p.tel, arrive: p.arrive, chef: p.joueur.id === chef, joue: !!t?.partie && t.places.has(p.joueur.id), pret: !!t && !t.partie && t.prets.has(p.joueur.id), regarde: !!t && !t.partie && t.passe.has(p.joueur.id) })),
    };
  }
  private couleurDe(qui: string) { return this.presents.get(qui)?.joueur.look.couleur ?? "#888888"; }
  private commun() {
    const x = this.table;
    return {
      t: "salle", version: this.version, salon: this.code, chef: this.chef, ecrans: this.ecrans.size, jeux: [...this.jeux.liste.values()].map(({ url: _, manque: _m, regles: _r, commandes: _c, ...j }: Jeu) => j),
      gens: [...this.presents.values()].map((p) => ({ ...p.joueur, la: p.lignes.size > 0, tel: p.tel, envie: this.envies.get(p.joueur.id) ?? null })),
      regarde: this.regarde && this.jeux.liste.has(this.regarde) ? this.regarde : null,
      vote: this.vote && { qui: this.vote.qui, par: this.vote.par, oui: [...this.vote.oui], non: [...this.vote.non], faut: this.majorite(), votants: this.votants() }, ferme: !!this.connus,
      table: x && { slug: x.slug, options: x.options, prets: [...x.prets].filter((q) => this.presents.has(q)), passe: [...x.passe].filter((q) => this.presents.has(q)), enJeu: !!x.partie, blocage: x.partie ? null : this.blocage(x), fermee: x.partie ? this.fermeeA(x) : null, sansRetour: this.sansRetour(x), places: [...x.places.keys()].map((q) => ({ id: q, la: this.la(q) })), bilan: x.bilan },
    };
  }
  private partie(t: Table, role: "joueur" | "manette" | "ecran", hote: boolean) {
    return { id: t.partie!.id, slug: t.slug, role, hote, code: t.partie!.code, options: t.options, manche: t.partie!.manches, joueurs: [...t.places].map(([q, x]) => ({ id: q, nom: x.nom, couleur: this.couleurDe(q), hote: q === t.hote })) };
  }
  vue(qui: string, commun = this.commun()) {
    const t = this.table;
    return { ...commun, moi: this.presents.get(qui)?.joueur ?? null, bloques: qui === commun.chef ? [...this.bloques].map(([id, nom]) => ({ id, nom })) : [], partie: t?.partie && t.places.has(qui) ? this.partie(t, this.jeux.liste.get(t.slug)?.ecran === "commun" ? "manette" : "joueur", t.hote === qui) : null };
  }
  private principal(e: Sortie) { return this.ecrans.values().next().value === e; }
  vueEcran(e: Sortie, commun = this.commun()) { const t = this.surEcran(); return { ...commun, moi: null, partie: t ? this.partie(t, "ecran", this.principal(e)) : null }; }
  tous(m: unknown, sauf?: Ligne) { for (const p of this.presents.values()) for (const l of p.lignes) if (l !== sauf) l.envoyer(m); for (const e of this.ecrans) e.envoyer(m); }
  /** Plusieurs changements d'affilée ne partent qu'une fois. */
  changer = () => { if (!this.eteinte) this.prevu ??= setTimeout(() => {
    this.prevu = null; for (const q of this.envies.keys()) if (!this.presents.has(q)) this.envies.delete(q);
    this.compterVote(); this.lancer(); this.dernierChef = this.chef; const commun = this.commun();
    for (const [q, p] of this.presents) if (p.lignes.size) { const v = this.vue(q, commun); for (const l of p.lignes) l.envoyer(v); }
    for (const e of this.ecrans) e.envoyer(this.vueEcran(e, commun));
  }, 30); };
}
