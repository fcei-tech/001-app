// Strategia Catawiki (2026-12-17, riscritta il 2026-12-21 con le tre modalita'). Modulo puro: nessun
// database, usabile anche nei componenti client. Tutti i numeri sono impostazioni modificabili dall'app
// (menu ⋯ di Catawiki > "Impostazioni strategia"): cambiando un valore cambia la PROSSIMA proposta,
// i batch gia' fatti non si toccano.
//
// Tre modalita' di creazione batch Catawiki (decise il 2026-12-21):
//  1. Manuale  - il "Nuovo batch" di sempre, con il selettore di sku (non cambia).
//  2. Massiva  - tutto il magazzino disponibile in un colpo, una volta al mese. Un lotto per sku.
//                Entra lo sku con piu' di 2 pezzi liberi, anche se ha gia' un lotto in coda; i "no res" vanno nella bozza senza riserva.
//  3. Adattiva - carico ogni 2 settimane sulla base della coda: riempie i posti liberi in quest'ordine:
//                alto valore (quota), campioni, riserva 200-499, corsia di prova, resto del magazzino.
//                Mai lo stesso sku due volte, mai uno sku gia' in coda (salvo i campioni, max 2 lotti).
//  In tutte: gruppo "gratuita" (riserva sotto 100: portata a 100 + spedizione gratuita), "standard"
//  (riserva da 100 in su) e "senza riserva" (sku col tag "no res", spedizione standard).
//
// CAMBIO DI ROTTA rispetto al 2026-12-17: la "finestra di vendita 8 settimane" e' sostituita dal riposo
// minimo di 21 giorni fra due chiusure dello stesso sku + dalla coda letta prima di ogni invio.

export type StrategiaCatawiki = {
  frequenzaSettimane: number; // ogni quante settimane si carica (1-4)
  partenzaSettimana: number; // lotti a settimana a cui puntare (tutto da testare)
  tettoSkuSettimana: number; // tetto di lotti a settimana, senza riserva compresi
  quotaAltoValore: number; // lotti ad alto valore per ogni invio
  sogliaAltoValore: number; // riserva da cui un lotto e' "alto valore"
  sogliaRiservaMedia: number; // riserva da cui un lotto e' "200-499"
  riposoGiorni: number; // giorni minimi fra la chiusura di un lotto e la chiusura del successivo dello stesso sku
  giorniAllaChiusura: number; // dopo quanti giorni dall'invio un lotto nuovo chiude (stima: 2,8 settimane)
  campioniMaxLotti: number; // lotti in parallelo per un campione
  campioneMinVendite: number; // vendite pagate per essere campione
  campioneMedianaMin: number; // prezzo mediano minimo (€) per essere campione
  senzaRiservaSettimana: number; // lotti senza riserva a settimana
  senzaRiservaMax: number; // massimo di lotti senza riserva a settimana
  provaSettimana: number; // lotti a settimana nella corsia di prova
  liberiMinimiMassiva: number; // pezzi liberi minimi per entrare nella massiva (3 = "piu' di 2")
  liberiMinimiAdattiva: number; // pezzi liberi minimi per entrare nella adattiva
  sogliaRiserva: number; // sotto questa riserva: riserva portata alla soglia + spedizione gratuita
  spedizioneGratuita: string; // codice profilo spedizione gruppo "gratuita"
  spedizioneStandard: string; // codice profilo spedizione gruppo "standard" e "senza riserva"
  tagSenzaRiserva: string; // tag di lavoro degli sku senza riserva
  tagProva: string; // tag di lavoro degli sku approvati per la corsia di prova
};

export const STRATEGIA_STANDARD: StrategiaCatawiki = {
  frequenzaSettimane: 2,
  partenzaSettimana: 35,
  tettoSkuSettimana: 45,
  quotaAltoValore: 6,
  sogliaAltoValore: 500,
  sogliaRiservaMedia: 200,
  riposoGiorni: 21,
  giorniAllaChiusura: 19,
  campioniMaxLotti: 2,
  campioneMinVendite: 3,
  campioneMedianaMin: 100,
  senzaRiservaSettimana: 6,
  senzaRiservaMax: 8,
  provaSettimana: 5,
  liberiMinimiMassiva: 3,
  liberiMinimiAdattiva: 1,
  sogliaRiserva: 100,
  spedizioneGratuita: "1531586",
  spedizioneStandard: "1556612",
  tagSenzaRiserva: "no res",
  tagProva: "prova",
};

