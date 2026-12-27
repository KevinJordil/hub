import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { demarrer } from "./hub.ts";

const env = process.env, base = env.BASE ?? "donnees/hub.db", dossier = env.JEUX ?? "donnees/jeux";
mkdirSync(dirname(base), { recursive: true });
if (!env.JEUX) mkdirSync(dossier, { recursive: true });
const hub = await demarrer({ port: Number(env.PORT ?? 8080), jeux: dossier, base, adresses: JSON.parse(env.ADRESSES ?? "{}"), atelier: env.ATELIER ?? null, cleAtelier: env.CLE_ATELIER, codeAdmin: env.CODE_ADMIN || undefined });
console.log(`Hub : http://localhost:${hub.port}`);
if (hub.codeAdmin && hub.codeAdmin !== env.CODE_ADMIN) console.log(`\n  Admin : ouvre le hub, clique sur « Admin » en bas de la page, et choisis ton mot de passe avec ce code : ${hub.codeAdmin}\n`);
// Dernier filet : une erreur imprévue s'écrit dans le journal, sans couper la partie de tout le monde.
process.on("uncaughtException", (e) => console.error("Erreur imprévue :", e)); process.on("unhandledRejection", (e) => console.error("Erreur imprévue :", e));
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { hub.arreter(); process.exit(0); });
