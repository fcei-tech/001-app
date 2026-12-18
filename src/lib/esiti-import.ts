// Lettura dei file di esiti dei lotti Catawiki (2026-12-16). Funzioni pure: nessun
// accesso al database. Due formati, riconosciuti dalle intestazioni:
//  - "esiti": il file compilato da Claude dopo la lettura del portale
//    (colonne: sku, stato, numero_lotto, prezzo; stato = in_asta | venduto |
//    non_venduto | scaduto | annullato);
//  - "ordini": l'export "Ordini" scaricato dall'area venditore Catawiki (CSV o Excel).
// Il file esiti e' un normale CSV: si puo' passare a chi non ha Claude.
import * as XLSX from "xlsx";
import { leggiCsv } from "@/lib/csv";

export type EsitoLotto = "in_asta" | "venduto" | "non_venduto" | "scaduto" | "annullato";

export const ESITI_VALIDI: EsitoLotto[] = ["in_asta", "venduto", "non_venduto", "scaduto", "annullato"];

export const ETICHETTE_ESITO: Record<EsitoLotto, string> = {
  in_asta: "In asta",
  venduto: "Venduto",
  non_venduto: "Non venduto",
  scaduto: "Scaduto",
  annullato: "Annullato",
};

export type RigaEsito = {
  // Numero di riga nel file (1 = prima riga dopo l'intestazione), per i messaggi.
  riga: number;
  sku: string | null;
  numeroLotto: string | null;
  titolo: string | null;
  stato: EsitoLotto;
  prezzo: number | null;
  // Data di vendita/chiusura asta, "AAAA-MM-GGTHH:MM:SS" (ora locale), se il file la riporta.
  data: string | null;
};

export type LetturaEsiti =
  | { ok: true; formato: "esiti" | "ordini"; righe: RigaEsito[]; scartate: number }
  | { ok: false; errore: string };

// Minuscolo, senza accenti, solo lettere e cifre: "Offerta più alta" -> "offertapiualta".
function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function pulisci(v: unknown): string {
  return v === null || v === undefined ? "" : String(v).trim();
}

// "1.234,50", "1234.5", "€ 70" -> numero; non leggibile -> null.
export function leggiNumeroTollerante(v: string): number | null {
  let t = v.replace(/[^0-9,.\-]/g, "");
  if (!t) return null;
  if (t.includes(",") && t.includes(".")) {
    // l'ultimo separatore e' il decimale
    t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (t.includes(",")) {
    t = t.replace(",", ".");
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// Numero lotto: solo cifre (9 nel caso normale). Si tiene come testo, mai come numero.
function leggiNumeroLotto(v: string): string | null {
  const t = v.replace(/\s/g, "");
  return /^\d{5,}$/.test(t) ? t : null;
}

function leggiStatoEsiti(v: string): EsitoLotto | null {
  const t = norm(v);
  if (t === "inasta" || t === "live" || t === "vivo") return "in_asta";
  if (t === "venduto" || t === "venduti") return "venduto";
  if (t === "nonvenduto" || t === "invenduto") return "non_venduto";
  if (t === "scaduto") return "scaduto";
  if (t === "annullato" || t === "cancellato") return "annullato";
  return null;
}

// "2026-10-02 14:01:00", "2026/10/02", "02/10/2026 14:01": data (ora facoltativa) -> "AAAA-MM-GGTHH:MM:SS"; altrimenti null.
// Senza ora vale fine giornata: un'uscita registrata il giorno stesso dell'asta non chiude la vendita.
export function leggiData(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  const due = (n: string) => n.padStart(2, "0");
  let a: string, m: string, g: string, rest: string;
  let x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](.*))?$/.exec(t);
  if (x) [, a, m, g, rest = ""] = x as unknown as string[];
  else {
    x = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})(?:[ T](.*))?$/.exec(t);
    if (!x) return null;
    [, g, m, a, rest = ""] = x as unknown as string[];
  }
  const o = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(rest ?? "");
  const mese = Number(m);
  const giorno = Number(g);
  if (mese < 1 || mese > 12 || giorno < 1 || giorno > 31) return null;
  return `${a}-${due(m)}-${due(g)}T${o ? `${due(o[1])}:${o[2]}:${o[3] ?? "00"}` : "23:59:59"}`;
}

function rilevaDelimitatore(testo: string): "," | ";" {
  const prima = testo.replace(/^﻿/, "").split(/\r?\n/, 1)[0] ?? "";
  return (prima.match(/;/g)?.length ?? 0) > (prima.match(/,/g)?.length ?? 0) ? ";" : ",";
}

// Legge CSV (testo) o Excel (byte) in una matrice di celle testo.
function matriceDaFile(nome: string, byte: Uint8Array): string[][] {
  const eExcel = /\.(xlsx|xls)$/i.test(nome);
  if (eExcel) {
    const wb = XLSX.read(byte, { type: "array", cellDates: true });
    const foglio = wb.Sheets[wb.SheetNames[0]];
    if (!foglio) return [];
    // dateNF: le date arrivano sempre come "AAAA-MM-GG HH:MM:SS", mai nel formato americano della cella.
    const righe = XLSX.utils.sheet_to_json<unknown[]>(foglio, { header: 1, raw: false, defval: "", dateNF: "yyyy-mm-dd hh:mm:ss" });
    return righe.map((r) => r.map((c) => pulisci(c)));
  }
  const testo = new TextDecoder("utf-8").decode(byte);
  return leggiCsv(testo, rilevaDelimitatore(testo)).map((r) => r.map((c) => c.trim()));
}