const CODICE_STANDARD_OBSOLETO = "1531591";

export const CHIAVE_STRATEGIA_CATAWIKI = "strategia_catawiki";

function intIn(v: unknown, min: number, max: number, def: number): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : def;
}

function testo(v: unknown, def: string): string {
  return typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, 40) : def;
}

export function normalizzaStrategia(valore: unknown): StrategiaCatawiki {
  const v = (valore && typeof valore === "object" ? valore : {}) as Record<string, unknown>;
  const d = STRATEGIA_STANDARD;
  return {
    frequenzaSettimane: intIn(v.frequenzaSettimane, 1, 4, d.frequenzaSettimane),
    partenzaSettimana: intIn(v.partenzaSettimana, 1, 500, d.partenzaSettimana),
    tettoSkuSettimana: intIn(v.tettoSkuSettimana, 1, 500, d.tettoSkuSettimana),
    quotaAltoValore: intIn(v.quotaAltoValore, 0, 500, d.quotaAltoValore),
    sogliaAltoValore: intIn(v.sogliaAltoValore, 0, 100000, d.sogliaAltoValore),
    sogliaRiservaMedia: intIn(v.sogliaRiservaMedia, 0, 100000, d.sogliaRiservaMedia),
    riposoGiorni: intIn(v.riposoGiorni, 0, 365, d.riposoGiorni),
    giorniAllaChiusura: intIn(v.giorniAllaChiusura, 0, 90, d.giorniAllaChiusura),
    campioniMaxLotti: intIn(v.campioniMaxLotti, 1, 10, d.campioniMaxLotti),
    campioneMinVendite: intIn(v.campioneMinVendite, 1, 100, d.campioneMinVendite),
    campioneMedianaMin: intIn(v.campioneMedianaMin, 0, 100000, d.campioneMedianaMin),
    senzaRiservaSettimana: intIn(v.senzaRiservaSettimana, 0, 500, d.senzaRiservaSettimana),
    senzaRiservaMax: intIn(v.senzaRiservaMax, 0, 500, d.senzaRiservaMax),
    provaSettimana: intIn(v.provaSettimana, 0, 500, d.provaSettimana),
    liberiMinimiMassiva: intIn(v.liberiMinimiMassiva, 1, 100, d.liberiMinimiMassiva),
    liberiMinimiAdattiva: intIn(v.liberiMinimiAdattiva, 1, 100, d.liberiMinimiAdattiva),
    sogliaRiserva: intIn(v.sogliaRiserva, 0, 100000, d.sogliaRiserva),
    spedizioneGratuita: testo(v.spedizioneGratuita, d.spedizioneGratuita),
    // 1531591 e' il vecchio codice standard (obsoleto, 2026-12-22): resta salvato nelle impostazioni di chi le ha gia' aperte.
    spedizioneStandard: (() => {
      const c = testo(v.spedizioneStandard, d.spedizioneStandard);
      return c === CODICE_STANDARD_OBSOLETO ? d.spedizioneStandard : c;
    })(),
    tagSenzaRiserva: testo(v.tagSenzaRiserva, d.tagSenzaRiserva),
    tagProva: testo(v.tagProva, d.tagProva),
  };
}

// Gruppo di uno sku in base alla sua riserva Catawiki a Magazzino.
export function gruppoSku(riserva: number | null, s: StrategiaCatawiki): "gratuita" | "standard" {
  return riserva !== null && Number.isFinite(riserva) && riserva >= s.sogliaRiserva ? "standard" : "gratuita";
}

// ---------------------------------------------------------------------------------------------------
// Composizione del batch
// ---------------------------------------------------------------------------------------------------

