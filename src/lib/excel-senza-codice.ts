// Righe dell'Excel senza SKU (2026-12-29). Funzioni pure, nessun DB.
// - riga identica (artista, opera, misure, supporto) a uno sku di BATCH: e' quello sku;
// - riga mai vista: sku nuovo con codice Z-NNNNN;
// - piu' sku possibili, o due righe identiche nello stesso foglio: decide l'utente.
import { formattaCodice, numeroDaCodice, primoNumeroLibero, type BloccoPrenotato } from "./codici-sku";
import type { RigaGrezza, RigaSenzaCodice } from "./excel-import";

export type SkuDaConfrontare = {
  skuCode: string;
  artista: string;
  opera: string;
  larghezza: string | null;
  altezza: string | null;
  supporto: string | null;
  valoriExcel: unknown;
};

export type AssegnazioneRiga = {
  chiave: string; // `${foglio}:${numeroRiga}`
  foglio: RigaGrezza["foglio"];
  numeroRiga: number;
  artista: string;
  opera: string;
  quantita: number;
  stato: "nuovo" | "riconosciuto" | "da_decidere" | "saltato";
  skuCode: string | null;
  candidati: string[]; // sku di BATCH identici alla riga
};

export type DecisioniRighe = Record<string, string>; // "salta" | "nuovo" | codice sku

function testo(t: unknown): string {
  return String(t ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function misura(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(1) : "";
}

function impronta(a: unknown, o: unknown, l: unknown, h: unknown, s: unknown): string {
  return [testo(a), testo(o), misura(l), misura(h), testo(s)].join("|");
}

export function assegnaCodici(
  righe: RigaGrezza[],
  senzaCodice: RigaSenzaCodice[],
  esistenti: SkuDaConfrontare[],
  blocchi: BloccoPrenotato[],
  decisioni: DecisioniRighe = {}
): { assegnazioni: AssegnazioneRiga[]; righe: RigaGrezza[] } {
  // Si confronta sia con i dati di BATCH sia con l'ultima scrittura letta da Excel
  // (un titolo corretto in BATCH resta riconoscibile).
  const perImpronta = new Map<string, Set<string>>();
  const aggiungi = (k: string, code: string) => perImpronta.set(k, (perImpronta.get(k) ?? new Set()).add(code));
  for (const s of esistenti) {
    aggiungi(impronta(s.artista, s.opera, s.larghezza, s.altezza, s.supporto), s.skuCode);
    const v = (s.valoriExcel ?? {}) as Record<string, string>;
    if (v.artista && v.opera) aggiungi(impronta(v.artista, v.opera, v.larghezza, v.altezza, v.supporto), s.skuCode);
  }

  // Vale anche una riga dello stesso file che il codice ce l'ha gia' (es. FP compilata, CV no).
  for (const r of righe) aggiungi(impronta(r.artista, r.opera, r.larghezza, r.altezza, r.supporto), r.skuCode);

  const occupati = new Set(righe.map((r) => `${r.foglio}:${r.skuCode}`));
  const chiaveRiga = (r: RigaSenzaCodice) => impronta(r.artista, r.opera, r.larghezza, r.altezza, r.supporto);
  const gemelle = new Map<string, number>();
  for (const r of senzaCodice) {
    const k = `${r.foglio}:${chiaveRiga(r)}`;
    gemelle.set(k, (gemelle.get(k) ?? 0) + 1);
  }

  let massimo = 0;
  for (const c of [...esistenti.map((s) => s.skuCode), ...righe.map((r) => r.skuCode)]) massimo = Math.max(massimo, numeroDaCodice(c) ?? 0);
  // Stesso poster nuovo su FP e su CV = un solo sku.
  const nuoviPerImpronta = new Map<string, { code: string; fogli: Set<string> }[]>();
  function codiceNuovo(k: string, foglio: string): string {
    const lista = nuoviPerImpronta.get(k) ?? [];
    let voce = lista.find((v) => !v.fogli.has(foglio));
    if (!voce) {
      massimo = primoNumeroLibero(massimo, blocchi);
      voce = { code: formattaCodice(massimo), fogli: new Set() };
      nuoviPerImpronta.set(k, [...lista, voce]);
    }
    voce.fogli.add(foglio);
    return voce.code;
  }

  const assegnazioni: AssegnazioneRiga[] = senzaCodice.map((r) => ({
    chiave: `${r.foglio}:${r.numeroRiga}`,
    foglio: r.foglio,
    numeroRiga: r.numeroRiga,
    artista: r.artista!,
    opera: r.opera!,
    quantita: r.quantita,
    stato: "da_decidere",
    skuCode: null,
    candidati: [],
  }));

  const dopo: number[] = [];
  senzaCodice.forEach((r, i) => {
    const a = assegnazioni[i];
    const k = chiaveRiga(r);
    const tutti = [...(perImpronta.get(k) ?? [])].sort();
    a.candidati = tutti.filter((c) => !occupati.has(`${r.foglio}:${c}`));
    const scelta = decisioni[a.chiave];
    const gemella = (gemelle.get(`${r.foglio}:${k}`) ?? 0) > 1;
    const riconosci = (code: string) => {
      a.stato = "riconosciuto";
      a.skuCode = code;
      occupati.add(`${r.foglio}:${code}`);
    };
    if (scelta && a.candidati.includes(scelta)) riconosci(scelta);
    else if (scelta === "nuovo") dopo.push(i);
    else if (tutti.length === 0 && !gemella) {
      // Anche le righe saltate consumano il numero: i codici mostrati non cambiano.
      const code = codiceNuovo(k, r.foglio);
      a.stato = scelta === "salta" ? "saltato" : "nuovo";
      a.skuCode = scelta === "salta" ? null : code;
    } else if (scelta === "salta") a.stato = "saltato";
    else if (tutti.length === 1 && a.candidati.length === 1 && !gemella) riconosci(a.candidati[0]);
  });
  for (const i of dopo) {
    const r = senzaCodice[i];
    assegnazioni[i].stato = "nuovo";
    assegnazioni[i].skuCode = codiceNuovo(chiaveRiga(r), r.foglio);
  }

  const completate = senzaCodice.flatMap((r, i) => {
    const code = assegnazioni[i].skuCode;
    return code ? [{ ...r, skuCode: code }] : [];
  });
  return { assegnazioni, righe: [...righe, ...completate] };
}
