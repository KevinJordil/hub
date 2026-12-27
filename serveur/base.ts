// Ce qu'on garde sur le disque : les joueurs (un pseudo et un ver, sans mot de passe), les salons, les résultats, et l'accès admin.
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

/** De quoi habiller son ver. Le premier de chaque liste est celui d'origine. */
export const LOOK = {
  couleur: ["#ef8a9a", "#e4572e", "#f2902f", "#f4c430", "#8bc34a", "#2f9e5b", "#2a9d8f", "#3d8bfd", "#7d5ba6", "#d94f9b", "#a0673f", "#e8edf0"],
  motif: ["uni", "rayures", "pois", "ventre", "etoiles"],
  chapeau: ["rien", "casquette", "couronne", "bonnet", "casque", "fleur", "cornes", "melon", "fete", "chef", "pirate", "haut", "sorcier", "aureole"],
  lunettes: ["rien", "rondes", "soleil", "coeurs", "etoiles", "relief", "monocle", "plongee", "bandeau"],
  accessoire: ["rien", "moustache", "barbe", "noeud", "echarpe", "langue", "clown", "medaille"],
};
export type Look = Record<keyof typeof LOOK, string>;
export type Joueur = { id: string; nom: string; look: Look };
export type Resultat = { id: string; rang: number; score: number | null };
export const lireLook = (v: any): Look => Object.fromEntries(Object.entries(LOOK).map(([k, choix]) => [k, choix.includes(v?.[k]) ? v[k] : choix[0]])) as Look;

/** La longueur du mot de passe admin, la même sur le site et avec mot-de-passe.sh. */
export const mdpTrop = (mdp: string) => { const n = [...mdp].length; return n < 8 || n > 20 ? `Le mot de passe doit faire entre 8 et 20 caractères, et il en fait ${n}.` : null; };
const chiffrer = promisify(scrypt) as (mdp: string, sel: Buffer, n: number, o: object) => Promise<Buffer>;
const COUT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const empreinte = (jeton: string) => createHash("sha256").update(jeton).digest("hex");
const JOUR = 24 * 3600_000, GARDE_JOUEUR = 365 * JOUR, GARDE_SALON = 90 * JOUR, GARDE_ADMIN = 30 * JOUR;
/** Facile à lire et à dicter : ni O ni 0, ni I ni L ni 1. */
const LETTRES = "ABCDEFGHJKMNPQRSTUVWXYZ";
type Ligne = Record<string, any>;
const joueur = (l: Ligne | undefined): Joueur | null => (l ? { id: l.id, nom: l.nom, look: lireLook(JSON.parse(l.look)) } : null);

