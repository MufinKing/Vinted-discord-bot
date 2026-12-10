// Évalue une annonce { title, price, brand } -> null (hors cible) ou { label, qty, resale, high, cost, net, ok }
// Test : node score.mjs
//
// MARGE NETTE = revente x (1 - cotisations - commission de vente)
//             - [prix + protection acheteur + port d'achat]      (ce que vous payez pour avoir l'article)
//             - emballage - port de vente éventuellement à votre charge

const COTISATIONS = 0.123;                                    // micro-entreprise achat-revente, sur le CA
const SELL_FEE = Number(process.env.SELL_FEE ?? 0);           // commission de vente : 0 (particulier), 0.05 si vendeur Vinted Pro
const SELL_SHIP_SHARE = Number(process.env.SELL_SHIP_SHARE ?? 0); // part du port de VENTE à votre charge : 0 = l'acheteur paie (cas par défaut)
const MIN_NET = Number(process.env.MIN_NET ?? 15);            // marge nette minimale pour alerter (seuil d'achat du plan)
const MAX_PER_ITEM = Number(process.env.MAX_PER_ITEM ?? 60);  // plafond par article (20 % du capital de 300 €)
const PACK = 2;                                               // emballage par article vendu (carton, calage, ruban)
const buyFee = (p) => 0.7 + 0.05 * p;                         // Protection acheteur Vinted : 0,70 € + 5 % (Leboncoin : du même ordre)

// Chaussures (multilingue : Vinted mélange français, néerlandais, italien, espagnol, allemand)
const FOOT = /boots?\b|bottes?\b|bottines?\b|santiag|stival|botas?\b|botin|laars|laarz|stiefel|texan|campero|roper/;
const CLOTHES = /shirt|chemise|camisa|camicia|\bjack(?:e|et|ets)?\b|jkt|blazer|veste|manteau|\bcoat\b|laine|\bwool|cardigan|\bpull\b|poncho|couverture|blanket|jupe|skirt|\brobe\b|dress|pantalon|trousers/;
// Accessoires et autres articles qui ne sont PAS le produit visé (ceintures, porte-clés, vêtements, sacs, éperons...)
const ACCESSORY = /ceinture|cintura|riem\b|belt|cinturon|cinto|llavero|porte.?cles|keyring|sleutelhanger|chemise|camisa|camicia|shirt|blouse|vestido|\brobe\b|jeans?\b|pantalon|gorro|\bsacs?\b|\bbag\b|tote|pochette|\bmala\b|portefeuille|wallet|zuecos|clogs?\b|sandale|sandalia|chaussette|sporen|eperons?|spurs?|gilet|veste|manteau|echarpe|\bgants?\b|chaqueta|giacca|\bjack(?:e|et|ets)?\b|abrigo|\bcoat\b|blazer|\bpolo|\bpull\b|sweater|cardigan|camiseta|vaqueros|falda|\bshort\b|bolso|bolsa|traje|mochila|\bjupe\b|skirt|\bbd\b|\btome\b|livre\b|\bboek\b/;
// ponytail: vêtements/bottes/chapeaux enfants et défauts rédhibitoires, communs aux niches mode
const FASHION_NOT = /enfant|junior|kids|kinder|\bgirls?\b|\bboys?\b|ragazz|jongen|meisje|child|baby|toddler|bambin|nino|nina|bebe|fille|garcon|semelle decollee|dechir|troue|mites|a reparer|(?<!non |pas |sans )abime/;
const FOOT_NOT = new RegExp(`${FASHION_NOT.source}|${ACCESSORY.source}`);

// Manette PS5 : tout ce qui n'est pas une manette (boîte vide, recharge, support, pièces, soin capillaire "Goldwell Dualsenses")
// ponytail: liste de mots relevés dans le log, à compléter quand un nouveau faux positif passe
const PS5_NOT = new RegExp([
  "^(boite|box|scatola|caja|caixa|doos|embalaje|sleeve)", "\\b(vide|vuota|vacia|empty|lege|seule|only)\\b", // boîtes vides
  "ricarica|rechargement|recarga|\\bdock\\b|\\bstation\\b|stazione|\\bbase\\b",                       // recharge
  "suport|apoyo|halter|almofada|\\bclip\\b|custodia|protection|ricambio|levette|tasti|\\bkeys\\b|scocc|\\bdesigns?\\b", // supports, coques, pièces
  "freaks", // manettes tierces : revente bien plus basse qu'une DualSense
  "goldwell|repair|serum|spray|\\d+ ?ml\\b",                                                             // soins capillaires
].join("|"));

