// Generazione del CSV prodotti per Shopify (2026-10-19). Funzioni pure, nessun
// database: ricevono i dati gia' letti dal chiamante. Formato = quello
// "classico" a 51 colonne (Handle, Body (HTML), Variant SKU...) identico
// all'export reale del negozio e gia' importato con successo nei test del
// 2026-08-09. Regole (vedi 05_spec_shopify.yaml e prodotti live osservati il
// 2026-10-19):
// - una riga per foto, stesso Handle; i dati prodotto solo sulla prima riga;
// - CSV con virgola, UTF-8 SENZA BOM (il BOM fa importare 0 prodotti);
// - prezzo = ROUNDUP(prezzo eBay * 0.9) all'euro, mai un ripiego sul prezzo
//   base: senza prezzo eBay il lotto viene scartato;
// - colonna Condizione (metafield) VUOTA: rompeva l'import;
// - virgola mai nei decimali di Dim (sempre il punto).

import { FAMIGLIE } from "@/lib/famiglie-suggerimenti";

// Campi dei filtri del sito (definiti su Shopify il 2027-01-01). Il CSV di
// Shopify non accetta elenchi di testo: per questo i Temi sono un elenco di voci
// (metaoggetti "tema_poster", scritti con il loro identificativo) e
// Orientamento e Tela sono due campi separati. Provato su un prodotto vero.
export const COLONNE_CAMPI_FILTRI = [
  "Autore (product.metafields.custom.autore)",
  "Temi (product.metafields.custom.temi)",
  "Misura (product.metafields.custom.misura)",
  "Epoca (product.metafields.custom.epoca)",
  "Orientamento (product.metafields.custom.orientamento)",
  "Tela (product.metafields.custom.tela)",
] as const;

// Categoria Shopify "Poster" (tassonomia standard).
export const SHOPIFY_CATEGORIA = "hg-3-4-2-1";

export const SHOPIFY_HEADER = [
  "Handle", "Title", "Body (HTML)", "Vendor", "Product Category", "Type", "Tags", "Published",
  "Option1 Name", "Option1 Value", "Option1 Linked To", "Option2 Name", "Option2 Value", "Option2 Linked To",
  "Option3 Name", "Option3 Value", "Option3 Linked To", "Variant SKU", "Variant Grams",
  "Variant Inventory Tracker", "Variant Inventory Qty", "Variant Inventory Policy", "Variant Fulfillment Service",
  "Variant Price", "Variant Compare At Price", "Variant Requires Shipping", "Variant Taxable",
  "Unit Price Total Measure", "Unit Price Total Measure Unit", "Unit Price Base Measure", "Unit Price Base Measure Unit",
  "Variant Barcode", "Image Src", "Image Position", "Image Alt Text", "Gift Card", "SEO Title", "SEO Description",
  "Color (product.metafields.shopify.color-pattern)",
  "Condizione (product.metafields.shopify.condition)",
  "Finitura della carta (product.metafields.shopify.paper-finish)",
  "Tema (product.metafields.shopify.theme)",
  "Prodotti complementari (product.metafields.shopify--discovery--product_recommendation.complementary_products)",
  "Prodotti correlati (product.metafields.shopify--discovery--product_recommendation.related_products)",
  "Impostazioni dei prodotti correlati (product.metafields.shopify--discovery--product_recommendation.related_products_display)",
  "Boost dei prodotti per la ricerca (product.metafields.shopify--discovery--product_search_boost.queries)",
  "Variant Image", "Variant Weight Unit", "Variant Tax Code", "Cost per item", "Status",
  ...COLONNE_CAMPI_FILTRI,
] as const;

export const SHOPIFY_VENDOR = "POSTERCLUB";
export const SHOPIFY_TIPO = "POSTER VINTAGE";
export const SHOPIFY_SCONTO_SU_EBAY = 0.9; // valore standard: la regola in uso arriva da RegolePrezzi.scontoShopify
const TESTO_CONDIZIONI = "BUONE (COME DA FOTO)";
const TESTO_GARANZIA =
  "Come società professionale, garantiamo il pieno rispetto dei Diritti del Consumatore dell'Unione Europea (Direttiva 2011/83/UE).";
