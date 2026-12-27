// Ce qu'on peut vérifier tout seul sur un jeu, avant et après l'avoir construit. Un garde-fou contre les erreurs, pas contre quelqu'un de mal intentionné :
// ajouter un jeu, c'est toujours faire tourner le code de quelqu'un d'autre. Les règles sont dans docs/AJOUTER-UN-JEU.md.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function controler(dossier: string): { refus: string[]; conseils: string[] } {
  const refus: string[] = [], conseils: string[] = [], ici = readdirSync(dossier), a = (f: string) => existsSync(join(dossier, f));
  // Une ligne coupée par « \\ » n'en fait qu'une ; les commentaires ne comptent pas.
  const lignes = (a("Dockerfile") ? readFileSync(join(dossier, "Dockerfile"), "utf8") : "").split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join("\n").replace(/\\\n/g, " ").split("\n").map((l) => l.trim());
  if (lignes.some((l) => /^RUN\b.*--(security[= ]insecure|network[= ]host)/i.test(l))) refus.push("le Dockerfile demande un accès au réseau ou au système de la machine pendant la construction");
  if (lignes.some((l) => /^LABEL\b.*(hub\.|com\.docker\.)/i.test(l))) refus.push("le Dockerfile pose des étiquettes réservées (« hub. » ou « com.docker. »)");
  const etapes = new Set<string>();
  for (const l of lignes) {
    const m = /^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(l); if (!m) continue;
    if (!etapes.has(m[1].toLowerCase()) && m[1] !== "scratch" && !m[1].includes("$") && (/:latest$/.test(m[1]) || !/[:@][^/]+$/.test(m[1]))) conseils.push(`l'image de départ « ${m[1]} » n'a pas de version`);
    if (m[2]) etapes.add(m[2].toLowerCase());
  }
  if (lignes.some((l) => /^ADD\s.*https?:/i.test(l))) conseils.push("le Dockerfile télécharge un fichier avec ADD : mets-le plutôt dans le dépôt");
  if (a("package.json") && !["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock"].some(a)) conseils.push("il manque package-lock.json : les paquets installés peuvent changer sans prévenir");
  const secrets = ici.filter((f) => /^\.env(\.(local|production))?$|\.(pem|key|p12)$|^id_(rsa|ed25519)$/.test(f)); if (secrets.length) conseils.push(`le dépôt contient peut-être un secret : ${secrets.join(", ")}`);
  return { refus, conseils };
}
/** « docker image inspect » : sous quel nom le jeu tourne. */
export const controlerImage = (c: { User?: string } | null) => (/^(|0|root)(:.*)?$/.test(c?.User ?? "") ? ["il tourne en « root » : finis le Dockerfile par « USER node » (ou un autre nom)"] : []);
