// Pacchetto per Claude in Chrome (2026-12-28): annunci.csv + foto. Funzioni pure.
import { leggiCsv } from "@/lib/csv";

export const BLOCCO_MASSIMO = 10;
export const FOTO_MINIME = 5;
export const FOTO_MASSIME = 6;

const GARANZIA =
  "Come società professionale, garantiamo il pieno rispetto dei Diritti del Consumatore dell'Unione Europea (Direttiva 2011/83/UE).";
const SPEDIZIONE = "Spedizione Professionale in tubo rigido. Firmare con riserva in caso di danni visibili.";
const OFFERTE = "Le offerte sono ben accette.";

// Regola VeRO: davanti a ogni CAMPARI (non CAMPARINO) va "per".
export function regolaCampari(t: string): string {
  return t.replace(/(\bper\s+)?\bCAMPARI\b/gi, "per CAMPARI");
}

export type SkuSubito = {
  skuCode: string;
  artista: string;
  opera: string;
  larghezza: string | null;
  altezza: string | null;
  supporto: string | null;
  anno: string | null;
  condizione: string | null; // scritta a mano per Subito
  descrizione: string | null; // scritta a mano per Subito
};

// Massimo 50 caratteri, parole intere.
export function titoloSubito(s: Pick<SkuSubito, "artista" | "opera">): string {
  const parole = regolaCampari(`Poster vintage ${s.artista} ${s.opera}`).replace(/\s+/g, " ").trim().split(" ");
  let t = "";
  for (const p of parole) {
    const prova = t ? `${t} ${p}` : p;
    if (prova.length > 50) break;
    t = prova;
  }
  return t.replace(/\s+per$/, "");
}

const misura = (v: string | null) => (v && Number(v) > 0 ? String(Number(v)).replace(".", ",") : null);

export function descrizioneSubito(s: SkuSubito): string {
  const l = misura(s.larghezza);
  const a = misura(s.altezza);
  // In Magazzino il supporto e' "F" (carta) o "T" (tela): mai la sigla nel testo.
  const sigla = (s.supporto ?? "").trim();
  const supporto = /^t$|tela/i.test(sigla) ? "tela (linen backed)" : /^f$|carta/i.test(sigla) ? "carta" : sigla.toLowerCase();
  const scheda = s.descrizione?.trim()
    ? [s.descrizione.trim()]
    : [
        "Poster pubblicitario vintage originale.",
        `Artista: ${s.artista}`,
        `Opera: ${s.opera}`,
        s.anno ? `Epoca: ${s.anno}` : "",
        l && a ? `Dimensioni: circa ${l}x${a} cm` : "",
        supporto ? `Supporto: ${supporto}` : "",
        `Condizioni: ${s.condizione?.trim() || "buone, come da foto."}`,
      ];
  const testo = [...scheda.filter(Boolean), "", GARANZIA, SPEDIZIONE, OFFERTE, `Rif. ${s.skuCode}`].join("\n");
  return regolaCampari(testo).slice(0, 2000);
}

export type AzioneSubito = "pubblica" | "modifica" | "togli";
export type RigaPacchetto = {
  azione: AzioneSubito;
  sku: string;
  titolo: string;
  descrizione: string;
  prezzo: number | null;
  idSubito: string;
  foto: string[];
  campi: string[];
};

const cella = (v: string) => `"${v.replace(/"/g, '""')}"`;

export function csvAnnunci(righe: RigaPacchetto[]): string {
  const testata = "azione,sku,titolo,descrizione,prezzo,id_subito,foto,campi";
  return [
    testata,
    ...righe.map((r) =>
      [r.azione, r.sku, r.titolo, r.descrizione, r.prezzo === null ? "" : String(r.prezzo), r.idSubito, r.foto.join(";"), r.campi.join(";")]
        .map(cella)
        .join(",")
    ),
  ].join("\r\n");
}

export type Esito = {
  sku: string;
  azione: AzioneSubito;
  fatto: boolean;
  idSubito: string;
  prezzo: number | null;
  categoria: string;
  data: string;
  nota: string;
};

export function leggiEsiti(testo: string): { esiti: Esito[]; errore?: string } {
  const prima = testo.split(/\r?\n/)[0] ?? "";
  const righe = leggiCsv(testo, prima.includes(";") ? ";" : ",");
  const testata = (righe[0] ?? []).map((c) => c.trim().toLowerCase());
  const col = (n: string) => testata.indexOf(n);
  if (col("sku") < 0 || col("azione") < 0 || col("esito") < 0) {
    return { esiti: [], errore: "File non riconosciuto: servono le colonne sku, azione, esito (file esiti_subito.csv)." };
  }
  const v = (r: string[], n: string) => (col(n) < 0 ? "" : (r[col(n)] ?? "").trim());
  const esiti: Esito[] = [];
  for (const r of righe.slice(1)) {
    const azione = v(r, "azione").toLowerCase();
    if (!v(r, "sku") || (azione !== "pubblica" && azione !== "modifica" && azione !== "togli")) continue;
    const prezzo = Number(v(r, "prezzo").replace(/[^\d.,]/g, "").replace(",", "."));
    esiti.push({
      sku: v(r, "sku"),
      azione,
      fatto: v(r, "esito").toLowerCase() === "fatto",
      idSubito: v(r, "id_subito"),
      prezzo: Number.isFinite(prezzo) && prezzo > 0 ? prezzo : null,
      categoria: v(r, "categoria"),
      data: v(r, "data"),
      nota: v(r, "nota"),
    });
  }
  return esiti.length ? { esiti } : { esiti, errore: "Il file non contiene esiti." };
}
