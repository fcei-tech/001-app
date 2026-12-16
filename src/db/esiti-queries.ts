// Esiti dei lotti Catawiki: anteprima e applicazione (2026-12-16).
// BATCH non tocca MAI il Magazzino: qui si scrivono solo le colonne esito di batch_lotti
// (e, per i lotti gia' in asta che BATCH non conosceva, un batch "Importati dal portale").
// Regole decise: gli import non cancellano mai batch o lotti; la fonte "portale" vince su
// "manuale" e "stima"; un venduto non torna "in asta".
import { eq, inArray } from "drizzle-orm";
import { db } from "./index";
import { batchLotti, batchPubblicazione, canali, sku } from "./schema";
import type { EsitoLotto, RigaEsito } from "@/lib/esiti-import";

export type RigaNonAbbinata = {
  chiave: string; // identifica la riga lato interfaccia
  riga: number;
  numeroLotto: string | null;
  titolo: string | null;
  stato: EsitoLotto;
  motivo: string;
};

export type RiepilogoEsiti = {
  totale: number;
  daAggiornare: number; // lotti gia' in un batch
  daAggiungere: number; // in asta ma sconosciuti a BATCH: finiscono nel batch "Importati dal portale"
  nulla: number; // concluse e senza lotto in BATCH: non c'e' niente da liberare
  nonAbbinate: RigaNonAbbinata[];
  perStato: Record<EsitoLotto, number>;
};

export const CHIAVE_RIGA = (r: RigaEsito) => `${r.riga}`;

type MappaSku = Map<string, number>;

async function caricaMappe() {
  const righeSku = await db.select({ id: sku.id, codice: sku.skuCode }).from(sku);
  const perCodice: MappaSku = new Map(righeSku.map((s) => [s.codice.toUpperCase(), s.id]));
  const lotti = await db
    .select({
      id: batchLotti.id,
      skuId: batchLotti.skuId,
      batchId: batchLotti.batchId,
      numero: batchLotti.numeroLottoPortale,
      esito: batchLotti.esito,
      stato: batchPubblicazione.stato,
      creato: batchLotti.createdAt,
      nomeCanale: canali.nome,
    })
    .from(batchLotti)
    .innerJoin(batchPubblicazione, eq(batchPubblicazione.id, batchLotti.batchId))
    .innerJoin(canali, eq(canali.id, batchPubblicazione.canaleId))
    .where(eq(canali.nome, "Catawiki"));
  const perNumero = new Map<string, (typeof lotti)[number]>();
  for (const l of lotti) if (l.numero) perNumero.set(l.numero, l);
  return { perCodice, lotti, perNumero };
}

type Piano =
  | { tipo: "aggiorna"; riga: RigaEsito; lottoId: number }
  | { tipo: "aggiungi"; riga: RigaEsito; skuId: number }
  | { tipo: "nulla"; riga: RigaEsito };

// Decide cosa fare di ogni riga. Usata sia dall'anteprima sia dall'applicazione,
// cosi' le due non possono divergere.
async function costruisciPiano(righe: RigaEsito[], manuali: Record<string, string>) {
  const { perCodice, lotti, perNumero } = await caricaMappe();
  const piano: Piano[] = [];
  const nonAbbinate: RigaNonAbbinata[] = [];
  // Un numero lotto compare una volta sola: vale l'ultima riga del file.
  const viste = new Map<string, RigaEsito>();
  const senzaNumero: RigaEsito[] = [];
  for (const r of righe) {
    if (r.numeroLotto) viste.set(r.numeroLotto, r);
    else senzaNumero.push(r);
  }
  const unici = [...viste.values(), ...senzaNumero];
  const giaAssegnati = new Set<number>();

  for (const r of unici) {
    const chiave = CHIAVE_RIGA(r);
    // 1) lotto gia' noto per numero
    const perNum = r.numeroLotto ? perNumero.get(r.numeroLotto) : undefined;
    if (perNum) {
      piano.push({ tipo: "aggiorna", riga: r, lottoId: perNum.id });
      giaAssegnati.add(perNum.id);
      continue;
    }
    // 2) sku: scritto nella riga (etichetta / colonna sku) o scelto a mano
    const codice = (r.sku ?? manuali[chiave] ?? "").trim().toUpperCase();
    const skuId = codice ? perCodice.get(codice) : undefined;
    if (!skuId) {
      if (r.stato === "in_asta" || r.stato === "venduto") {
        nonAbbinate.push({
          chiave,
          riga: r.riga,
          numeroLotto: r.numeroLotto,
          titolo: r.titolo,
          stato: r.stato,
          motivo: codice ? `sku "${codice}" non trovato` : "sku non indicato",
        });
      } else {
        piano.push({ tipo: "nulla", riga: r });
      }
      continue;
    }
    // 3) un lotto di quello sku in un batch Catawiki inviato/pronto, senza numero e ancora aperto
    const candidato = lotti
      .filter(
        (l) =>
          l.skuId === skuId &&
          !l.numero &&
          !giaAssegnati.has(l.id) &&
          (l.stato === "pubblicato" || l.stato === "confermato") &&
          (l.esito === null || l.esito === "in_asta")
      )
      .sort((a, b) => b.creato.getTime() - a.creato.getTime())[0];
    if (candidato) {
      piano.push({ tipo: "aggiorna", riga: { ...r, sku: codice }, lottoId: candidato.id });
      giaAssegnati.add(candidato.id);
      continue;
    }
    // 4) sconosciuto a BATCH: solo i lotti ancora in asta vanno registrati (impegnano lo sku);
    //    un venduto o un invenduto senza lotto non ha nulla da liberare ne' da impegnare.
    if (r.stato === "in_asta") piano.push({ tipo: "aggiungi", riga: { ...r, sku: codice }, skuId });
    else piano.push({ tipo: "nulla", riga: r });
  }
  return { piano, nonAbbinate };
}

