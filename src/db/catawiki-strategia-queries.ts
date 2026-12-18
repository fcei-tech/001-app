import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { batchLotti, batchPubblicazione, canali, fotoSku, impostazioniApp, movimentiMagazzino, sku } from "@/db/schema";
import { getRegolePrezzi } from "@/db/impostazioni-app-queries";
import { impegnatoSql } from "@/db/queries";
import {
  CHIAVE_STRATEGIA_CATAWIKI,
  dimensioneCarico,
  gruppoSku,
  normalizzaStrategia,
  type StrategiaCatawiki,
} from "@/lib/catawiki-strategia";

export async function getStrategiaCatawiki(): Promise<StrategiaCatawiki> {
  try {
    const riga = await db.query.impostazioniApp.findFirst({ where: eq(impostazioniApp.chiave, CHIAVE_STRATEGIA_CATAWIKI) });
    return normalizzaStrategia(riga?.valore);
  } catch {
    return normalizzaStrategia(null);
  }
}

export async function salvaStrategiaCatawiki(s: StrategiaCatawiki) {
  const valore = normalizzaStrategia(s);
  await db
    .insert(impostazioniApp)
    .values({ chiave: CHIAVE_STRATEGIA_CATAWIKI, valore })
    .onConflictDoUpdate({ target: impostazioniApp.chiave, set: { valore, updatedAt: new Date() } });
}

type Candidato = { id: number; codice: string; riserva: number | null; ultimo: Date | null };

// Sku che sarebbero stati proposti ma non si possono caricare su Catawiki: manca il prezzo (o e' sotto la
// soglia di importazione), l'anno o la foto. Restano fuori dalla proposta e si elencano a parte.
export type SkuEscluso = { codice: string; mancano: ("prezzo" | "anno" | "foto")[] };

// Sku liberi e usabili, dal piu' fermo al meno fermo (mai inviati per primi). Esclusi: bloccati,
// senza disponibilita' libera, e quelli gia' dentro un batch Catawiki ancora in bozza.
async function candidati(): Promise<{ candidati: Candidato[]; esclusi: SkuEscluso[] }> {
  const catawiki = await db.query.canali.findFirst({ where: eq(canali.nome, "Catawiki") });
  if (!catawiki) return { candidati: [], esclusi: [] };
  const soglia = (await getRegolePrezzi()).sogliaMinimaCatawiki;
  const righe = await db
    .select({
      id: sku.id,
      codice: sku.skuCode,
      riserva: sku.riservaCatawiki,
      prezzo: sku.prezzoCatawiki,
      anno: sku.anno,
      foto: sql<number>`(select count(*)::int from ${fotoSku} f where f.sku_id = "sku"."id")`,
      libero: sql<number>`coalesce((select sum(m.quantita_delta) from ${movimentiMagazzino} m where m.sku_id = "sku"."id"), 0) - ${impegnatoSql()}`,
      ultimo: sql<Date | null>`(
        select max(bp.created_at) from ${batchLotti} bl
        inner join ${batchPubblicazione} bp on bp.id = bl.batch_id
        where bl.sku_id = "sku"."id" and bp.canale_id = ${catawiki.id}
      )`,
      inBozza: sql<number>`(
        select count(*)::int from ${batchLotti} bl
        inner join ${batchPubblicazione} bp on bp.id = bl.batch_id
        where bl.sku_id = "sku"."id" and bp.canale_id = ${catawiki.id} and bp.stato = 'bozza'
      )`,
    })
    .from(sku)
    .where(eq(sku.bloccatoVendita, false));
  const possibili = righe.filter((r) => Number(r.libero) > 0 && Number(r.inBozza) === 0);
  const esclusi: SkuEscluso[] = [];
  const completi = possibili.filter((r) => {
    const mancano: SkuEscluso["mancano"] = [];
    const prezzo = r.prezzo === null ? null : Number(r.prezzo);
    if (prezzo === null || !Number.isFinite(prezzo) || prezzo < soglia) mancano.push("prezzo");
    if (!r.anno || !r.anno.trim()) mancano.push("anno");
    if (Number(r.foto) <= 0) mancano.push("foto");
    if (mancano.length > 0) esclusi.push({ codice: r.codice, mancano });
    return mancano.length === 0;
  });
  esclusi.sort((a, b) => a.codice.localeCompare(b.codice));
  const ordinati = completi
    .map((r) => ({
      id: r.id,
      codice: r.codice,
      riserva: r.riserva === null ? null : Number(r.riserva),
      ultimo: r.ultimo ? new Date(r.ultimo) : null,
    }))
    .sort((a, b) => {
      if (!a.ultimo && !b.ultimo) return a.codice.localeCompare(b.codice);
      if (!a.ultimo) return -1;
      if (!b.ultimo) return 1;
      return a.ultimo.getTime() - b.ultimo.getTime() || a.codice.localeCompare(b.codice);
    });
  return { candidati: ordinati, esclusi };
}

