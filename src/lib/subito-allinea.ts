// Allineamento con Subito (2026-12-28): l'elenco degli annunci online (letto da
// Claude in Chrome, file elenco_subito.csv) si abbina agli sku. Su Subito lo sku
// non c'e': il legame annuncio <-> sku lo tiene BATCH. Funzioni pure.

import { leggiCsv } from "@/lib/csv";

export type AnnuncioLetto = { id: string; titolo: string; prezzo: number | null; categoria: string; data: string; link?: string };
// skuId null = annuncio ancora da collegare; ignorato = "non e' in BATCH".
// "scollegati" = sku tolti a mano da questo annuncio: non si ricollegano da soli.
export type Annuncio = AnnuncioLetto & { skuId: number | null; ignorato?: boolean; scollegati?: number[] };
export type ElencoSubito = { lettoIl: string; annunci: Annuncio[]; rimossi?: string[] };

export type SkuAbbinabile = { id: number; skuCode: string; artista: string; opera: string; prezzo: number | null };

function prezzoDaTesto(v: string): number | null {
  let t = v.replace(/[^\d.,]/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return t && Number.isFinite(n) && n > 0 ? n : null;
}

// Solo indirizzi di Subito; accetta anche il percorso senza dominio.
export function linkSubito(v: string): string | undefined {
  const t = v.trim();
  if (/^\/[\w\-./]+\.htm$/.test(t)) return `https://www.subito.it${t}`;
  return /^https:\/\/www\.subito\.it\/[\w\-./]+\.htm$/.test(t) ? t : undefined;
}

export function leggiElencoSubito(testo: string): { annunci: AnnuncioLetto[]; errore?: string } {
  const prima = testo.split(/\r?\n/)[0] ?? "";
  const righe = leggiCsv(testo, prima.includes(";") ? ";" : ",");
  const testata = (righe[0] ?? []).map((c) => c.trim().toLowerCase());
  const col = (nome: string) => testata.indexOf(nome);
  if (col("id") < 0 || col("titolo") < 0 || col("prezzo") < 0) {
    return { annunci: [], errore: "File non riconosciuto: servono le colonne id, titolo, prezzo (file elenco_subito.csv)." };
  }
  const visti = new Set<string>();
  const annunci: AnnuncioLetto[] = [];
  for (const r of righe.slice(1)) {
    const id = (r[col("id")] ?? "").trim();
    const titolo = (r[col("titolo")] ?? "").trim();
    if (!id || !titolo || visti.has(id)) continue;
    visti.add(id);
    annunci.push({
      id,
      titolo,
      prezzo: prezzoDaTesto(r[col("prezzo")] ?? ""),
      categoria: (r[col("categoria")] ?? "").trim(),
      data: (r[col("data")] ?? "").trim(),
      link: linkSubito(r[col("link")] ?? ""),
    });
  }
  return annunci.length ? { annunci } : { annunci, errore: "Il file non contiene annunci." };
}

const PAROLE_VUOTE = new Set(["POSTER", "VINTAGE", "PER", "MANIFESTO", "ORIGINALE", "AFFICHE"]);

export function parole(testo: string): string[] {
  return testo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((p) => p && !PAROLE_VUOTE.has(p));
}

export type Candidato = { skuId: number; punti: number; sicuro: boolean; stessoPrezzo: boolean };

// Quanto il titolo dell'annuncio corrisponde a uno sku. Il titolo Subito e' al
// massimo di 50 caratteri: se e' lungo, l'ultima parola puo' essere tagliata.
function confronta(titolo: string, paroleTitolo: string[], s: { artista: string[]; opera: string[] }) {
  const tutte = [...s.artista, ...s.opera];
  const tagliato = titolo.length >= 44;
  const uguale = (t: string, i: number, p: string) => p === t || (tagliato && i === paroleTitolo.length - 1 && p.startsWith(t));
  const trovate = paroleTitolo.filter((t, i) => tutte.some((p) => uguale(t, i, p))).length;
  const opera = s.opera.filter((p) => paroleTitolo.some((t, i) => uguale(t, i, p))).length;
  const nelTitolo = paroleTitolo.length ? trovate / paroleTitolo.length : 0;
  const nellOpera = s.opera.length ? opera / s.opera.length : 0;
  return { nelTitolo, nellOpera, sicuro: nelTitolo === 1 && opera > 0 && (nellOpera === 1 || tagliato) };
}

export function candidatiPer(annunci: AnnuncioLetto[], skus: SkuAbbinabile[]): Map<string, Candidato[]> {
  const pronti = skus.map((s) => ({ s, artista: parole(s.artista), opera: parole(s.opera) }));
  const out = new Map<string, Candidato[]>();
  for (const a of annunci) {
    const t = parole(a.titolo);
    const lista: Candidato[] = [];
    for (const p of pronti) {
      const c = confronta(a.titolo, t, p);
      if (c.nelTitolo < 0.5 || c.nellOpera === 0) continue;
      const stessoPrezzo = a.prezzo !== null && p.s.prezzo !== null && Math.round(a.prezzo) === Math.round(p.s.prezzo);
      lista.push({ skuId: p.s.id, punti: c.nelTitolo + c.nellOpera + (stessoPrezzo ? 0.25 : 0), sicuro: c.sicuro, stessoPrezzo });
    }
    lista.sort((x, y) => y.punti - x.punti);
    out.set(a.id, lista.slice(0, 6));
  }
  return out;
}

// Collega da solo soltanto quando non c'e' ambiguita': un solo sku "sicuro", o
// tra piu' sicuri uno solo con lo stesso prezzo. Due annunci non prendono mai
// lo stesso sku: restano da decidere a mano.
export function abbina(
  annunci: AnnuncioLetto[],
  skus: SkuAbbinabile[],
  noti: Map<string, { skuId: number | null; ignorato?: boolean; scollegati?: number[]; link?: string }>
): Annuncio[] {
  const esistono = new Set(skus.map((s) => s.id));
  const presi = new Set<number>();
  const risultato: Annuncio[] = annunci.map((a) => {
    const n = noti.get(a.id);
    const skuId = n?.skuId != null && esistono.has(n.skuId) && !presi.has(n.skuId) ? n.skuId : null;
    if (skuId !== null) presi.add(skuId);
    return { ...a, link: a.link ?? n?.link, skuId, ignorato: n?.ignorato, scollegati: n?.scollegati };
  });
  const candidati = candidatiPer(annunci, skus);
  const scelta = new Map<string, number>();
  const richieste = new Map<number, number>();
  for (const a of risultato) {
    if (a.skuId !== null || a.ignorato) continue;
    let sicuri = (candidati.get(a.id) ?? []).filter((c) => c.sicuro && !presi.has(c.skuId) && !a.scollegati?.includes(c.skuId));
    if (sicuri.length > 1) sicuri = sicuri.filter((c) => c.stessoPrezzo);
    if (sicuri.length === 1) {
      scelta.set(a.id, sicuri[0].skuId);
      richieste.set(sicuri[0].skuId, (richieste.get(sicuri[0].skuId) ?? 0) + 1);
    }
  }
  return risultato.map((a) => {
    const s = scelta.get(a.id);
    return s !== undefined && richieste.get(s) === 1 ? { ...a, skuId: s } : a;
  });
}