export async function anteprimaEsiti(righe: RigaEsito[], manuali: Record<string, string> = {}): Promise<RiepilogoEsiti> {
  const { piano, nonAbbinate } = await costruisciPiano(righe, manuali);
  const perStato: Record<EsitoLotto, number> = { in_asta: 0, venduto: 0, non_venduto: 0, scaduto: 0, annullato: 0 };
  for (const r of righe) perStato[r.stato] += 1;
  return {
    totale: righe.length,
    daAggiornare: piano.filter((p) => p.tipo === "aggiorna").length,
    daAggiungere: piano.filter((p) => p.tipo === "aggiungi").length,
    nulla: piano.filter((p) => p.tipo === "nulla").length,
    nonAbbinate,
    perStato,
  };
}

export type RisultatoApplica = { aggiornati: number; aggiunti: number; nonAbbinati: number; batchImportatiId: number | null };

export async function applicaEsiti(righe: RigaEsito[], manuali: Record<string, string> = {}): Promise<RisultatoApplica> {
  const { piano, nonAbbinate } = await costruisciPiano(righe, manuali);
  const canale = await db.query.canali.findFirst({ where: (c, { eq: e }) => e(c.nome, "Catawiki") });
  if (!canale) throw new Error("Portale Catawiki non trovato");
  const ora = new Date();
  let aggiornati = 0;
  let aggiunti = 0;
  let batchImportatiId: number | null = null;

  await db.transaction(async (tx) => {
    const ids = piano.filter((p): p is Extract<Piano, { tipo: "aggiorna" }> => p.tipo === "aggiorna").map((p) => p.lottoId);
    const esistenti = ids.length
      ? await tx.select({ id: batchLotti.id, esito: batchLotti.esito }).from(batchLotti).where(inArray(batchLotti.id, ids))
      : [];
    const esitoAttuale = new Map(esistenti.map((e) => [e.id, e.esito]));

    for (const p of piano) {
      if (p.tipo === "aggiorna") {
        // Un venduto non torna "in asta" (letture in ritardo).
        if (esitoAttuale.get(p.lottoId) === "venduto" && p.riga.stato === "in_asta") continue;
        await tx
          .update(batchLotti)
          .set({
            esito: p.riga.stato,
            esitoFonte: "portale",
            esitoAt: ora,
            ...(p.riga.numeroLotto ? { numeroLottoPortale: p.riga.numeroLotto } : {}),
            ...(p.riga.prezzo !== null ? { esitoPrezzo: String(p.riga.prezzo) } : {}),
          })
          .where(eq(batchLotti.id, p.lottoId));
        aggiornati += 1;
      } else if (p.tipo === "aggiungi") {
        if (batchImportatiId === null) {
          const data = new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" }).format(ora);
          const [nuovo] = await tx
            .insert(batchPubblicazione)
            .values({
              canaleId: canale.id,
              stato: "pubblicato",
              nome: `Importati dal portale ${data}`,
              confermatoAt: ora,
            })
            .returning();
          batchImportatiId = nuovo.id;
        }
        await tx.insert(batchLotti).values({
          batchId: batchImportatiId,
          skuId: p.skuId,
          statoRiga: "attivo",
          esito: p.riga.stato,
          esitoFonte: "portale",
          esitoAt: ora,
          numeroLottoPortale: p.riga.numeroLotto,
          esitoPrezzo: p.riga.prezzo !== null ? String(p.riga.prezzo) : null,
        });
        aggiunti += 1;
      }
    }
  });
  return { aggiornati, aggiunti, nonAbbinati: nonAbbinate.length, batchImportatiId };
}
