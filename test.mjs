// Vérifications sans réseau : parseur des mails d'alerte et reprise Discord sur 429.   Usage : node test.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";

// --- parseAlert : HTML synthétique au format des cartes Leboncoin (un lien par annonce, un bloc par info)
const { parseAlert } = await import("./index.mjs");
const card = (href, ...blocks) => `<a href="${href}"><table>${blocks.map((b) => `<tr><td>${b}</td></tr>`).join("")}</table></a>`;
const html = [
  `<a href="https://lbc.fr/1"><img src="https://img.lbc.fr/1.jpg"></a>`, // image dans un lien séparé, même adresse
  card("https://lbc.fr/1", "Bottes Sendra pointure 41 1/2", "45 €", "Rodez 12000", "Livraison possible"),
  card("https://lbc.fr/2", "Veste Barbour Bedale taille 40", "1&nbsp;200 €", "Albi 81000"),
  `<a href="https://lbc.fr/3">Manette DualSense 18,50 € Toulouse 31000</a>`, // repli texte à plat
  `<a href="https://lbc.fr/aide">Aide</a>`, // lien sans prix : ignoré
].join("\n");

const ads = parseAlert(html);
assert.equal(ads.length, 3);
assert.deepEqual(
  { ...ads[0] },
  { url: "https://lbc.fr/1", title: "Bottes Sendra pointure 41 1/2", price: 45, city: "Rodez 12000", image: "https://img.lbc.fr/1.jpg", size: "41", delivery: true },
);
assert.equal(ads[1].price, 1200); // séparateur de milliers
assert.equal(ads[1].delivery, false); // le mail indique la livraison ailleurs : son absence compte
assert.deepEqual([ads[2].title, ads[2].price, ads[2].city], ["Manette DualSense", 18.5, "Toulouse 31000"]);
assert.equal(parseAlert(card("https://lbc.fr/4", "Bottes Justin", "30 €"))[0].delivery, undefined); // aucune info de livraison dans le mail

// --- Discord : un 429 est attendu puis réessayé ; une autre erreur remonte tout de suite
let calls = 0;
const server = createServer((req, res) => {
  calls++;
  if (req.url === "/429" && calls === 1) return res.writeHead(429).end(JSON.stringify({ retry_after: 0.1 }));
  res.writeHead(req.url === "/500" ? 500 : 204).end();
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const discord = (path) => { process.env.DISCORD_WEBHOOK_URL = base + path; return import(`./discord.mjs?${path}`); };

await (await discord("/429")).ping("test");
assert.equal(calls, 2);
await assert.rejects((await discord("/500")).ping("test"), /Discord 500/);
server.close();

console.log("test.mjs : OK");
