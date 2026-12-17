import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { batchLotti, batchPubblicazione, canali, impostazioniApp, movimentiMagazzino, sku } from "@/db/schema";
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

// Sku liberi e usabili, dal piu' fermo al meno fermo (mai inviati per primi). Esclusi: bloccati,
// senza disponibilita' libera, e quelli gia' dentro un batch Catawiki ancora in bozza.
async function candidati(): Promise<Candidato[]> {
  const catawiki = await db.query.canali.findFirst({ where: eq(canali.nome, "Catawiki") });
  if (!catawiki) return [];
  const righe = await db
    .select({
      id: sku.id,
      codice: sku.skuCode,
      riserva: sku.riservaCatawiki,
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
  return righe
    .filter((r) => Number(r.libero) > 0 && Number(r.inBozza) === 0)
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
}

export type AnteprimaAutomatico = {
  liberi: number;
  proposti: number; // dimensione calcolata (o quella scelta)
  gratuita: number;
  standard: number;
};

function dividi(scelti: Candidato[], s: StrategiaCatawiki) {
  const gratuita = scelti.filter((c) => gruppoSku(c.riserva, s) === "gratuita");
  const standard = scelti.filter((c) => gruppoSku(c.riserva, s) === "standard");
  return { gratuita, standard };
}

export async function anteprimaAutomatico(quanti?: number): Promise<AnteprimaAutomatico> {
  const s = await getStrategiaCatawiki();
  const tutti = await candidati();
  const n = quanti !== undefined ? Math.max(0, Math.min(quanti, tutti.length)) : dimensioneCarico(tutti.length, s);
  const { gratuita, standard } = dividi(tutti.slice(0, n), s);
  return { liberi: tutti.length, proposti: n, gratuita: gratuita.length, standard: standard.length };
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
  const tutti = await candidati();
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