export type CandidatoCatawiki = {
  id: number;
  codice: string;
  riserva: number | null;
  libero: number; // disponibile - impegnato
  inCoda: number; // lotti di questo sku gia' in coda (in asta o inviati senza esito)
  ultimo: Date | null; // ultimo invio a Catawiki (serve solo per l'ordine: prima i piu' fermi)
  ultimaChiusura: Date | null; // chiusura piu' recente di un lotto concluso di questo sku
  vendute: number; // vendite pagate su Catawiki
  mediana: number | null; // prezzo mediano delle vendite pagate
  senzaRiserva: boolean; // ha il tag "no res"
  prova: boolean; // ha il tag della corsia di prova
};

export type Fascia = "alto" | "campione" | "media" | "prova" | "resto" | "senzaRiserva";

export const ETICHETTE_FASCIA: Record<Fascia, string> = {
  alto: "alto valore",
  campione: "campioni",
  media: "riserva 200-499",
  prova: "corsia di prova",
  resto: "resto del magazzino",
  senzaRiserva: "senza riserva",
};

export function eCampione(c: CandidatoCatawiki, s: StrategiaCatawiki): boolean {
  return c.vendute >= s.campioneMinVendite && c.mediana !== null && c.mediana >= s.campioneMedianaMin;
}

function fasciaDi(c: CandidatoCatawiki, s: StrategiaCatawiki): Fascia {
  if (c.senzaRiserva) return "senzaRiserva";
  if (c.riserva !== null && c.riserva >= s.sogliaAltoValore) return "alto";
  if (eCampione(c, s)) return "campione";
  if (c.riserva !== null && c.riserva >= s.sogliaRiservaMedia) return "media";
  if (c.prova) return "prova";
  return "resto";
}

// Prima i mai inviati, poi i fermi da piu' tempo; a parita' per codice.
function perFermo(a: CandidatoCatawiki, b: CandidatoCatawiki): number {
  if (!a.ultimo && !b.ultimo) return a.codice.localeCompare(b.codice);
  if (!a.ultimo) return -1;
  if (!b.ultimo) return 1;
  return a.ultimo.getTime() - b.ultimo.getTime() || a.codice.localeCompare(b.codice);
}

export type Scelto = { c: CandidatoCatawiki; fascia: Fascia };

export type ComposizioneBatch = {
  modo: "massiva" | "adattiva";
  scelti: Scelto[];
  gratuita: Scelto[];
  standard: Scelto[];
  senzaRiserva: Scelto[];
  perFascia: Record<Fascia, number>;
  posti: number; // solo adattiva: posti da riempire
  coda: number; // solo adattiva: lotti gia' in coda o in bozza
};

function vuoto(): Record<Fascia, number> {
  return { alto: 0, campione: 0, media: 0, prova: 0, resto: 0, senzaRiserva: 0 };
}

function dividi(scelti: Scelto[], s: StrategiaCatawiki) {
  const gratuita = scelti.filter((x) => x.fascia !== "senzaRiserva" && gruppoSku(x.c.riserva, s) === "gratuita");
  const standard = scelti.filter((x) => x.fascia !== "senzaRiserva" && gruppoSku(x.c.riserva, s) === "standard");
  const senzaRiserva = scelti.filter((x) => x.fascia === "senzaRiserva");
  return { gratuita, standard, senzaRiserva };
}

function riepiloga(modo: "massiva" | "adattiva", scelti: Scelto[], s: StrategiaCatawiki, posti: number, coda: number): ComposizioneBatch {
  const perFascia = vuoto();
  for (const x of scelti) perFascia[x.fascia] += 1;
  return { modo, scelti, ...dividi(scelti, s), perFascia, posti, coda };
}

// MASSIVA: un lotto per sku, tutto il magazzino disponibile. Entra lo sku con almeno "liberiMinimiMassiva" pezzi
// liberi anche se ha gia' un lotto in coda (il libero e' gia' al netto dei lotti in coda). Gli sku col tag "no res"
// entrano anche loro, nella bozza "senza riserva" (spedizione standard, mai gratuita).
export function componiMassiva(candidati: CandidatoCatawiki[], s: StrategiaCatawiki): ComposizioneBatch {
  const scelti = candidati
    .filter((c) => c.libero >= s.liberiMinimiMassiva)
    .sort(perFermo)
    .map((c) => ({ c, fascia: fasciaDi(c, s) }));
  return riepiloga("massiva", scelti, s, scelti.length, 0);
}