export class Base {
  private db: DatabaseSync;
  constructor(fichier: string) {
    this.db = new DatabaseSync(fichier);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS joueurs(id TEXT PRIMARY KEY, nom TEXT NOT NULL, look TEXT NOT NULL, vu INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS appareils(jeton TEXT PRIMARY KEY, joueur TEXT NOT NULL REFERENCES joueurs(id) ON DELETE CASCADE);
      CREATE TABLE IF NOT EXISTS admin(seul INTEGER PRIMARY KEY CHECK(seul=1), mdp BLOB NOT NULL, sel BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS admin_sessions(jeton TEXT PRIMARY KEY, fin INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS codes(empreinte TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS salons(code TEXT PRIMARY KEY, vu INTEGER NOT NULL, createur TEXT);
      CREATE TABLE IF NOT EXISTS manches(id TEXT PRIMARY KEY, salon TEXT NOT NULL REFERENCES salons(code) ON DELETE CASCADE, jeu TEXT NOT NULL, fin INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS points(partie TEXT NOT NULL REFERENCES manches(id) ON DELETE CASCADE, joueur TEXT NOT NULL REFERENCES joueurs(id) ON DELETE CASCADE, rang INTEGER NOT NULL, score REAL, points INTEGER NOT NULL, PRIMARY KEY(partie, joueur));
      CREATE INDEX IF NOT EXISTS manches_salon ON manches(salon);`);
    // Un hub installé avant que le créateur du salon compte.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('salons') WHERE name='createur'").get()) this.db.exec("ALTER TABLE salons ADD COLUMN createur TEXT");
    this.nettoyer();
  }
  /** Ce qui n'a plus servi depuis longtemps s'efface. */
  nettoyer(t = Date.now()) {
    this.db.prepare("DELETE FROM joueurs WHERE vu<?").run(t - GARDE_JOUEUR); this.db.prepare("DELETE FROM salons WHERE vu<?").run(t - GARDE_SALON);
    // Ouvert, puis personne n'y est jamais entré.
    this.db.prepare("DELETE FROM salons WHERE vu<? AND createur IS NULL AND code NOT IN (SELECT salon FROM manches)").run(t - 2 * JOUR); this.db.prepare("DELETE FROM admin_sessions WHERE fin<?").run(t);
  }

  // --- Les joueurs. L'appareil garde un jeton : c'est lui qui rend sa place à quelqu'un, jamais le pseudo.
  creer(nom: string, look: Look): Joueur {
    const id = randomBytes(6).toString("hex"); this.db.prepare("INSERT INTO joueurs VALUES(?,?,?,?)").run(id, nom, JSON.stringify(look), Date.now()); return { id, nom, look };
  }
  changer(id: string, nom: string, look: Look) { this.db.prepare("UPDATE joueurs SET nom=?, look=?, vu=? WHERE id=?").run(nom, JSON.stringify(look), Date.now(), id); }
  relier(id: string) { const jeton = randomBytes(24).toString("base64url"); this.db.prepare("INSERT INTO appareils VALUES(?,?)").run(empreinte(jeton), id); return jeton; }
  delier(jeton: string) { this.db.prepare("DELETE FROM appareils WHERE jeton=?").run(empreinte(jeton)); }
  parAppareil(jeton: string | null): Joueur | null { return jeton ? joueur(this.db.prepare("SELECT j.* FROM appareils a JOIN joueurs j ON j.id=a.joueur WHERE a.jeton=?").get(empreinte(jeton)) as Ligne) : null; }

  // --- L'admin : un seul mot de passe, pour s'occuper des jeux.
  get adminPret() { return !!this.db.prepare("SELECT 1 FROM admin").get(); }
  async changerMdp(mdp: string) {
    const sel = randomBytes(16), hache = await chiffrer(mdp, sel, 32, COUT);
    this.db.prepare("INSERT INTO admin VALUES(1,?,?) ON CONFLICT(seul) DO UPDATE SET mdp=excluded.mdp, sel=excluded.sel").run(hache, sel); this.db.exec("DELETE FROM admin_sessions");
  }
  async verifierMdp(mdp: string) { const l = this.db.prepare("SELECT * FROM admin").get() as Ligne | undefined; return !!l && timingSafeEqual(await chiffrer(mdp, Buffer.from(l.sel), 32, COUT), Buffer.from(l.mdp)); }
  codeUse(code: string) { return !!this.db.prepare("SELECT 1 FROM codes WHERE empreinte=?").get(empreinte(code)); }
  userCode(code: string) { this.db.prepare("INSERT OR IGNORE INTO codes VALUES(?)").run(empreinte(code)); }
  ouvrirAdmin() { const jeton = randomBytes(24).toString("base64url"); this.db.prepare("INSERT INTO admin_sessions VALUES(?,?)").run(empreinte(jeton), Date.now() + GARDE_ADMIN); return jeton; }
  fermerAdmin(jeton: string) { this.db.prepare("DELETE FROM admin_sessions WHERE jeton=?").run(empreinte(jeton)); }
  estAdmin(jeton: string | null) { return !!jeton && !!this.db.prepare("SELECT 1 FROM admin_sessions WHERE jeton=? AND fin>?").get(empreinte(jeton), Date.now()); }

  // --- Les salons
  creerSalon(): string {
    for (let i = 0; i < 100; i++) {
      const code = Array.from(randomBytes(4), (b) => LETTRES[b % LETTRES.length]).join("");
      if (this.db.prepare("INSERT OR IGNORE INTO salons(code, vu) VALUES(?,?)").run(code, Date.now()).changes) return code;
    }
    throw new Error("Plus aucun code de salon libre.");
  }
  /** Vrai si le salon existe ; il est alors gardé trois mois de plus. */
  salon(code: string) { return this.db.prepare("UPDATE salons SET vu=? WHERE code=?").run(Date.now(), code).changes > 0; }

  /** Le créateur du salon : le premier à y entrer. Il le reste, même s'il revient un autre jour. */
  signer(code: string, qui: string) { this.db.prepare("UPDATE salons SET createur=? WHERE code=? AND createur IS NULL").run(qui, code); }
  /** Le salon s'est choisi un autre maître. */
  nommer(code: string, qui: string) { this.db.prepare("UPDATE salons SET createur=? WHERE code=?").run(qui, code); }
  createur(code: string) { return (this.db.prepare("SELECT createur FROM salons WHERE code=?").get(code)?.createur ?? null) as string | null; }

  /** Un point par joueur battu : gagner à six vaut plus que gagner à deux. */
  noter(partie: string, salon: string, jeu: string, liste: Resultat[]) {
    this.db.exec("BEGIN");
    try {
      this.db.prepare("INSERT INTO manches VALUES(?,?,?,?)").run(partie, salon, jeu, Date.now());
      const q = this.db.prepare("INSERT INTO points SELECT ?,id,?,?,? FROM joueurs WHERE id=?");
      for (const r of liste) q.run(partie, r.rang, r.score, liste.filter((x) => x.rang > r.rang).length, r.id);
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  /** Le classement d'un salon. Gagner seul ne compte pas comme une victoire. */
  classement(salon: string, jeu: string | null = null) {
    return (this.db.prepare(`SELECT j.nom, j.look, SUM(r.points) AS points, COUNT(*) AS parties, SUM(r.rang=1 AND r.points>0) AS victoires
      FROM points r JOIN joueurs j ON j.id=r.joueur JOIN manches p ON p.id=r.partie WHERE p.salon=?1 AND (?2 IS NULL OR p.jeu=?2)
      GROUP BY j.id ORDER BY points DESC, victoires DESC, parties LIMIT 10`).all(salon, jeu) as Ligne[]).map(({ look, ...l }) => ({ ...l, couleur: JSON.parse(look).couleur }));
  }
  fermer() { this.db.close(); }
}
