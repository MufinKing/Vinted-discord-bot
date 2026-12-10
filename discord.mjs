// Node 18+ (fetch intégré), aucune dépendance.
// Test : node --env-file=.env discord.mjs   (envoie une fausse alerte dans le salon)

import { evaluate } from "./score.mjs";

const WEBHOOK = process.env.DISCORD_WEBHOOK_URL;

// Envoi au webhook ; sur 429 (trop de messages), attend le délai demandé par Discord puis réessaie (3 essais max)
async function post(body) {
  if (!WEBHOOK) throw new Error("DISCORD_WEBHOOK_URL manquante");
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(WEBHOOK, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return;
    const text = await res.text();
    if (res.status !== 429 || attempt >= 3) throw new Error(`Discord ${res.status}: ${text}`);
    const wait = Number(JSON.parse(text || "{}").retry_after ?? res.headers.get("retry-after") ?? 1);
    await new Promise((r) => setTimeout(r, Math.ceil(wait * 1000) + 250));
  }
}

// Message texte simple (signe de vie, erreurs)
export const ping = (content) => post({ content: content.slice(0, 2000) });

const eur = (x, d = 2) => `${x.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/\s/g, " ")} €`;
const pct = (x) => `${(x * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;

// Niveau de l'affaire selon la marge nette : couleur de la barre latérale + bandeau
const TIERS = [
  { min: 30, label: "🔥 EXCELLENTE AFFAIRE", color: 0xf5b301 },
  { min: 20, label: "💎 TRÈS BONNE AFFAIRE", color: 0x1abc9c },
  { min: -Infinity, label: "✅ BONNE AFFAIRE", color: 0x5865f2 },
];

// Détail du calcul en bloc "diff" : lignes + en vert (encaissé), lignes - en rouge (dépensé), total en dessous.
// Les montants sont ceux de evaluate(), arrondis au centime : le total se vérifie à la main.
export function breakdown(price, r) {
  const rows = [
    ["+", r.qty !== 1 ? `Revente prudente ×${r.qty}` : "Revente prudente", r.resale],
    ["-", `Cotisations ${pct(r.taxRate)}`, r.taxes],
    ["-", "Emballage", r.sellCosts],
    ["-", "Prix de l'annonce", price],
    ["-", "Protection acheteur", r.fees],
    ["-", "Port d'achat", r.buyShip],
  ];
  const line = (sign, label, v) => `${sign} ${label.padEnd(20)}${eur(v).padStart(10)}`;
  return ["```diff", ...rows.map((row) => line(...row)), "  " + "─".repeat(30), line(" ", "Marge nette", r.net), "```"].join("\n");
}

// ad = { title, url, price, image?, city?, size?, condition?, delivery? } ; r = evaluate(...) ; source = "Vinted" | "Leboncoin"
export function embed({ ad, r, source }) {
  const tier = TIERS.find((t) => r.net >= t.min);
  const range = r.high ? `${eur(r.resale, 0)} – ${eur(r.high, 0)}` : eur(r.resale, 0);
  const description = [
    `## +${eur(r.net)} de marge nette`,
    `Rendement **${r.roi} %** sur ${eur(r.cost)} engagés${r.netHigh ? ` · jusqu'à **+${eur(r.netHigh)}** au prix haut` : ""}`,
    "",
    `**[Voir l'annonce →](${ad.url})**`,
  ].join("\n");
  const footer = [r.label, ad.size && `taille ${ad.size}`, ad.condition, ad.city, ad.delivery && "livraison possible"].filter(Boolean).join(" · ");

  return {
    author: { name: `${tier.label}  ·  ${source.toUpperCase()}` },
    title: ad.title.slice(0, 256),
    url: ad.url,
    color: tier.color,
    description,
    fields: [
      { name: "🏷️ Prix affiché", value: `**${eur(ad.price)}**`, inline: true },
      { name: "🧾 Coût réel", value: `**${eur(r.cost)}**`, inline: true },
      { name: "📈 Revente", value: `**${range}**`, inline: true },
      { name: "Détail du calcul", value: breakdown(ad.price, r) },
    ],
    ...(/^https:\/\//.test(ad.image ?? "") && { image: { url: ad.image } }),
    footer: { text: `${footer}\nEstimation : revente prudente = bas des prix observés, non garantie`.slice(0, 2048) },
    timestamp: new Date().toISOString(),
  };
}

export const notify = (alert) => post({ embeds: [embed(alert)] });

// Auto-test quand le fichier est exécuté directement
if (import.meta.url === `file://${process.argv[1]}`) {
  const ad = { title: "Bottes western Sendra cuir marron", url: "https://example.com", price: 35, size: "42", condition: "Très bon état", city: "Rodez 12000" };
  await notify({ ad, r: evaluate(ad), source: "Vinted" });
  console.log("Message envoyé.");
}
