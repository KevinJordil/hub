// D'où vient une demande : sert seulement à limiter les essais.
import type http from "node:http";
import { createHmac, randomBytes } from "node:crypto";
import { BlockList, isIP } from "node:net";

const LOCALES = new BlockList(); for (const [ip, n] of [["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["127.0.0.0", 8], ["169.254.0.0", 16]] as const) LOCALES.addSubnet(ip, n); for (const [ip, n] of [["fc00::", 7], ["fe80::", 10], ["::1", 128]] as const) LOCALES.addSubnet(ip, n, "ipv6");
const nette = (ip: string) => (/^::ffff:[\d.]+$/i.test(ip) ? ip.slice(7) : ip), locale = (ip: string) => LOCALES.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");

/** Chez soi, une adresse IPv6 change tout le temps : c'est sa première moitié qui désigne la maison. */
export function maison(brute: string) {
  const ip = nette(brute); if (isIP(ip) !== 6) return ip;
  const [avant, apres] = ip.split("%")[0].split("::").map((x) => x.split(":").filter(Boolean)); if (apres) avant.push(...Array(Math.max(0, 8 - avant.length - apres.length)).fill("0"), ...apres);
  return avant.slice(0, 4).join(":");
}
/** Le dernier relais ajoute l'adresse qu'il a vue à la fin de la liste. On lit donc depuis la fin, en sautant les relais de la maison. */
export function adresse(req: http.IncomingMessage) {
  const dites = String(req.headers["x-forwarded-for"] ?? "").split(",").map((x) => nette(x.trim())).filter((x) => isIP(x));
  return maison(dites.findLast((x) => !locale(x)) ?? dites.at(-1) ?? req.socket.remoteAddress ?? "");
}
const grain = randomBytes(16);
/** Ce qu'un jeu en sait : assez pour distinguer deux visiteurs, pas pour savoir qui ils sont. */
export const masque = (req: http.IncomingMessage) => `10.${[...createHmac("sha256", grain).update(adresse(req)).digest().subarray(0, 3)].join(".")}`;
