// Ce qu'on garde sur le disque : les comptes, les sessions et les résultats.
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

export type Joueur = { id: string; nom: string; couleur: string; chapeau: string; admin: boolean };
export type Resultat = { id: string; rang: number; score: number | null };
export const COULEURS = ["#e4572e", "#f2902f", "#f4c430", "#5bb450", "#2a9d8f", "#3d8bfd", "#7d5ba6", "#e56399"];
export const CHAPEAUX = ["rien", "casquette", "couronne", "bonnet", "casque", "fleur", "cornes", "melon"];
const chiffrer = promisify(scrypt) as (mdp: string, sel: Buffer, n: number, o: object) => Promise<Buffer>;
const COUT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const empreinte = (jeton: string) => createHash("sha256").update(jeton).digest("hex");
const AN = 365 * 24 * 3600 * 1000;
type Ligne = Record<string, any>;
const joueur = (l: Ligne | undefined): Joueur | null => (l ? { id: l.id, nom: l.nom, couleur: l.couleur, chapeau: l.chapeau, admin: !!l.admin } : null);

export class Base {
  private db: DatabaseSync;
  constructor(fichier: string) {
    this.db = new DatabaseSync(fichier);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS comptes(id TEXT PRIMARY KEY, nom TEXT NOT NULL, cle TEXT UNIQUE NOT NULL, mdp BLOB NOT NULL, sel BLOB NOT NULL, couleur TEXT NOT NULL, chapeau TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, cree INTEGER NOT NULL, vu INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions(jeton TEXT PRIMARY KEY, compte TEXT NOT NULL REFERENCES comptes(id) ON DELETE CASCADE, fin INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS parties(id TEXT PRIMARY KEY, jeu TEXT NOT NULL, fin INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS resultats(partie TEXT NOT NULL REFERENCES parties(id), compte TEXT NOT NULL REFERENCES comptes(id) ON DELETE CASCADE, rang INTEGER NOT NULL, score REAL, points INTEGER NOT NULL, PRIMARY KEY(partie, compte));`);
    this.db.prepare("DELETE FROM sessions WHERE fin<?").run(Date.now());
  }

  async creer(nom: string, mdp: string, couleur: string, chapeau: string): Promise<Joueur | null> {
    const sel = randomBytes(16), hache = await chiffrer(mdp, sel, 32, COUT), id = randomBytes(6).toString("hex"), t = Date.now();
    try { this.db.prepare("INSERT INTO comptes VALUES(?,?,?,?,?,?,?,0,?,?)").run(id, nom, nom.toLowerCase(), hache, sel, couleur, chapeau, t, t); }
    catch (e) { if (/UNIQUE/.test(String(e))) return null; throw e; }
    return { id, nom, couleur, chapeau, admin: false };
  }
  async verifier(nom: string, mdp: string): Promise<Joueur | null> {
    const l = this.db.prepare("SELECT * FROM comptes WHERE cle=?").get(nom.toLowerCase()) as Ligne | undefined;
    // Même travail quand le compte n'existe pas : le temps de réponse ne dit rien.
    const essai = await chiffrer(mdp, l ? Buffer.from(l.sel) : Buffer.alloc(16), 32, COUT);
    return l && timingSafeEqual(essai, Buffer.from(l.mdp)) ? joueur(l) : null;
  }
  async changerMdp(id: string, mdp: string) {
    const sel = randomBytes(16);
    this.db.prepare("UPDATE comptes SET mdp=?, sel=? WHERE id=?").run(await chiffrer(mdp, sel, 32, COUT), sel, id);
    this.db.prepare("DELETE FROM sessions WHERE compte=?").run(id);
  }
  ouvrirSession(id: string) {
    const jeton = randomBytes(24).toString("base64url");
    this.db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(empreinte(jeton), id, Date.now() + AN);
    this.db.prepare("UPDATE comptes SET vu=? WHERE id=?").run(Date.now(), id);
    return jeton;
  }
  fermerSession(jeton: string) { this.db.prepare("DELETE FROM sessions WHERE jeton=?").run(empreinte(jeton)); }
  parSession(jeton: string | null): Joueur | null {
    return jeton ? joueur(this.db.prepare("SELECT c.* FROM sessions s JOIN comptes c ON c.id=s.compte WHERE s.jeton=? AND s.fin>?").get(empreinte(jeton), Date.now()) as Ligne) : null;
  }
  habiller(id: string, couleur: string, chapeau: string) { this.db.prepare("UPDATE comptes SET couleur=?, chapeau=? WHERE id=?").run(couleur, chapeau, id); }

  comptes() { return (this.db.prepare("SELECT * FROM comptes ORDER BY nom COLLATE NOCASE").all() as Ligne[]).map((l) => ({ ...joueur(l)!, vu: l.vu as number })); }
  get unAdmin() { return !!this.db.prepare("SELECT 1 FROM comptes WHERE admin=1").get(); }
  /** Faux si ça enlèverait le dernier admin. */
  nommerAdmin(id: string, oui: boolean) {
    if (!oui && !this.db.prepare("SELECT 1 FROM comptes WHERE admin=1 AND id<>?").get(id)) return false;
    this.db.prepare("UPDATE comptes SET admin=? WHERE id=?").run(oui ? 1 : 0, id); return true;
  }
  supprimer(id: string) { return this.db.prepare("DELETE FROM comptes WHERE id=? AND admin=0").run(id).changes > 0; }

  /** Un point par joueur battu : gagner à six vaut plus que gagner à deux. */
  noter(partie: string, jeu: string, liste: Resultat[]) {
    this.db.exec("BEGIN");
    try {
      this.db.prepare("INSERT INTO parties VALUES(?,?,?)").run(partie, jeu, Date.now());
      const q = this.db.prepare("INSERT INTO resultats SELECT ?,id,?,?,? FROM comptes WHERE id=?");
      for (const r of liste) q.run(partie, r.rang, r.score, liste.filter((x) => x.rang > r.rang).length, r.id);
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  /** Gagner seul ne compte pas comme une victoire. */
  classement(jeu: string | null = null) {
    return this.db.prepare(`SELECT c.nom, c.couleur, SUM(r.points) AS points, COUNT(*) AS parties, SUM(r.rang=1 AND r.points>0) AS victoires
      FROM resultats r JOIN comptes c ON c.id=r.compte JOIN parties p ON p.id=r.partie WHERE ?1 IS NULL OR p.jeu=?1
      GROUP BY c.id ORDER BY points DESC, victoires DESC, parties LIMIT 10`).all(jeu);
  }
  fermer() { this.db.close(); }
}