// Barbour : seule la VESTE vaut la fourchette de revente. Pulls, polos, écharpes, bonnets, sacs, pin's, robes exclus.
const JACKET = /\bjack(?:e|et|ets)?\b|jacke|veste|manteau|\bcoat\b|parka|chaqueta|abrigo|giacca|giubbotto|steppjacke|\bjas\b|waxed|wachs|wax\b|huile|ciree?\b|beaufort|bedale|ashby|liddesdale|beadnell|eskdale|cranwell|puffer|doudoune|trench|blouson|quilt|matelass|trapunt|acolchad/;
const BARBOUR_NOT = new RegExp(`${FASHION_NOT.source}|pullover|\\bpull\\b|sweat|cardigan|maglione|maglia|\\btrui\\b|strick|knit|poloshirt|\\bpolo|shirt|chemise|echarpe|scarf|bonnet|muts|mutze|\\bcap\\b|casquette|\\bhat\\b|\\bhut\\b|\\bpin\\b|\\bfob\\b|tote|\\bbag\\b|\\bsacs?\\b|waistcoat|\\bvest\\b|vestido|\\brobe\\b|dress|jupe|\\bshort\\b|gilet|bodywarmer|sans manche|gants?\\b|gloves|socks|chaussette|bottes|wellington|boots|laarz|chaussures`);

// resale = prix de revente PRUDENT (premier quartile des prix demandés relevés, voir le bilan) ; high = haut de fourchette (affichage seulement).
// buyShip = port payé À L'ACHAT (Vinted : de 2,69 € à 12,85 € selon poids et mode) ; sellShip = port de vente, compté seulement si SELL_SHIP_SHARE > 0.
// maxBuy = achat maximum fixé par vous. models = prix par modèle quand les données le permettent.
// ORDRES DE GRANDEUR : à confirmer par vos propres ventes. Supprimez les lignes des niches que vous ne gardez pas.
export const CATEGORIES = [
  // --- Électronique (Joy-Con, Dock Switch et Stetson retirés : marge nette médiane nulle ou négative sur 10 jours de log) ---
  { label: "Manette PS5", match: /dualsense|(manette.*(ps5|playstation ?5))|((ps5|playstation ?5).*manette)/, not: PS5_NOT, resale: 35, high: 55, buyShip: 4, sellShip: 5 },

  // --- Bottes western ---
  { label: "Sendra", match: /sendra/, not: FOOT_NOT, brandBypass: true, needs: FOOT, resale: 75, high: 150, maxBuy: 60, buyShip: 6.5, sellShip: 10 },
  { label: "Tony Lama / Justin", match: /tony ?-?lama|justin/, needs: FOOT, not: FOOT_NOT, resale: 80, high: 140, maxBuy: 55, buyShip: 6.5, sellShip: 10 },
  { label: "Durango / Ariat", match: /durango|ariat/, needs: FOOT, not: FOOT_NOT, resale: 55, high: 100, maxBuy: 45, buyShip: 6.5, sellShip: 10 },
  { label: "Lucchese", match: /lucchese/, needs: FOOT, not: FOOT_NOT, brandBypass: true, resale: 180, high: 300, maxBuy: 120, buyShip: 6.5, sellShip: 10 },

  // --- Vêtements et chapeaux de niche ---
  { label: "Pendleton", match: /pendleton/, needs: CLOTHES, not: FASHION_NOT, resale: 40, high: 90, maxBuy: 25, buyShip: 5.5, sellShip: 7 },
  { label: "Barbour (veste)", match: /barbour/, needs: JACKET, not: BARBOUR_NOT, resale: 60, high: 120, maxBuy: 50, buyShip: 7, sellShip: 9,
    models: [
      { label: "cirée (Bedale, Beaufort, Ashby...)", match: /bedale|beaufort|ashby|border\b|solway|northumbria|sylkoil|waxed|wachs|wax\b|ciree?\b|huile/, resale: 90, high: 200 },
      { label: "matelassée", match: /quilt|matelass|steppjacke|steppmantel|trapunt|acolchad|liddesdale|eskdale|puffer|doudoune/, resale: 50, high: 100 },
    ] },
];