export type AnteprimaAutomatico = {
  liberi: number;
  proposti: number; // dimensione calcolata (o quella scelta)
  gratuita: number;
  standard: number;
  esclusi: SkuEscluso[]; // liberi ma incompleti, fuori dalla proposta
};

function dividi(scelti: Candidato[], s: StrategiaCatawiki) {
  const gratuita = scelti.filter((c) => gruppoSku(c.riserva, s) === "gratuita");
  const standard = scelti.filter((c) => gruppoSku(c.riserva, s) === "standard");
  return { gratuita, standard };
}

export async function anteprimaAutomatico(quanti?: number): Promise<AnteprimaAutomatico> {
  const s = await getStrategiaCatawiki();
  const { candidati: tutti, esclusi } = await candidati();
  const n = quanti !== undefined ? Math.max(0, Math.min(quanti, tutti.length)) : dimensioneCarico(tutti.length, s);
  const { gratuita, standard } = dividi(tutti.slice(0, n), s);
  return { liberi: tutti.length, proposti: n, gratuita: gratuita.length, standard: standard.length, esclusi };
}

function nomeData(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Crea fino a DUE batch in bozza: "gratuita" (riserva portata alla soglia, spedizione gratuita) e
// "standard" (spedizione standard). Un batch ha un solo codice di spedizione, per questo due.
export async function creaBatchAutomatici(quanti?: number): Promise<{ creati: { id: number; nome: string; lotti: number }[]; canaleId: number }> {
  const s = await getStrategiaCatawiki();
  const catawiki = await db.query.canali.findFirst({ where: eq(canali.nome, "Catawiki") });
  if (!catawiki) throw new Error("Canale Catawiki non trovato");
  const { candidati: tutti } = await candidati();
  const n = quanti !== undefined ? Math.max(0, Math.min(quanti, tutti.length)) : dimensioneCarico(tutti.length, s);
  if (n === 0) throw new Error("Non ci sono sku liberi da proporre");
  const { gratuita, standard } = dividi(tutti.slice(0, n), s);
  const oggi = nomeData(new Date());
  const creati: { id: number; nome: string; lotti: number }[] = [];

  await db.transaction(async (tx) => {
    const crea = async (gruppo: Candidato[], tipo: "gratuita" | "standard") => {
      if (gruppo.length === 0) return;
      const nome = `Catawiki ${oggi} · ${tipo}`;
      const [b] = await tx
        .insert(batchPubblicazione)
        .values({
          canaleId: catawiki.id,
          nome,
          impostazioniBatch:
            tipo === "gratuita"
              ? { profiloSpedizione: s.spedizioneGratuita, riservaMinimaAttiva: true, riservaMinimaValore: s.sogliaRiserva }
              : { profiloSpedizione: s.spedizioneStandard, riservaMinimaAttiva: false, riservaMinimaValore: s.sogliaRiserva },
        })
        .returning();
      await tx.insert(batchLotti).values(
        gruppo.map((c) => ({
          batchId: b.id,
          skuId: c.id,
          statoRiga: "attivo" as const,
          // riserva vuota a Magazzino: nel gruppo "gratuita" parte dalla soglia (non dal 50% della stima)
          override: tipo === "gratuita" && c.riserva === null ? { riserva: String(s.sogliaRiserva) } : null,
        }))
      );
      creati.push({ id: b.id, nome, lotti: gruppo.length });
    };
    await crea(gratuita, "gratuita");
    await crea(standard, "standard");
  });
  return { creati, canaleId: catawiki.id };
}

// Punto zero: tutti i lotti Catawiki ancora "in asta" o senza esito, in batch Pronti/Inviati,
// diventano "non venduto" (esito manuale). Gli sku tornano liberi. Non tocca batch, storico,
// venduti ne' Magazzino. Dopo si puo' caricare la situazione attuale per segnare cio' che c'e' davvero online.
export async function azzeraStatoLottiCatawiki(): Promise<number> {
  const catawiki = await db.query.canali.findFirst({ where: eq(canali.nome, "Catawiki") });
  if (!catawiki) return 0;
  const batch = await db.query.batchPubblicazione.findMany({
    where: (b, { and: e, eq: q, inArray: i }) => e(q(b.canaleId, catawiki.id), i(b.stato, ["confermato", "pubblicato"])),
    columns: { id: true },
  });
  if (batch.length === 0) return 0;
  const aggiornati = await db
    .update(batchLotti)
    .set({ esito: "non_venduto", esitoFonte: "manuale", esitoAt: new Date() })
    .where(
      and(
        inArray(batchLotti.batchId, batch.map((b) => b.id)),
        sql`(${batchLotti.esito} is null or ${batchLotti.esito} = 'in_asta')`
      )
    )
    .returning();
  return aggiornati.length;
}

// Riga "ciclo" della pagina Catawiki: cosa e' in asta (noto a BATCH), quando e' l'ultimo aggiornamento degli esiti
// dal portale, quando tocca al prossimo carico e quanti batch aspettano. Solo informazioni, nessuna azione.
export type CicloCatawiki = {
  inAsta: number;
  ultimoEsiti: Date | null;
  prossimoCarico: Date | null; // null = nessun carico ancora fatto
  pronti: number;
  inBozza: number;
};

export function prossimoLunedi(da: Date, dopoSettimane: number): Date {
  const d = new Date(da.getFullYear(), da.getMonth(), da.getDate() + dopoSettimane * 7);
  const giorno = d.getDay(); // 0 domenica, 1 lunedi'
  d.setDate(d.getDate() + ((8 - giorno) % 7));
  return d;
}

export async function getCicloCatawiki(canaleId: number): Promise<CicloCatawiki> {
  const s = await getStrategiaCatawiki();
  const batch = await db.query.batchPubblicazione.findMany({
    where: eq(batchPubblicazione.canaleId, canaleId),
    columns: { id: true, nome: true, stato: true, createdAt: true },
  });
  const ids = batch.map((b) => b.id);
  let inAsta = 0;
  let ultimoEsiti: Date | null = null;
  if (ids.length > 0) {
    const [r] = await db
      .select({
        inAsta: sql<number>`count(*) filter (where ${batchLotti.esito} = 'in_asta')::int`,
        ultimo: sql<Date | null>`max(${batchLotti.esitoAt}) filter (where ${batchLotti.esitoFonte} = 'portale')`,
      })
      .from(batchLotti)
      .where(inArray(batchLotti.batchId, ids));
    inAsta = Number(r?.inAsta ?? 0);
    ultimoEsiti = r?.ultimo ? new Date(r.ultimo) : null;
  }
  const veri = batch.filter((b) => !(b.nome ?? "").startsWith("Importati dal portale"));
  const ultimoCarico = veri.reduce<Date | null>((m, b) => (!m || b.createdAt > m ? b.createdAt : m), null);
  return {
    inAsta,
    ultimoEsiti,
    prossimoCarico: ultimoCarico ? prossimoLunedi(ultimoCarico, s.frequenzaSettimane) : null,
    pronti: batch.filter((b) => b.stato === "confermato").length,
    inBozza: batch.filter((b) => b.stato === "bozza").length,
  };
}