// Quanti posti ha il prossimo invio della adattiva: obiettivo di lotti a settimana (mai sopra il tetto) per le
// settimane fra un invio e l'altro, meno quello che e' gia' in coda o in bozza.
export function postiAdattiva(codaTotale: number, s: StrategiaCatawiki): number {
  const aSettimana = Math.min(s.partenzaSettimana, s.tettoSkuSettimana);
  return Math.max(0, aSettimana * s.frequenzaSettimane - codaTotale);
}

// ADATTIVA: riempie i posti in quest'ordine: senza riserva (corsia dosata), alto valore (quota), campioni, riserva
// 200-499, corsia di prova (quota), resto. Se una fascia non ha abbastanza sku, i posti passano alla successiva; se il
// magazzino finisce il batch resta piu' corto (niente doppioni forzati). Mai lo stesso sku due volte; mai uno sku gia'
// in coda, salvo i campioni (fino a "campioniMaxLotti" lotti in parallelo). Riposo: l'ultimo lotto concluso di
// quello sku deve chiudere almeno "riposoGiorni" prima della chiusura del nuovo lotto (invio + giorniAllaChiusura).
export function componiAdattiva(
  candidati: CandidatoCatawiki[],
  s: StrategiaCatawiki,
  codaTotale: number,
  oggi: Date,
  postiForzati?: number
): ComposizioneBatch {
  const posti = postiForzati !== undefined ? Math.max(0, postiForzati) : postiAdattiva(codaTotale, s);
  const limiteChiusura = new Date(oggi.getTime() + (s.giorniAllaChiusura - s.riposoGiorni) * 86400000);
  const ammessi: Scelto[] = [];
  for (const c of candidati) {
    if (c.libero < s.liberiMinimiAdattiva) continue;
    const fascia = fasciaDi(c, s);
    const campione = fascia !== "senzaRiserva" && eCampione(c, s);
    if (c.inCoda > 0 && !(campione && c.inCoda < s.campioniMaxLotti)) continue;
    // Il riposo non vale per i campioni.
    if (!campione && c.ultimaChiusura && c.ultimaChiusura.getTime() > limiteChiusura.getTime()) continue;
    ammessi.push({ c, fascia });
  }
  const per = (f: Fascia) => ammessi.filter((x) => x.fascia === f).sort((a, b) => perFermo(a.c, b.c));
  const scelti: Scelto[] = [];
  let liberi = posti;
  const prendi = (f: Fascia, massimo: number) => {
    const n = Math.max(0, Math.min(massimo, liberi));
    const presi = per(f).slice(0, n);
    scelti.push(...presi);
    liberi -= presi.length;
  };
  prendi("senzaRiserva", Math.min(s.senzaRiservaSettimana, s.senzaRiservaMax) * s.frequenzaSettimane);
  prendi("alto", s.quotaAltoValore);
  prendi("campione", liberi);
  prendi("media", liberi);
  prendi("prova", s.provaSettimana * s.frequenzaSettimane);
  prendi("resto", liberi);
  return riepiloga("adattiva", scelti, s, posti, codaTotale);
}

// Riepilogo "vivo" per la finestra Impostazioni: solo conti sui numeri inseriti, nessuna previsione sulle vendite.
export function riepilogoStrategia(s: StrategiaCatawiki): string[] {
  const aSettimana = Math.min(s.partenzaSettimana, s.tettoSkuSettimana);
  const righe = [
    `A coda vuota ogni invio è di circa ${aSettimana * s.frequenzaSettimane} lotti; con lotti già in coda ne propongo meno, fino a riempire.`,
  ];
  if (s.partenzaSettimana > s.tettoSkuSettimana) righe.push(`La partenza (${s.partenzaSettimana}) supera il tetto (${s.tettoSkuSettimana}): vale il tetto.`);
  if (s.senzaRiservaSettimana > s.senzaRiservaMax) righe.push(`I senza riserva (${s.senzaRiservaSettimana}) superano il massimo (${s.senzaRiservaMax}): vale il massimo.`);
  return righe;
}