function colonna(intestazioni: string[], ...scelte: ((n: string) => boolean)[]): number {
  for (const ok of scelte) {
    const i = intestazioni.findIndex(ok);
    if (i >= 0) return i;
  }
  return -1;
}

export function leggiFileEsiti(nomeFile: string, byte: Uint8Array): LetturaEsiti {
  let m: string[][];
  try {
    m = matriceDaFile(nomeFile, byte);
  } catch {
    return { ok: false, errore: "Non riesco a leggere il file. Serve un CSV o un Excel." };
  }
  if (m.length < 2) return { ok: false, errore: "Il file e' vuoto o ha solo l'intestazione." };
  const h = m[0].map(norm);
  const corpo = m.slice(1);

  // --- Formato "esiti" (file compilato da Claude) ---
  const iSku = h.indexOf("sku");
  const iStato = colonna(h, (n) => n === "stato" || n === "esito");
  if (iSku >= 0 && iStato >= 0) {
    const iLotto = colonna(h, (n) => n === "numerolotto" || n === "lotto" || n === "numerooggetto" || n === "idlotto");
    const iPrezzo = colonna(h, (n) => n === "prezzo" || n === "importo");
    const iTitolo = colonna(h, (n) => n === "titolo" || n === "nome");
    const iData = colonna(h, (n) => n === "data" || n === "datavendita" || n === "datachiusura");
    const righe: RigaEsito[] = [];
    let scartate = 0;
    corpo.forEach((r, i) => {
      const stato = leggiStatoEsiti(pulisci(r[iStato]));
      const sku = pulisci(r[iSku]);
      const numeroLotto = iLotto >= 0 ? leggiNumeroLotto(pulisci(r[iLotto])) : null;
      if (!stato || (!sku && !numeroLotto)) {
        if (r.some((c) => c !== "")) scartate += 1;
        return;
      }
      righe.push({
        riga: i + 1,
        sku: sku ? sku.toUpperCase() : null,
        numeroLotto,
        titolo: iTitolo >= 0 ? pulisci(r[iTitolo]) || null : null,
        stato,
        prezzo: iPrezzo >= 0 ? leggiNumeroTollerante(pulisci(r[iPrezzo])) : null,
        data: iData >= 0 ? leggiData(pulisci(r[iData])) : null,
      });
    });
    return { ok: true, formato: "esiti", righe, scartate };
  }

  // --- Formato "ordini" (export Catawiki) ---
  const iLotto = colonna(
    h,
    (n) => n.includes("idlotto"),
    (n) => n.includes("numerodioggett") || n.includes("numerooggett") || n.includes("numerodelloggett"),
    (n) => n.includes("lotnumber") || n.includes("lotid") || n.includes("objectnumber")
  );
  const iEtichetta = colonna(h, (n) => n.includes("etichetta") && !n.includes("colore"), (n) => n.includes("referencenumber"));
  const iTitolo = colonna(h, (n) => n.includes("nomedelloggetto") || n.includes("nomeoggetto"), (n) => n.includes("titolo") || n.includes("objectname"));
  const iPagamento = colonna(h, (n) => n.includes("statodelpagamento") || n.includes("paymentstatus"));
  const iOrdine = colonna(h, (n) => n.includes("statodellordine") || n.includes("orderstatus"));
  const iMotivi = colonna(h, (n) => n.includes("motividellannullamento") || n.includes("annullament") || n.includes("cancellation"));
  const iPrezzo = colonna(h, (n) => n.includes("offertapiualta") || n.includes("offertapiu") || n.includes("highestbid"));
  // Data di vendita = fine dell'asta ("Data di termine dell'asta").
  const iData = colonna(h, (n) => n.includes("dataditermine"), (n) => n.includes("auctionenddate") || n.includes("enddate"));
  if (iLotto < 0 && iEtichetta < 0) {
    return {
      ok: false,
      errore:
        "Non riconosco il file. Serve il file degli esiti (colonne sku e stato) oppure l'export Ordini di Catawiki.",
    };
  }
  const righe: RigaEsito[] = [];
  let scartate = 0;
  corpo.forEach((r, i) => {
    const numeroLotto = iLotto >= 0 ? leggiNumeroLotto(pulisci(r[iLotto])) : null;
    const etichetta = iEtichetta >= 0 ? pulisci(r[iEtichetta]) : "";
    if (!numeroLotto && !etichetta) {
      if (r.some((c) => c !== "")) scartate += 1;
      return;
    }
    const pagamento = norm(iPagamento >= 0 ? pulisci(r[iPagamento]) : "");
    const ordine = norm(iOrdine >= 0 ? pulisci(r[iOrdine]) : "");
    const motivi = iMotivi >= 0 ? pulisci(r[iMotivi]) : "";
    // Annullato, non pagato o pagamento scaduto = invenduto (il pezzo rientra, decisione 2026-12-14).
    const nonVenduto =
      motivi !== "" ||
      ordine.includes("annull") ||
      pagamento.includes("nonpagat") ||
      pagamento.includes("scadut") ||
      pagamento.includes("annull");
    righe.push({
      riga: i + 1,
      sku: etichetta ? etichetta.toUpperCase() : null,
      numeroLotto,
      titolo: iTitolo >= 0 ? pulisci(r[iTitolo]) || null : null,
      stato: nonVenduto ? "non_venduto" : "venduto",
      prezzo: iPrezzo >= 0 ? leggiNumeroTollerante(pulisci(r[iPrezzo])) : null,
      data: iData >= 0 ? leggiData(pulisci(r[iData])) : null,
    });
  });
  return { ok: true, formato: "ordini", righe, scartate };
}