const TESTO_SPEDIZIONE = "Professionale in tubo rigido. Firmare con riserva in caso di danni visibili.";

export type SkuPerShopify = {
  skuCode: string;
  artista: string;
  opera: string;
  larghezza: string | null;
  altezza: string | null;
  supporto: string | null;
  anno: string | null;
  // Tag tematici (tipo "soggetto" con "Va su Shopify" acceso), gia' filtrati da chi chiama.
  tagTematici?: string[];
};

export type MotivoScartoShopify = "prezzo_ebay_mancante" | "zero_foto";
export const ETICHETTA_SCARTO_SHOPIFY: Record<MotivoScartoShopify, string> = {
  prezzo_ebay_mancante: "Prezzo Shopify mancante (manca anche il prezzo eBay da cui calcolarlo)",
  zero_foto: "Nessuna foto",
};

function numero(v: string | null): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(String(v).trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// 70 -> "70", 61.6 -> "61.6" (sempre il punto, mai zeri finali)
function formatMisura(n: number): string {
  return String(Math.round(n * 10) / 10);
}

function pulisci(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

// L'anno puo' essere scritto "1950" oppure "circa 1950" (il form suggerisce
// anche questo): nella descrizione e nei tag il "circa" lo aggiunge il
// software, quindi un "circa" iniziale gia' scritto si toglie (niente
// "circa Circa 1950").
export function annoSenzaCirca(anno: string | null): string {
  return pulisci(anno ?? "").replace(/^(circa|ca\.?)\s*/i, "").trim();
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function eTela(supporto: string | null): boolean {
  return (supporto ?? "").trim().toUpperCase().startsWith("T");
}

export function calcolaPrezzoShopify(prezzoEbay: string | null, sconto: number = SHOPIFY_SCONTO_SU_EBAY): number | null {
  const p = numero(prezzoEbay);
  if (p === null) return null;
  // ROUNDUP(x, 0): sempre per eccesso all'euro intero (arrotondo prima a 6
  // decimali per non farsi ingannare dai residui di virgola mobile).
  return Math.ceil(Math.round(p * sconto * 1e6) / 1e6);
}

export function handleShopify(skuCode: string): string {
  return skuCode.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function buildTitolo(sku: SkuPerShopify): string {
  const l = numero(sku.larghezza);
  const a = numero(sku.altezza);
  const dim = l && a ? ` ${formatMisura(l)}x${formatMisura(a)}` : "";
  return pulisci(`${sku.artista} ${sku.opera} POSTER VINTAGE`) + dim;
}

// Testi scelti a mano per questo portale (celle della tabella): una
// descrizione scritta a mano sostituisce il blocco Artista/Opera/Epoca/
// Dimensioni/Condizioni (Garanzia e Spedizione restano sempre); una
// condizione scritta a mano sostituisce solo "BUONE (COME DA FOTO)".
export type TestoPortale = { condizione?: string | null; descrizione?: string | null };

export function buildBodyHtml(sku: SkuPerShopify, testo?: TestoPortale): string {
  const l = numero(sku.larghezza);
  const a = numero(sku.altezza);
  const anno = annoSenzaCirca(sku.anno);
  const coda = `<br><br><b>Garanzia: </b>${TESTO_GARANZIA}` + `<br><br><b>Spedizione: </b>${TESTO_SPEDIZIONE}`;
  const descrizione = testo?.descrizione?.trim();
  if (descrizione) {
    return descrizione.split(/\r?\n/).map((r) => escapeHtml(r.trim())).filter((r) => r !== "").join("<br>") + coda;
  }
  const righe: string[] = [
    `<b>Artista: </b>${escapeHtml(pulisci(sku.artista))}`,
    `<b>Opera: </b>${escapeHtml(pulisci(sku.opera))}`,
  ];
  if (anno) righe.push(`<b>Epoca: </b>circa ${escapeHtml(anno)}`);
  if (l && a) righe.push(`<b>Dimensioni: </b>circa ${formatMisura(l)}x${formatMisura(a)} cm`);
  const condizione = testo?.condizione?.trim() ? escapeHtml(pulisci(testo.condizione)) : TESTO_CONDIZIONI;
  righe.push(`<b>Condizioni: </b>${condizione}${eTela(sku.supporto) ? " LINEN BACKED" : ""}`);
  return righe.join("<br>") + coda;
}

// Testo delle foto: autore e titolo (prima era il codice sku).
export function altFoto(sku: SkuPerShopify): string {
  return [pulisci(sku.artista), pulisci(sku.opera)].filter(Boolean).join(" - ") || sku.skuCode;
}

function misuraFiltro(latoLungo: number): string {
  if (latoLungo <= 70) return "Fino a 70 cm";
  if (latoLungo <= 100) return "71-100 cm";
  if (latoLungo <= 140) return "101-140 cm";
  return "Oltre 140 cm";
}

// Fascia di anni dal primo anno scritto ("circa 1950", "1980-1990").
function epocaFiltro(anno: string | null): string {
  const trovato = (anno ?? "").match(/(18|19|20)\d{2}/);
  if (!trovato) return "";
  const n = Number(trovato[0]);
  if (n < 1950) return "Prima del 1950";
  if (n < 1980) return "1950-1979";
  if (n < 2000) return "1980-1999";
  return "Dal 2000";
}

// Identificativo della voce su Shopify: "Cibo e bevande" -> "cibo-e-bevande".
const handleTema = (nome: string) => nome.toLowerCase().replace(/[^a-z0-9]+/g, "-");

// Valori dei campi filtro, nello stesso ordine di COLONNE_CAMPI_FILTRI.
export function campiFiltri(sku: SkuPerShopify): string[] {
  const l = numero(sku.larghezza);
  const a = numero(sku.altezza);
  const temi = FAMIGLIE.filter((f) => (sku.tagTematici ?? []).some((t) => pulisci(t).toLowerCase() === f.toLowerCase()));
  return [
    pulisci(sku.artista).toUpperCase(),
    temi.map(handleTema).join("; "),
    l && a ? misuraFiltro(Math.max(l, a)) : "",
    epocaFiltro(sku.anno),
    l && a ? (l > a ? "Orizzontale" : "Verticale") : "",
    eTela(sku.supporto) ? "Telato" : "",
  ];
}

export function buildTag(sku: SkuPerShopify): string {
  const l = numero(sku.larghezza);
  const a = numero(sku.altezza);
  const tag: string[] = [];
  const anno = annoSenzaCirca(sku.anno);
  if (anno) tag.push(`Anno:${anno}`);
  tag.push(`Artista:${pulisci(sku.artista)}`);
  if (l && a) {
    tag.push(`Dim:${formatMisura(l)}x${formatMisura(a)}`);
    tag.push(Math.max(l, a) > 100 ? "Formato: Grande" : "Formato: Medio-piccolo");
    if (eTela(sku.supporto)) tag.push("LINEN BACKED");
    tag.push(l > a ? "HORIZONTAL" : "VERTICAL");
  } else if (eTela(sku.supporto)) {
    tag.push("LINEN BACKED");
  }
  for (const t of sku.tagTematici ?? []) tag.push(pulisci(t));
  // Virgola nei tag spezzerebbe il tag in due.
  return tag.map((t) => t.replace(/,/g, " ")).join(", ");
}

function escapiCsv(v: string): string {
  if (v.includes(",") || v.includes('"') || v.includes("\n") || v.includes("\r")) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

// prezzo = prezzo Shopify gia' risolto (campo dello sku, altrimenti regola:
// vedi prezzoPerPortale in esposizione.ts).
export type RigaShopifyInput = { sku: SkuPerShopify; quantita: number; foto: string[]; testo?: TestoPortale; prezzo: number | null };

// Restituisce le righe CSV di UN prodotto (prima riga + una per ogni foto
// successiva). Chi chiama ha gia' verificato prezzo e foto.
export function generaRigheProdotto({ sku, quantita, foto, testo, prezzo }: RigaShopifyInput): string[][] {
  const handle = handleShopify(sku.skuCode);
  const riga = (): string[] => new Array(SHOPIFY_HEADER.length).fill("");
  const col = (nome: (typeof SHOPIFY_HEADER)[number]) => SHOPIFY_HEADER.indexOf(nome);

  return foto.map((url, i) => {
    const r = riga();
    r[col("Handle")] = handle;
    r[col("Image Src")] = url;
    r[col("Image Position")] = String(i + 1);
    r[col("Image Alt Text")] = altFoto(sku);
    if (i === 0) {
      r[col("Title")] = buildTitolo(sku);
      r[col("Body (HTML)")] = buildBodyHtml(sku, testo);
      r[col("Vendor")] = SHOPIFY_VENDOR;
      r[col("Product Category")] = SHOPIFY_CATEGORIA;
      campiFiltri(sku).forEach((v, n) => {
        r[col(COLONNE_CAMPI_FILTRI[n])] = v;
      });
      r[col("Type")] = SHOPIFY_TIPO;
      r[col("Tags")] = buildTag(sku);
      r[col("Published")] = "TRUE";
      r[col("Option1 Name")] = "Title";
      r[col("Option1 Value")] = "Default Title";
      r[col("Variant SKU")] = sku.skuCode;
      r[col("Variant Grams")] = "0";
      r[col("Variant Inventory Tracker")] = "shopify";
      r[col("Variant Inventory Qty")] = String(quantita);
      r[col("Variant Inventory Policy")] = "deny";
      r[col("Variant Fulfillment Service")] = "manual";
      r[col("Variant Price")] = prezzo === null ? "" : prezzo.toFixed(2);
      r[col("Variant Requires Shipping")] = "TRUE";
      r[col("Variant Taxable")] = "TRUE";
      r[col("Gift Card")] = "FALSE";
      r[col("Variant Weight Unit")] = "kg";
      r[col("Status")] = "active";
    }
    return r;
  });
}

export function motivoScarto(prezzo: number | null, numeroFoto: number): MotivoScartoShopify | null {
  if (prezzo === null) return "prezzo_ebay_mancante";
  if (numeroFoto === 0) return "zero_foto";
  return null;
}

// --- File per i prodotti GIA' su Shopify (import con "Sovrascrivi") ------------
// Shopify cambia TUTTE le colonne presenti nel file (anche se la cella e' vuota
// per quella riga): per questo i file sono separati e contengono solo le
// colonne che servono a ogni tipo di modifica. Provato su un prodotto vero
// (2026-10-27): un file con 11 colonne ha cambiato solo le scorte.
//  - AGGIORNAMENTI: pezzi, prezzo, stato attivo (modifiche, esauriti, riattivazioni)
//  - TESTI: solo il testo (descrizione / condizione) - DA PROVARE su un prodotto vero
//  - ARCHIVIATI: solo lo stato "archived" - DA PROVARE su un prodotto vero
// Handle e Title sono SEMPRE quelli veri del prodotto (registrati da "Allinea"):
// Shopify vuole il titolo anche in sovrascrittura e un handle diverso creerebbe
// un prodotto nuovo e vuoto.
export type PerAggiornamento = { handle: string; titolo: string; skuCode: string };

export const COLONNE_AGGIORNAMENTI = [
  "Handle", "Title", "Option1 Name", "Option1 Value", "Variant SKU", "Variant Inventory Tracker",
  "Variant Inventory Qty", "Variant Inventory Policy", "Variant Fulfillment Service", "Variant Price", "Status",
] as const;
// Shopify rifiuta un file con la sola descrizione ("l'input delle opzioni e' obbligatorio quando si
// aggiornano le varianti"): servono Option1 Name/Value e Variant SKU, come per ARCHIVIATI (2026-10-28).
export const COLONNE_TESTI = ["Handle", "Title", "Option1 Name", "Option1 Value", "Variant SKU", "Body (HTML)"] as const;
export const COLONNE_ARCHIVIATI = ["Handle", "Title", "Option1 Name", "Option1 Value", "Variant SKU", "Status"] as const;

export type AggiornamentoShopify = PerAggiornamento & { azione: "modifica" | "esaurito" | "riattiva"; pezzi: number; prezzo: number };
export type TestoShopify = PerAggiornamento & { sku: SkuPerShopify; testo: TestoPortale };

function csv(intestazione: readonly string[], righe: string[][]): string {
  // UTF-8 puro, senza BOM.
  return [intestazione.map(escapiCsv).join(","), ...righe.map((r) => r.map(escapiCsv).join(","))].join("\r\n") + "\r\n";
}

export function generaCsvNuovi(prodotti: RigaShopifyInput[]): string {
  return csv(SHOPIFY_HEADER, prodotti.flatMap((p) => generaRigheProdotto(p)));
}

export function generaCsvAggiornamenti(agg: AggiornamentoShopify[]): string {
  return csv(
    COLONNE_AGGIORNAMENTI,
    agg.map((a) => [
      a.handle, a.titolo, "Title", "Default Title", a.skuCode, "shopify",
      String(a.azione === "esaurito" ? 0 : a.pezzi), "deny", "manual", a.prezzo.toFixed(2), "active",
    ])
  );
}

export function generaCsvTesti(testi: TestoShopify[]): string {
  return csv(COLONNE_TESTI, testi.map((t) => [t.handle, t.titolo, "Title", "Default Title", t.skuCode, buildBodyHtml(t.sku, t.testo)]));
}

export function generaCsvArchiviati(arch: PerAggiornamento[]): string {
  return csv(COLONNE_ARCHIVIATI, arch.map((a) => [a.handle, a.titolo, "Title", "Default Title", a.skuCode, "archived"]));
}

// --- FILTRI: campi del sito per i prodotti gia' su Shopify ---------------------
// Cambia solo categoria e campi dei filtri: tag, prezzo, pezzi, testi e foto
// restano come sono su Shopify (i tag aggiunti a mano non si perdono).
export const COLONNE_FILTRI = [
  "Handle", "Title", "Option1 Name", "Option1 Value", "Variant SKU", "Product Category",
  ...COLONNE_CAMPI_FILTRI,
] as const;
export type FiltriShopify = PerAggiornamento & { sku: SkuPerShopify };

export function generaCsvFiltri(righe: FiltriShopify[]): string {
  return csv(
    COLONNE_FILTRI,
    righe.map((f) => [f.handle, f.titolo, "Title", "Default Title", f.skuCode, SHOPIFY_CATEGORIA, ...campiFiltri(f.sku)])
  );
}

export function nomeFileFiltriShopify(marca: string): string {
  return `shopify_FILTRI-SITO_[SOLO-SOVRASCRIVI]_${marca}.csv`;
}

// Nomi dei file e spunte da usare nell'importazione di Shopify.
export type TipoFileShopify = "NUOVI" | "AGGIORNAMENTI" | "TESTI" | "ARCHIVIATI";
export const NUMERO_FILE_SHOPIFY: Record<TipoFileShopify, number> = { NUOVI: 1, AGGIORNAMENTI: 2, TESTI: 3, ARCHIVIATI: 4 };
export const SPUNTE_SHOPIFY: Record<TipoFileShopify, { sovrascrivi: boolean; pubblica: boolean; sigla: string }> = {
  NUOVI: { sovrascrivi: true, pubblica: true, sigla: "SOVRASCRIVI+PUBBLICA" },
  AGGIORNAMENTI: { sovrascrivi: true, pubblica: false, sigla: "SOLO-SOVRASCRIVI" },
  TESTI: { sovrascrivi: true, pubblica: false, sigla: "SOLO-SOVRASCRIVI" },
  ARCHIVIATI: { sovrascrivi: true, pubblica: false, sigla: "SOLO-SOVRASCRIVI" },
};

export function nomeFileShopify(tipo: TipoFileShopify, marca: string): string {
  return `shopify_${NUMERO_FILE_SHOPIFY[tipo]}-${tipo}_[${SPUNTE_SHOPIFY[tipo].sigla}]_${marca}.csv`;
}