// Exclus partout : autres consoles, Switch 2 (modèles et prix différents), défauts, accessoires, clones, copies
const EXCLUDE = new RegExp(
  [
    "ps4", "dualshock", "xbox", "steam",
    "pour pieces", "piece detachee", "\\bhs\\b", "hors service", "casse",
    "(?<!sans |pas de |aucun )drift",
    "coque", "housse", "skin", "grip", "etui", "support", "suporte", "soporte", "\\bstand\\b",
    "compatible", "replique", "generique", "stick seul", "cable seul", "copie", "imitation",
    "attachments?", "batterie", "battery", "gachette", "trigger", "volant", "wheel", "dragonne", "strap", "chargeur", "charger", "charging", "capuchon", "adaptateur", "adapter",
    "ladestation", "ladegerat", "carregador", "cargador", "station de charge", "refrigera", "cooling", "\\bcapas?\\b", "funda", "cover", "silicone", "thumb", "poignee",
    "(pour|for|per|voor|para|fur|fuer)\\s+(les\\s+)?(dualsense|manettes?)",
    "(tipo|estilo|stile|style|type|genre|facon|simil\\w*|similar|like|look|inspir\\w*)\\s+(de\\s+)?(barbour|pendleton|sendra|lucchese|durango|ariat|justin|tony ?-?lama)",
    "(barbour|pendleton|sendra|lucchese|durango|ariat|justin)[- ]?(style|stil|sti\\b|look|like|inspir\\w*)",
  ].join("|"),
);

const cents = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// ponytail: détection de quantité heuristique ("lot de 3", "3 manettes", "x2"), toujours à vérifier à la main
const qty = (t) => {
  const m = t.match(/lot de (\d+)|(\d+) ?manettes|\bx ?(\d+)\b/);
  return m ? Number(m[1] ?? m[2] ?? m[3]) : 1;
};

export function evaluate({ title, price, brand = "" }) {
  const t = norm(title), b = norm(brand), tb = `${t} ${b}`;
  if (EXCLUDE.test(t) || !(price > 0)) return null;

  const cat = CATEGORIES.find((c) => {
    const titleHit = c.match.test(t), brandHit = b.length > 0 && b.length <= 30 && c.match.test(b); // marque = nom court (pas un titre recopié)
    if (!titleHit && !brandHit) return false;
    if (c.needs && !c.needs.test(tb) && !(brandHit && c.brandBypass)) return false; // la marque saisie par le vendeur suffit pour les bottes
    return !c.not?.test(t);
  });
  if (!cat) return null;

  const n = qty(t);

  const model = cat.models?.find((m) => m.match.test(t));
  const eff = model ?? cat;
  // Chaque poste est arrondi au centime AVANT le total : le détail affiché dans Discord tombe juste au centime près
  const resale = n * eff.resale;
  const high = eff.high ? n * eff.high : undefined;
  const fees = cents(buyFee(price));                                 // protection acheteur
  const buyShip = cat.buyShip;                                       // port d'achat
  const cost = cents(price + fees + buyShip);                        // ce que vous payez réellement pour l'avoir
  const sellCosts = cents(n * (PACK + cat.sellShip * SELL_SHIP_SHARE)); // emballage (+ part du port de vente)
  const taxesOf = (r) => cents(r * (COTISATIONS + SELL_FEE));          // cotisations (+ commission de vente)
  const netOf = (r) => cents(r - taxesOf(r) - sellCosts - cost);
  const net = netOf(resale);
  const cap = n * Math.min(cat.maxBuy ?? Infinity, MAX_PER_ITEM);
  return {
    label: model ? `${cat.label} · ${model.label}` : cat.label,
    qty: n,
    resale,
    high,
    fees,
    buyShip,
    cost,
    taxes: taxesOf(resale),
    taxRate: COTISATIONS + SELL_FEE,
    sellCosts,
    net,
    netHigh: high && netOf(high),
    roi: Math.round((100 * net) / cost),                             // rendement sur l'argent engagé, en %
    ok: net >= MIN_NET && price <= cap,
  };
}

