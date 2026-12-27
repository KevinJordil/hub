export type Adresse = { git: string; slug: string; branche: string; sous: string };
const RANGER = (nom: string) => nom.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 31);

/** Une adresse Git en https (ou « git@github.com:… », ramenée à https), telle qu'on la copie depuis GitHub. « …/tree/branche/dossier » vise un jeu rangé dans un dossier. */
export function lireAdresse(brut: unknown): Adresse {
  const dit = String(brut ?? "").trim().replace(/^git@github\.com:(?=[\w.-]+\/)/, "https://github.com/");
  let u: URL; try { u = new URL(dit); } catch { throw new Error("Colle l'adresse https du dépôt, par exemple https://github.com/pseudo/mon-jeu."); }
  if (u.protocol !== "https:" || u.username || u.password || !u.hostname.includes(".")) throw new Error("Il faut une adresse qui commence par https://, sans mot de passe dedans.");
  let m = u.pathname.split("/").filter(Boolean), branche = "", sous = "";
  if (u.hostname === "github.com") {
    if (m[2] === "tree") { branche = m[3] ?? ""; sous = m.slice(4).join("/"); }
    m = m.slice(0, 2);
  }
  if ((branche && !/^\w[\w.-]*$/.test(branche)) || (sous && !/^\w[\w.-]*(\/\w[\w.-]*)*$/.test(sous))) throw new Error("Cette adresse ne mène pas à un dossier du dépôt.");
  const nom = (m.at(-1) ?? "").replace(/\.git$/, ""), slug = RANGER(sous.split("/").at(-1) || nom);
  if (m.length < 2 || !slug) throw new Error("Cette adresse ne mène pas à un dépôt.");
  return { git: `https://${u.host}/${m.slice(0, -1).join("/")}/${nom}.git`, slug, branche, sous };
}
