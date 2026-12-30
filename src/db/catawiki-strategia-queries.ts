import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { batchLotti, batchPubblicazione, canali, fotoSku, impostazioniApp, movimentiMagazzino, sku, skuTag, tag } from "@/db/schema";
import { getRegolePrezzi } from "@/db/impostazioni-app-queries";
import { impegnatoSql } from "@/db/queries";
import {
  CHIAVE_STRATEGIA_CATAWIKI,
  componiAdattiva,
  componiMassiva,
  normalizzaStrategia,
  type CandidatoCatawiki,
  type Fascia,
  type Scelto,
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

// Sku che sarebbero stati proposti ma non si possono caricare su Catawiki: manca il prezzo (o e' sotto la
// soglia di importazione), l'anno o la foto. Restano fuori dalla proposta e si elencano a parte.
export type SkuEscluso = { codice: string; mancano: ("prezzo" | "anno" | "foto")[] };

export type ModoAutomatico = "massiva" | "adattiva";

// Lotti Catawiki "in coda" = in asta o inviati senza esito noto (batch Pronti/Inviati). Un lotto in bozza non e'
// ancora in coda ma occupa il suo posto: per questo si conta a parte.
const IN_CODA = sql`(bp.stato in ('confermato', 'pubblicato') and bl.stato_riga = 'attivo' and (bl.esito is null or bl.esito = 'in_asta'))`;

// Sku usabili, con tutto quello che serve a comporre il batch. Esclusi: bloccati, senza pezzi liberi, gia' dentro un
// batch Catawiki in bozza, incompleti (prezzo, anno, foto). Le regole di margine e riposo stanno in componiMassiva /
// componiAdattiva (modulo puro).
async function candidati(s: StrategiaCatawiki): Promise<{ candidati: CandidatoCatawiki[]; esclusi: SkuEscluso[]; codaTotale: number }> {
  const catawiki = await db.query.canali.findFirst({ where: eq(canali.nome, "Catawiki") });
  if (!catawiki) return { candidati: [], esclusi: [], codaTotale: 0 };
  const soglia = (await getRegolePrezzi()).sogliaMinimaCatawiki;
  const lottiSku = (extra: ReturnType<typeof sql>) => sql`
    from ${batchLotti} bl
    inner join ${batchPubblicazione} bp on bp.id = bl.batch_id
    where bl.sku_id = "sku"."id" and bp.canale_id = ${catawiki.id} and ${extra}`;
  const conTag = (nome: string) => sql<boolean>`exists (
    select 1 from ${skuTag} st inner join ${tag} tg on tg.id = st.tag_id
    where st.sku_id = "sku"."id" and lower(tg.nome) = lower(${nome})
  )`;
  const righe = await db
    .select({
      id: sku.id,
      codice: sku.skuCode,
      riserva: sku.riservaCatawiki,
      sempre: sku.sempreDisponibile,
      prezzo: sku.prezzoCatawiki,
      anno: sku.anno,
      foto: sql<number>`(select count(*)::int from ${fotoSku} f where f.sku_id = "sku"."id")`,
      libero: sql<number>`coalesce((select sum(m.quantita_delta) from ${movimentiMagazzino} m where m.sku_id = "sku"."id"), 0) - ${impegnatoSql()}`,
      ultimo: sql<Date | null>`(select max(bp.created_at) ${lottiSku(sql`true`)})`,
      inBozza: sql<number>`(select count(*)::int ${lottiSku(sql`bp.stato = 'bozza'`)})`,
      inCoda: sql<number>`(select count(*)::int ${lottiSku(IN_CODA)})`,
      ultimaChiusura: sql<Date | null>`(select max(coalesce(bl.esito_data, bl.esito_at)) ${lottiSku(sql`bl.esito in ('venduto', 'non_venduto', 'scaduto')`)})`,
      vendute: sql<number>`(select count(*)::int ${lottiSku(sql`bl.esito = 'venduto'`)})`,
      mediana: sql<number | null>`(select percentile_cont(0.5) within group (order by bl.esito_prezzo) ${lottiSku(sql`bl.esito = 'venduto' and bl.esito_prezzo is not null`)})`,
      senzaRiserva: conTag(s.tagSenzaRiserva),
      prova: conTag(s.tagProva),
    })
    .from(sku)
    .where(eq(sku.bloccatoVendita, false));
  // Sempre disponibile: la quantita' non conta, ma un lotto alla volta (occupato = 0).
  for (const r of righe) if (r.sempre) r.libero = Number(r.inCoda) > 0 ? 0 : Math.max(Number(r.libero), s.liberiMinimiMassiva, s.liberiMinimiAdattiva, 1);
  const possibili = righe.filter((r) => Number(r.libero) > 0 && Number(r.inBozza) === 0);
  const esclusi: SkuEscluso[] = [];
  const completi = possibili.filter((r) => {
    const mancano: SkuEscluso["mancano"] = [];
    const prezzo = r.prezzo === null ? null : Number(r.prezzo);
    if (prezzo === null || !Number.isFinite(prezzo) || prezzo < soglia) mancano.push("prezzo");
    if (!r.anno || !r.anno.trim()) mancano.push("anno");
    if (Number(r.foto) <= 0) mancano.push("foto");
    // "NO SELL" / "NON VENDERE" sono segnaposto, non pezzi veri: restano esclusi senza comparire nell'elenco.
    if (mancano.length > 0 && !/^(no sell|non vendere|ignora)$/i.test(r.codice.trim())) esclusi.push({ codice: r.codice, mancano });
    return mancano.length === 0;
  });
  esclusi.sort((a, b) => a.codice.localeCompare(b.codice));
  const [coda] = await db
    .select({
      n: sql<number>`count(*) filter (where (${batchPubblicazione.stato} in ('confermato', 'pubblicato') and ${batchLotti.statoRiga} = 'attivo' and (${batchLotti.esito} is null or ${batchLotti.esito} = 'in_asta')) or ${batchPubblicazione.stato} = 'bozza')::int`,
    })
    .from(batchLotti)
    .innerJoin(batchPubblicazione, eq(batchPubblicazione.id, batchLotti.batchId))
    .where(eq(batchPubblicazione.canaleId, catawiki.id));
  const data = (v: unknown) => (v ? new Date(v as string | Date) : null);
  return {
    candidati: completi.map((r) => ({
      id: r.id,
      codice: r.codice,
      riserva: r.riserva === null ? null : Number(r.riserva),
      libero: Number(r.libero),
      inCoda: Number(r.inCoda),
      ultimo: data(r.ultimo),
      ultimaChiusura: data(r.ultimaChiusura),
      vendute: Number(r.vendute),
      mediana: r.mediana === null ? null : Number(r.mediana),
      senzaRiserva: Boolean(r.senzaRiserva),
      prova: Boolean(r.prova),
    })),
    esclusi,
    codaTotale: Number(coda?.n ?? 0),
  };
}

export type AnteprimaAutomatico = {
  modo: ModoAutomatico;
  liberi: number; // sku usabili (liberi e completi)
  proposti: number;
  gratuita: number;
  standard: number;
  senzaRiserva: number;
  perFascia: Record<Fascia, number>;
  posti: number; // adattiva: posti da riempire
  coda: number; // adattiva: lotti gia' in coda o in bozza
  codaAggiornataIl: string | null; // ultimo caricamento del file coda (esiti dal portale), ISO
  esclusi: SkuEscluso[]; // liberi ma incompleti, fuori dalla proposta
};

async function comporre(modo: ModoAutomatico, quanti?: number) {
  const s = await getStrategiaCatawiki();
  const { candidati: tutti, esclusi, codaTotale } = await candidati(s);
  const comp = modo === "massiva" ? componiMassiva(tutti, s) : componiAdattiva(tutti, s, codaTotale, new Date(), quanti);
  return { s, tutti, esclusi, comp };
}

async function ultimoCaricamentoCoda(): Promise<string | null> {
  const catawiki = await db.query.canali.findFirst({ where: eq(canali.nome, "Catawiki") });
  if (!catawiki) return null;
  const [r] = await db
    .select({ ultimo: sql<Date | null>`max(${batchLotti.esitoAt}) filter (where ${batchLotti.esitoFonte} = 'portale')` })
    .from(batchLotti)
    .innerJoin(batchPubblicazione, eq(batchPubblicazione.id, batchLotti.batchId))
    .where(eq(batchPubblicazione.canaleId, catawiki.id));
  return r?.ultimo ? new Date(r.ultimo).toISOString() : null;
}

export async function anteprimaAutomatico(modo: ModoAutomatico, quanti?: number): Promise<AnteprimaAutomatico> {
  const { tutti, esclusi, comp } = await comporre(modo, quanti);
  return {
    modo,
    liberi: tutti.length,
    proposti: comp.scelti.length,
    gratuita: comp.gratuita.length,
    standard: comp.standard.length,
    senzaRiserva: comp.senzaRiserva.length,
    perFascia: comp.perFascia,
    posti: comp.posti,
    coda: comp.coda,
    codaAggiornataIl: await ultimoCaricamentoCoda(),
    esclusi,
  };
}

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

// Es. "dicembre 2026".
function nomeMese(d: Date): string {
  return `${MESI[d.getMonth()]} ${d.getFullYear()}`;
}

// Crea fino a TRE batch in bozza: "gratuita" (riserva portata alla soglia, spedizione gratuita), "standard"
// (spedizione standard) e "senza riserva" (spedizione standard, nessuna riserva). Un batch ha un
// solo codice di spedizione e una sola regola di riserva, per questo piu' batch. Il codice sku va nell'etichetta
// di ogni lotto (colonna "Your Reference Number") in tutte le modalita': lo fa l'export, non cambia qui.
export async function creaBatchAutomatici(modo: ModoAutomatico, quanti?: number): Promise<{ creati: { id: number; nome: string; lotti: number }[]; canaleId: number }> {
  const catawiki = await db.query.canali.findFirst({ where: eq(canali.nome, "Catawiki") });
  if (!catawiki) throw new Error("Canale Catawiki non trovato");
  const { s, comp } = await comporre(modo, quanti);
  if (comp.scelti.length === 0) {
    throw new Error(modo === "adattiva" && comp.posti === 0 ? "La coda è già piena: non ci sono posti da riempire" : "Non ci sono sku da proporre");
  }
  const mese = nomeMese(new Date());
  const creati: { id: number; nome: string; lotti: number }[] = [];

  await db.transaction(async (tx) => {
    const crea = async (gruppo: Scelto[], tipo: "gratuita" | "standard" | "senza riserva", etichetta: string) => {
      if (gruppo.length === 0) return;
      const nome = `Catawiki ${mese} · ${modo} · ${etichetta}`;
      const impostazioniBatch =
        tipo === "gratuita"
          ? { profiloSpedizione: s.spedizioneGratuita, riservaMinimaAttiva: true, riservaMinimaValore: s.sogliaRiserva }
          : tipo === "standard"
            ? { profiloSpedizione: s.spedizioneStandard, riservaMinimaAttiva: false, riservaMinimaValore: s.sogliaRiserva }
            : { profiloSpedizione: s.spedizioneStandard, riservaAttiva: false, riservaMinimaAttiva: false, riservaMinimaValore: s.sogliaRiserva };
      const [b] = await tx.insert(batchPubblicazione).values({ canaleId: catawiki.id, nome, impostazioniBatch }).returning();
      await tx.insert(batchLotti).values(
        gruppo.map(({ c }) => ({
          batchId: b.id,
          skuId: c.id,
          statoRiga: "attivo" as const,
          // riserva vuota a Magazzino: nel gruppo "gratuita" parte dalla soglia (non dal 50% della stima)
          override: tipo === "gratuita" && c.riserva === null ? { riserva: String(s.sogliaRiserva) } : null,
        }))
      );
      creati.push({ id: b.id, nome, lotti: gruppo.length });
    };
    await crea(comp.gratuita, "gratuita", "res 100 ship 0");
    await crea(comp.standard, "standard", "res standard ship standard");
    await crea(comp.senzaRiserva, "senza riserva", "no res ship standard");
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