// Auto-vérification
if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import("node:assert")).strict;
  const ok = (title, price, brand) => evaluate({ title, price, brand })?.ok;
  const none = (title, price = 10, brand) => assert.equal(evaluate({ title, price, brand }), null, title);

  // Calcul de marge (Sendra à 35 € : 75 - 9,23 de cotisations - 2 d'emballage - (35 + 2,45 + 6,5) = 19,82)
  const s = evaluate({ title: "Bottes Sendra", price: 35 });
  assert.deepEqual([s.taxes, s.sellCosts, s.fees, s.cost, s.net, s.roi], [9.23, 2, 2.45, 43.95, 19.82, 45]);
  assert.equal(cents(s.resale - s.taxes - s.sellCosts - s.cost), s.net); // le détail affiché retombe sur le total
  assert.equal(ok("Bottes Sendra", 35), true);
  assert.equal(ok("Bottes Sendra", 40), false); // net 14,6 < 15 : le seuil d'alerte tombe vers 39 €

  // Électronique
  assert.equal(ok("Manette PS5 DualSense blanche", 8), true);
  assert.equal(ok("Manette PS5 DualSense blanche", 30), false);
  none("Manette PS4 dualshock"); none("Coque pour manette PS5", 5); none("Manette DualSense avec drift", 10);
  assert.equal(evaluate({ title: "Lot de 3 manettes PS5", price: 60 }).qty, 3);
  assert.equal(ok("Manette PS5 DualSense avec sa boîte", 8), true);  // la boîte d'origine n'exclut pas la manette
  for (const t of ["Base Ricarica PS5 3-in-1 Bigben Nacon per 2 Controller DualSense e PlayStation Portal", "Boite vide manette DualSense PS5 Noire",
    "Boîte vide manette PS5 DualSense Starlight Blue (Boîte seule)", "Embalaje original Sony DualSense Edge + manuales", "Scatola Dualsense Ps5",
    "Vice City dualsense Halter", "base di ricarica DualSense per PlayStation 5", "Protection de manette Ps5 dualsense",
    "Suporte para Comando PS5 DualSense em Forma de Galinha Minecraft", "Goldwell Dualsenses Rich Repair 60 seconds Treatment 50ml",
    "PS5 DualSense Ladestation – Original Sony", "Station de charge double manettes PS5 DualSense – éclairage RGB",
    "Suporte almofada para comando PS5 DualSense, impresso em 3D", "Base de Refrigeração PS5 / Slim / Pro + Carregador de Comandos DualSense",
    "Boîte de manette PlayStation 5", "Goldwell Dualsenses Bond Pro", "Caixa Dualsense - comando ps5", "Controller PS5 Dualsense Suport Clip",
    "Base di ricarica doppia per controller PS5 DualSense - USB-C cavo incluso", "Boite vide dualsense edge", "Caja Dualsense Ps5 Rojo",
    "Custodia dualsense ps5", "Box Dualsense ps5", "GTA6 Apoyo mando dualsense PS5", "levette e tasti di ricambio Dualsense Joypad Ps5 keys",
    "Originele Lege Doos PS5 DualSense Controller", "Sleeve/boîte PET pour boîte Dualsense", "Scatola VUOTA Originale Dualsense PS5 Bianco",
    "Stazione di ricarica doppia PS5 DualSense – Raptor Gaming", "Station de Rechargement Manettes PS5 - PlayStation - Double Dock",
    "Goldwell Dualsenses Rich Repair Restoring Serum Spray 50 ml – Haarpflege", "Base Carregamento DualSense PS5 - SLB Benfica",
    "Lotto 3 Scocche Frontali Custom per Controller PS5 DualSense", "PS5 DualSense Controller - 6 Designs / 1 Scuf",
    "Freaks & Geeks manette sans fil blanche PS5 PS5 Slim PC Bluetooth LED effet Hall programmable"]) none(t, 5);
  for (const t of ["Dualsense", "Manette PS5 Blanche", "Comando Original PS5 DualSense", "Controller DualSense PlayStation 5", "Manette de ps5"])
    assert.ok(evaluate({ title: t, price: 10 }), t); // les vraies manettes restent dans la cible
  none("Joy-Con switch", 8); none("Dock Nintendo Switch", 10); none("Chapeau Stetson feutre", 20); // niches retirées
  none("Suporte para Comando PS5 DualSense em Forma de Galinha", 13); none("SONY DualSense-Ladestation, PS5 Zubehör", 15);
  none("Capas joysticks Dualsense", 2);

  // Bottes : la marque saisie par le vendeur suffit, sinon un mot "bottes" est exigé
  assert.equal(ok("Leren sendra laarzen", 30), true);
  assert.equal(ok("Sendra boots", 59), false);
  assert.equal(ok("Scarpe Cowboy", 30, "Sendra"), true);        // titre sans marque, marque dans le champ Vinted
  none("Sendra 117/165 (MEW) Reverse Holo", 1, "Pokémon");       // carte Pokémon, pas une botte
  none("Sendra Beige Leren Riem Maat 85", 30, "Sendra");
  none("Vestido Sendra", 4); none("Zuecos clásicos. Sendra", 10); none("Gorro cowboy unisex negro talla 58 Sendra", 29);
  none("Sendra- Llavero.", 20, "Sendra"); none("Chaqueta de cuero color negro talla M", 30, "Sendra");
  none("Bottes Sendra semelle décollée", 20); none("Bottes western Sendra enfant", 20);
  none("Cintura country western Tony Lama", 30); none("Ceinture Justin western vintage", 25, "Justin");
  none("Justin Bieber CD", 5); none("Ariat jean slim", 10);
  none("Jupe droite très chic", 5, "Justin"); none("Durango Tome 18 l'otage BD", 7, "Durango");
  none("Boek, het geheime leven van E. Robert Pendleton", 1.5, "Boek, het geheime leven van E. Robert Pendleton");
  assert.equal(ok("Justin Boots", 20), true);
  assert.equal(ok("Stivali pelle", 30, "Justin"), true);
  assert.equal(ok("Cowboystiefel Justin", 38), true);
  assert.equal(ok("Bottes Lucchese cuir exotique", 70), false);   // dépasse le plafond par article

  // Barbour : veste seulement, prix par modèle, imitations exclues
  assert.equal(evaluate({ title: "Barbour Wachsjacke Gr.44", price: 25 }).resale, 90);   // cirée
  assert.equal(evaluate({ title: "Barbour Steppjacke beige", price: 25 }).resale, 50);   // matelassée
  assert.equal(ok("Barbour Wachsjacke Gr.44", 25), true);
  assert.equal(ok("Barbour Steppjacke beige", 25), false);       // matelassée : marge insuffisante
  assert.equal(ok("Veste Barbour Beaufort", 40), true);
  for (const [t, p] of [["Poloshirt Barbour", 4.5], ["Pin Barbour Beacon Fob", 9], ["Barbour Wintermütze dunkelgrün", 13], ["Chaqueta tipo barbour", 15],
    ["Echarpe Barbour laine tartan", 25], ["Vestido Barbour", 27], ["Abrigo precioso estilo Barbour", 30], ["Pull Barbour pull sweater", 34.9],
    ["Giacca Bostonian Made USA Stile Barbour", 40], ["Veste imitation barbour", 25], ["Sac tote bag Barbour kaki", 44.99], ["Barbour Tweed Flat Cap Hat", 44],
    ["Doudoune sans manche Barbour", 50], ["Girls Barbour jacket", 13.5], ["Barbour-style jacket", 35], ["Giacca Simil Barbour", 30],
    ["Maglione Barbour originale taglia XL", 23], ["Ladies quilted Waistcoat Vest Barbour", 26],
    ["Vero Moda Steppjacke Braun L Kord Landhaus Cottage Barbour Stil", 39]]) none(t, p);

  // Pendleton : vêtement exigé (un livre n'est pas un vêtement)
  assert.equal(ok("Blazer Pendleton pure virgin wool", 8), true);
  none("Boek, het geheime leven van E. Robert Pendleton", 1.5);
  console.log("score.mjs : OK");
}
