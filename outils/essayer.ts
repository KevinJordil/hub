// Essayer un jeu dans le hub, sans Docker : npm run essayer -- ../mon-jeu http://localhost:3000
import { cpSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { controler } from "../atelier/controle.ts";
import { demarrer } from "../serveur/hub.ts";

const [dossier, adresse] = process.argv.slice(2);
if (!dossier || !adresse || !existsSync(join(dossier, "hub", "jeu.json"))) { console.error("Usage : npm run essayer -- <dossier du jeu> <adresse où il tourne>\nLe dossier doit contenir hub/jeu.json."); process.exit(1); }
const slug = basename(resolve(dossier)).toLowerCase().replace(/[^a-z0-9]+/g, "-"), bac = mkdtempSync(join(tmpdir(), "hub-essai-"));
const copier = () => cpSync(join(dossier, "hub"), join(bac, "jeux", slug), { recursive: true });
copier(); setInterval(copier, 2000);
const hub = await demarrer({ port: 8080, jeux: join(bac, "jeux"), base: join(bac, "hub.db"), adresses: { [slug]: adresse.replace(/\/$/, "") } });
console.log(`Ouvre http://localhost:8080, choisis un pseudo et crée un salon. Pour un deuxième joueur : le lien du salon dans une fenêtre privée. Pour un jeu à un seul écran : « Inviter », puis « Afficher sur une télé ».\nLes changements dans ${join(dossier, "hub")} sont repris tout seuls.`);
const manque = hub.jeux.liste.get(slug)?.manque ?? []; console.log(manque.length ? `\nIl manque dans hub/jeu.json : ${manque.join(", ")}.` : "\nLa fiche est complète.");
const { refus, conseils } = controler(dossier); for (const x of refus) console.log(`Sécurité, le hub refusera ce jeu : ${x}.`); for (const x of conseils) console.log(`Sécurité, à corriger : ${x}.`);
