/** Une adresse Git en https, telle qu'on la copie depuis GitHub. */
export function lireAdresse(brut: unknown): { git: string; slug: string } {
  if (brut === "modele") return { git: "modele", slug: "modele" };
  let u: URL; try { u = new URL(String(brut ?? "").trim()); } catch { throw new Error("Colle l'adresse https du dépôt, par exemple https://github.com/pseudo/mon-jeu."); }
  if (u.protocol !== "https:" || u.username || u.password || !u.hostname.includes(".")) throw new Error("Il faut une adresse qui commence par https://, sans mot de passe dedans.");
  let morceaux = u.pathname.split("/").filter(Boolean);
  if (u.hostname === "github.com") morceaux = morceaux.slice(0, 2);
  const nom = (morceaux.at(-1) ?? "").replace(/\.git$/, ""), slug = nom.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 31);
  if (morceaux.length < 2 || !slug) throw new Error("Cette adresse ne mène pas à un dépôt.");
  return { git: `https://${u.host}/${morceaux.slice(0, -1).join("/")}/${nom}.git`, slug };
}
