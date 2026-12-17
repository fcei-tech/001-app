// Strategia Catawiki (2026-12-17). Modulo puro: nessun database, usabile anche nei
// componenti client. Tutti i numeri sono impostazioni modificabili dall'app (menu ⋯ di
// Catawiki > "Impostazioni strategia"): cambiando un valore cambia la PROSSIMA proposta,
// i batch gia' fatti non si toccano.
//
// Regole fissate il 2026-12-17:
//  - sku con riserva vuota o sotto la soglia (100): riserva portata a 100 + spedizione gratuita
//  - sku con riserva pari o sopra la soglia: spedizione standard
//  - carico ogni 2 settimane; sku per settimana = sku liberi / finestra, con tetto 40
//  - finestra di vendita: 8 settimane, poi lo sku invenduto torna libero
// CAMBIO DI ROTTA rispetto a 06_spec_catawiki: riserva vuota non e' piu' "50% della stima"
// ma 100 con spedizione gratuita.

export type StrategiaCatawiki = {
  frequenzaSettimane: number; // ogni quante settimane si carica (1-4)
  tettoSkuSettimana: number; // massimo di sku per settimana
  finestraSettimane: number; // durata di una finestra di vendita
  sogliaRiserva: number; // sotto questa riserva: riserva portata alla soglia + spedizione gratuita
  spedizioneGratuita: string; // codice profilo spedizione gruppo "gratuita"
  spedizioneStandard: string; // codice profilo spedizione gruppo "standard"
};

export const STRATEGIA_STANDARD: StrategiaCatawiki = {
  frequenzaSettimane: 2,
  tettoSkuSettimana: 40,
  finestraSettimane: 8,
  sogliaRiserva: 100,
  spedizioneGratuita: "1531586",
  spedizioneStandard: "1531591",
};

export const CHIAVE_STRATEGIA_CATAWIKI = "strategia_catawiki";

function intIn(v: unknown, min: number, max: number, def: number): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : def;
}

function codice(v: unknown, def: string): string {
  return typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, 40) : def;
}

export function normalizzaStrategia(valore: unknown): StrategiaCatawiki {
  const v = (valore && typeof valore === "object" ? valore : {}) as Record<string, unknown>;
  return {
    frequenzaSettimane: intIn(v.frequenzaSettimane, 1, 4, STRATEGIA_STANDARD.frequenzaSettimane),
    tettoSkuSettimana: intIn(v.tettoSkuSettimana, 1, 500, STRATEGIA_STANDARD.tettoSkuSettimana),
    finestraSettimane: intIn(v.finestraSettimane, 1, 52, STRATEGIA_STANDARD.finestraSettimane),
    sogliaRiserva: intIn(v.sogliaRiserva, 0, 100000, STRATEGIA_STANDARD.sogliaRiserva),
    spedizioneGratuita: codice(v.spedizioneGratuita, STRATEGIA_STANDARD.spedizioneGratuita),
    spedizioneStandard: codice(v.spedizioneStandard, STRATEGIA_STANDARD.spedizioneStandard),
  };
}

// Quanti sku mettere nel prossimo carico: sku liberi / finestra x frequenza, con il tetto
// settimanale x frequenza. Mai piu' dei liberi; almeno 1 se ce ne e' uno.
export function dimensioneCarico(liberi: number, s: StrategiaCatawiki): number {
  if (liberi <= 0) return 0;
  const teorico = Math.ceil((liberi / s.finestraSettimane) * s.frequenzaSettimane);
  const tetto = s.tettoSkuSettimana * s.frequenzaSettimane;
  return Math.max(1, Math.min(teorico, tetto, liberi));
}

// Gruppo di uno sku in base alla sua riserva Catawiki a Magazzino.
export function gruppoSku(riserva: number | null, s: StrategiaCatawiki): "gratuita" | "standard" {
  return riserva !== null && Number.isFinite(riserva) && riserva >= s.sogliaRiserva ? "standard" : "gratuita";
}
