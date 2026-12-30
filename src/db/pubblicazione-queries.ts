import { eq } from "drizzle-orm";
import { db } from "./index";
import {
  canali,
  batchPubblicazione,
  batchLotti,
  movimentiMagazzino,
  ubicazioni,
} from "./schema";
import { conversionePossibile, convertiOverride, statoLottoIniziale } from "@/lib/batch-conversione";

// Canale non e' esportato come tipo da schema.ts (nessuna convenzione
// $inferSelect in uso li') - derivato qui localmente.
type Canale = typeof canali.$inferSelect;

export async function getCanali(): Promise<Canale[]> {
  return db.query.canali.findMany({
    where: (c, { eq }) => eq(c.attivo, true),
    orderBy: (c, { asc }) => asc(c.nome),
  });
}

export async function getCanaleById(id: number): Promise<Canale | undefined> {
  return db.query.canali.findFirst({ where: (c, { eq }) => eq(c.id, id) });
}

// Vista aggregata per la pagina elenco canali (prima fetta UI Pubblicazione,
// 2026-09-23): quanti batch esistono per canale e quanti sono ancora in
// bozza (modificabili). N+1 query deliberata - i canali sono ~11, i batch
// per canale pochi, non vale la pena di un'aggregazione SQL per questo
// primo taglio.
export async function getCanaliConConteggio(): Promise<(Canale & { batchTotali: number; batchInBozza: number })[]> {
  const elenco = await getCanali();
  return Promise.all(
    elenco.map(async (c) => {
      const batch = await db.query.batchPubblicazione.findMany({
        where: (b, { eq }) => eq(b.canaleId, c.id),
        columns: { stato: true },
      });
      return {
        ...c,
        batchTotali: batch.length,
        batchInBozza: batch.filter((b) => b.stato === "bozza").length,
      };
    })
  );
}

export async function creaCanale(dati: {
  nome: string;
  tipo: "statico" | "asta_online" | "asta_fisica";
  esclusivo?: boolean;
}) {
  // Una casa d'asta fisica ha sempre il proprio deposito (stesso nome del
  // canale, nome/tipo bloccati in Manutenzione) dove finiscono i pezzi
  // consegnati: lo creiamo insieme al canale, non venduta da li' (vendibile
  // false) finche' non rientra.
  return db.transaction(async (tx) => {
    const [canale] = await tx.insert(canali).values(dati).returning();
    if (dati.tipo === "asta_fisica") {
      await tx
        .insert(ubicazioni)
        .values({ nome: dati.nome, tipo: "asta_fisica", vendibile: false, fiscale: false })
        .onConflictDoNothing();
    }
    return canale;
  });
}

export async function creaBatch(canaleId: number) {
  const [batch] = await db
    .insert(batchPubblicazione)
    .values({ canaleId })
    .returning();
  return batch;
}

// Nome scelto dall'utente per un batch (vuoto = torna a "Batch #N").
export async function rinominaBatch(batchId: number, nome: string) {
  const pulito = nome.trim().slice(0, 80);
  await db
    .update(batchPubblicazione)
    .set({ nome: pulito === "" ? null : pulito, updatedAt: new Date() })
    .where(eq(batchPubblicazione.id, batchId));
}

// Duplica un batch: nuovo batch in bozza (nello stesso portale, oppure in un'altra
// asta se si passa canaleDestId) con le stesse impostazioni e gli stessi lotti
// (override compresi). Non copia stato lotto, consegne, snapshot: il nuovo batch
// riparte da zero, come uno appena creato. Verso un'asta di tipo diverso la riserva
// segue il lotto e le impostazioni del batch non si portano.
export async function duplicaBatch(batchId: number, canaleDestId?: number) {
  const origine = await db.query.batchPubblicazione.findFirst({
    where: (b, { eq }) => eq(b.id, batchId),
    with: { canale: true, lotti: true },
  });
  if (!origine) throw new Error("Batch non trovato");
  const dest = canaleDestId && canaleDestId !== origine.canaleId
    ? await db.query.canali.findFirst({ where: (c, { eq }) => eq(c.id, canaleDestId) })
    : origine.canale;
  if (!dest) throw new Error("Portale non trovato");
  if (!conversionePossibile(origine.canale.tipo, dest.tipo)) throw new Error("Portale non valido");
  const statoIniziale = statoLottoIniziale(dest.tipo);
  return db.transaction(async (tx) => {
    const [nuovo] = await tx
      .insert(batchPubblicazione)
      .values({
        canaleId: dest.id,
        nome: `${origine.nome?.trim() || `Batch #${origine.id}`} (copia)`.slice(0, 80),
        // Verso un altro portale la riserva minima (solo Catawiki) si spegne nel passaggio.
        impostazioniBatch:
          origine.canale.tipo === dest.tipo
            ? dest.id === origine.canaleId
              ? origine.impostazioniBatch
              : { ...(origine.impostazioniBatch as Record<string, unknown>), riservaMinimaAttiva: false }
            : {},
      })
      .returning();
    if (origine.lotti.length > 0) {
      await tx.insert(batchLotti).values(
        origine.lotti.map((l) => ({
          batchId: nuovo.id,
          skuId: l.skuId,
          statoRiga: statoIniziale,
          override: convertiOverride(l.override, origine.canale.tipo, dest.tipo),
        }))
      );
    }
    return nuovo;
  });
}

export async function getBatchPerCanale(canaleId: number) {
  return db.query.batchPubblicazione.findMany({
    where: (b, { eq }) => eq(b.canaleId, canaleId),
    orderBy: (b, { desc }) => desc(b.createdAt),
    // id per il conteggio lotti nella lista, statoRiga per calcolare quali
    // batch tengono una prenotazione reale (2026-09-25, vedi
    // contaLottiConPrenotazione in src/lib/prenotazione-batch.ts, usato dai
    // controlli esterni cancella/cambia-stato) - dettaglio completo del
    // lotto (sku, override) resta in getBatch()
    with: { lotti: { columns: { id: true, statoRiga: true, consegnatoAt: true, esito: true }, with: { sku: { columns: { skuCode: true } } } } },
  });
}

export async function getBatch(id: number) {
  return db.query.batchPubblicazione.findFirst({
    where: (b, { eq }) => eq(b.id, id),
    with: {
      canale: true,
      lotti: { with: { sku: true } },
    },
  });
}

export async function aggiungiLotti(
  batchId: number,
  voci: { skuId: number; prezzo?: string; riserva?: string }[]
) {
  const batch = await db.query.batchPubblicazione.findFirst({
    where: (b, { eq }) => eq(b.id, batchId),
    with: { canale: true },
  });
  if (!batch) throw new Error("Batch non trovato");
  if (batch.stato !== "bozza") {
    throw new Error("Non si puo' modificare un batch gia' confermato");
  }

  const statoIniziale: "attivo" | "candidato" | "accettato" =
    batch.canale.tipo === "asta_fisica" ? "candidato" : "attivo";

  // Prezzo/riserva evento (2026-09-24, richiesta esplicita utente: "aste
  // online dove potrei voler variare i prezzi per eventi di pubblicazioni
  // particolari" + "le modifiche voglio poterle fare ovunque, sia nel
  // picker che nella lista lotti picked") - se gia' compilati nel picker
  // (SelettoreLottiBatch, solo asta_online), finiscono subito nell'override
  // del lotto appena creato. Stesso campo rieditabile dopo in "Lotti nel
  // batch" (vedi aggiornaOverrideLotto sotto) - mai scritto nel Magazzino,
  // stesso principio della Riserva proposta (asta_fisica).
  await db.insert(batchLotti).values(
    voci.map((v) => {
      const pulito: OverrideLotto = {};
      if (v.prezzo?.trim()) pulito.prezzo = v.prezzo.trim();
      if (v.riserva?.trim()) pulito.riserva = v.riserva.trim();
      return {
        batchId,
        skuId: v.skuId,
        statoRiga: statoIniziale,
        override: Object.keys(pulito).length > 0 ? pulito : null,
      };
    })
  );
}

// Rimuove un lotto da un batch ancora in bozza. Il chiamante (server action)
// verifica lo stato del batch PRIMA di chiamare questa funzione - qui
// nessun controllo di stato, e' una funzione di basso livello.
export async function rimuoviLotto(batchLottoId: number) {
  await db.transaction(async (tx) => {
    const lotti = await tx.select().from(batchLotti).where(eq(batchLotti.id, batchLottoId));
    await rientraConsegnati(tx, lotti);
    await tx.delete(batchLotti).where(eq(batchLotti.id, batchLottoId));
  });
}

// Un lotto consegnato che viene cancellato riporta il pezzo al deposito di partenza
// (2026-12-30): altrimenti resterebbe per sempre nel deposito della casa d'aste. Vale anche
// per i venduti: l'import FP/CV scarica dal deposito aziendale, non da quello dell'asta.
async function rientraConsegnati(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  lotti: { id: number; skuId: number; consegnaDettagli: unknown }[]
) {
  for (const l of lotti) {
    const d = l.consegnaDettagli as ConsegnaDettagli | null;
    if (!d) continue;
    const comune = { skuId: l.skuId, proprietarioId: d.proprietarioId, causale: "rientro_asta_fisica", note: `Rientro lotto batch #${l.id}` };
    await tx.insert(movimentiMagazzino).values([
      { ...comune, ubicazioneId: d.ubicazioneDestinazioneId, quantitaDelta: -d.quantita },
      { ...comune, ubicazioneId: d.ubicazioneOrigineId, quantitaDelta: d.quantita },
    ]);
  }
}

// Segna un lotto "candidato" (solo canali asta_fisica) come "accettato" -
// cioe' la casa d'asta lo ha davvero preso in consegna, e da questo momento
// consuma disponibilita' (vedi impegnatoSql in src/db/queries.ts). Nessun
// controllo di stato batch qui (stesso principio di basso livello di
// rimuoviLotto sopra) - il chiamante verifica canale.tipo/statoRiga prima.
export async function accettaLotto(batchLottoId: number) {
  await db
    .update(batchLotti)
    .set({ statoRiga: "accettato" })
    .where(eq(batchLotti.id, batchLottoId));
}

// Annulla l'accettazione di un lotto (torna da "accettato" a "candidato") -
// 2026-09-24, richiesta esplicita utente: "finche' non colleghiamo le
// vendite, deve essermi permesso liberare il lotto da questo stato". Senza
// questa via d'uscita un lotto accettato per errore (o un accordo saltato
// con la casa d'asta) blocca per sempre sia "Elimina batch" sia "Riporta in
// bozza" sull'intero batch, senza rimedio. Simmetrico ad accettaLotto:
// stesso principio di basso livello, nessun controllo di stato qui - il
// chiamante verifica canale/statoRiga prima. Una volta tornato "candidato"
// non consuma piu' disponibilita' (vedi impegnatoSql).
export async function annullaAccettazione(batchLottoId: number) {
  await db
    .update(batchLotti)
    .set({ statoRiga: "candidato" })
    .where(eq(batchLotti.id, batchLottoId));
}

// Forma dell'override per lotto (jsonb, vedi commento su batchLotti.override
// in schema.ts) - mai scritto nel Magazzino, vive solo per la vita del
// batch. Due usi distinti e mutuamente esclusivi per canale (2026-09-24,
// richiesta esplicita utente):
// - asta_fisica: "riservaProposta" - il valore che PROPONI tu alla casa
//   d'asta, non ha niente a che fare con le riserve/prezzi calcolati dal
//   vecchio Master (CV/FP) ne' con i dati "certi e fissi" del Magazzino.
// - asta_online (Catawiki, Bidspirit, eBay Asta): "prezzo"/"riserva" -
//   valore specifico di QUESTO batch/evento di pubblicazione (es. varia il
//   prezzo per un'asta particolare), anche qui mai scritto sullo sku nel
//   Magazzino, che resta la fonte "certa e fissa".
// "condizione" aggiunta 2026-09-28 (generazione output Catawiki): stesso
// principio usa-e-getta degli altri due campi, editabile per singolo lotto
// nella tabella "Lotti nel batch" (cella CellSelect, vedi pagina batch) -
// vince sempre sulla condizione reale dello sku (livello 3 su livello 1),
// mai scritta sullo sku stesso.
export type OverrideLotto = {
  riservaProposta?: string;
  prezzo?: string;
  riserva?: string;
  condizione?: string;
  // Descrizione modificata solo per questo lotto (2026-10-16): se presente
  // sostituisce la descrizione generata dallo sku nell'output del portale;
  // mai scritta sullo sku. Per ora usata solo da Catawiki.
  descrizione?: string;
};

// Scrive/azzera l'override di un singolo lotto nel batch. Ogni campo vuoto
// (stringa vuota o non passato) viene omesso - se il risultato e' un
// oggetto vuoto si scrive null (nessun override). Nessun controllo di stato
// batch/canale qui (stesso principio di basso livello delle altre funzioni
// di questo file) - il chiamante (server action) verifica canale/stato
// batch prima e decide quali campi passare.
export async function aggiornaOverrideLotto(batchLottoId: number, valori: OverrideLotto) {
  const pulito: OverrideLotto = {};
  if (valori.riservaProposta?.trim()) pulito.riservaProposta = valori.riservaProposta.trim();
  if (valori.prezzo?.trim()) pulito.prezzo = valori.prezzo.trim();
  if (valori.riserva?.trim()) pulito.riserva = valori.riserva.trim();
  if (valori.condizione?.trim()) pulito.condizione = valori.condizione.trim();
  // Questa funzione sostituisce l'intero override: la descrizione per lotto
  // (gestita da un'altra cella) va preservata, non azzerata dal form
  // Prezzo/Riserva.
  const esistente = await db.query.batchLotti.findFirst({
    where: (l, { eq }) => eq(l.id, batchLottoId),
  });
  const descrizione = valori.descrizione?.trim() || (esistente?.override as OverrideLotto | null)?.descrizione;
  if (descrizione) pulito.descrizione = descrizione;
  await db
    .update(batchLotti)
    .set({ override: Object.keys(pulito).length > 0 ? pulito : null })
    .where(eq(batchLotti.id, batchLottoId));
}

// Aggiorna UN SOLO campo dell'override di un lotto, mantenendo intatti gli
// altri gia' presenti (2026-09-28, generazione output Catawiki: celle
// editabili inline Prezzo/Riserva/Condizione nella tabella "Lotti nel
// batch", stile Magazzino - autosave per singola cella, non un form unico
// che invia tutti i campi insieme come aggiornaOverrideLotto sopra, ancora
// in uso per Riserva proposta/asta_fisica e per il picker). Legge
// l'override attuale, sovrascrive/rimuove solo il campo richiesto, riscrive
// l'intero oggetto - stringa vuota rimuove il campo (torna al fallback di
// livello 1), stesso principio di "campo vuoto = nessun override" delle
// altre funzioni di questo file.
export async function aggiornaCampoOverrideLotto(
  batchLottoId: number,
  campo: keyof OverrideLotto,
  valore: string
) {
  const lotto = await db.query.batchLotti.findFirst({
    where: (l, { eq }) => eq(l.id, batchLottoId),
  });
  if (!lotto) throw new Error("Lotto non trovato");

  const attuale = { ...((lotto.override as OverrideLotto | null) ?? {}) };
  const pulito = valore.trim();
  if (pulito) attuale[campo] = pulito;
  else delete attuale[campo];

  await db
    .update(batchLotti)
    .set({ override: Object.keys(attuale).length > 0 ? attuale : null })
    .where(eq(batchLotti.id, batchLottoId));
}

// Riporta un batch (confermato O pubblicato) in bozza. Origine: 2026-09-23
// notte, richiesta esplicita utente ("mi sembra strano non poter gestire i
// batch confermati" - scappatoia semplice finche' non esiste la generazione
// output vera, vedi commento in confermaBatchAction).
// CAMBIO DI ROTTA 2026-09-25 (vedi backlog_ux_FINALIZZATO_2026_09_25_sessione_3
// in claude/09c_python_pubblicazione.yaml, punto 2): rimosso il blocco per
// lotti gia' "accettato" - le transizioni di stato batch (bozza/confermato/
// pubblicato) sono ora LIBERE in qualsiasi direzione. Il cliente ha confermato
// esplicitamente che candidato/accettato resta un asse indipendente, gia'
// gestito e gia' reversibile da Accetta/Annulla accettazione - non serve piu'
// un guard incrociato qui: un lotto puo' restare "accettato" dentro un batch
// tornato in bozza, semplicemente smette di consumare disponibilita' finche'
// il batch non torna confermato (vedi impegnatoSql: conta solo bp.stato =
// 'confermato'). Filosofia esplicitata dal cliente: "e' un picker senza
// modulo vendite agganciato [...] il torna indietro & simili" deve restare
// sempre possibile. Azzera anche lo snapshot: verra' rigenerato alla
// prossima conferma (a meno che non fosse gia' presente, vedi
// cambiaStatoBatch sotto per il caso pubblicato->confermato che lo riusa).
export async function riportaInBozza(batchId: number) {
  const batch = await db.query.batchPubblicazione.findFirst({
    where: (b, { eq }) => eq(b.id, batchId),
  });
  if (!batch) throw new Error("Batch non trovato");
  if (batch.stato === "bozza") {
    throw new Error("Il batch e' gia' in bozza");
  }

  await db
    .update(batchPubblicazione)
    .set({ stato: "bozza", confermatoAt: null, snapshot: null })
    .where(eq(batchPubblicazione.id, batchId));
}

// Cambia lo stato di un batch a UNA qualsiasi delle 3 destinazioni
// (bozza/confermato/pubblicato), in qualsiasi direzione - controllo esterno
// generico (2026-09-25, punto 2 del backlog UX FINALIZZATO, vedi nota
// CAMBIO_DI_ROTTA sopra su riportaInBozza per il testo completo della
// decisione). Usato sia dal controllo "Cambia stato" per singolo batch
// (pagina dettaglio batch e riga della lista batch di un canale) sia dalla
// versione multi-selezione (cambiaStatoBatchMultiplo sotto).
//
// - verso "bozza": equivalente a riportaInBozza sopra (azzera confermatoAt +
//   snapshot).
// - verso "confermato" o "pubblicato": richiede almeno un lotto nel batch
//   (stesso guard gia' in uso in confermaBatchAction, esteso qui a tutte le
//   direzioni che escono da bozza) e uno snapshot valorizzato - se il batch
//   ha gia' uno snapshot (es. sta tornando da pubblicato a confermato, o gia'
//   passato per confermato in precedenza) lo RIUSA cosi' com'e' (mai
//   ricalcolato da dati live, vedi sequenza_operativa_e_batch_2026_09_14),
//   altrimenti costruisce lo stesso snapshot minimo placeholder gia' in uso
//   in confermaBatchAction (solo elenco skuId/skuCode - la risoluzione vera
//   dei 3 livelli arriva con la generazione output, ancora da costruire).
export async function cambiaStatoBatch(
  batchId: number,
  nuovoStato: "bozza" | "confermato" | "pubblicato"
) {
  const batch = await db.query.batchPubblicazione.findFirst({
    where: (b, { eq }) => eq(b.id, batchId),
    with: { lotti: { with: { sku: { columns: { skuCode: true } } } } },
  });
  if (!batch) throw new Error("Batch non trovato");
  if (batch.stato === nuovoStato) return batch;

  if (nuovoStato === "bozza") {
    await db
      .update(batchPubblicazione)
      .set({ stato: "bozza", confermatoAt: null, snapshot: null })
      .where(eq(batchPubblicazione.id, batchId));
    return;
  }

  if (batch.lotti.length === 0) {
    throw new Error("Aggiungi almeno un lotto prima di portare il batch fuori da bozza");
  }
  const snapshot =
    batch.snapshot ?? {
      creato_il: new Date().toISOString(),
      lotti: batch.lotti.map((l) => ({ skuId: l.skuId, skuCode: l.sku.skuCode })),
    };

  await db
    .update(batchPubblicazione)
    .set({
      stato: nuovoStato,
      confermatoAt: batch.confermatoAt ?? new Date(),
      snapshot,
    })
    .where(eq(batchPubblicazione.id, batchId));
}

export async function confermaBatch(batchId: number, snapshot: unknown) {
  const batch = await db.query.batchPubblicazione.findFirst({
    where: (b, { eq }) => eq(b.id, batchId),
  });
  if (!batch) throw new Error("Batch non trovato");
  if (batch.stato !== "bozza") {
    throw new Error("Batch gia' confermato o pubblicato");
  }

  await db
    .update(batchPubblicazione)
    .set({ stato: "confermato", snapshot, confermatoAt: new Date() })
    .where(eq(batchPubblicazione.id, batchId));
}

export async function segnaBatchPubblicato(batchId: number) {
  await db
    .update(batchPubblicazione)
    .set({ stato: "pubblicato" })
    .where(eq(batchPubblicazione.id, batchId));
}

// Scrive le impostazioni di livello batch (2026-09-28, generazione output
// Catawiki: profiloSpedizione/riservaAttiva/modificatorePrezzoPercentuale/
// modificatoreRiservaEur/messaggioEsperto, vedi ImpostazioniBatchCatawiki in
// src/lib/catawiki-resolver.ts) - jsonb generico, non tipizzato qui (il
// chiamante passa gia' l'oggetto tipato per il canale corretto): stesso
// principio di snapshot, un solo campo jsonb per tutti i tipi di canale,
// forma diversa a seconda di canale.tipo. Nessun controllo di stato batch
// qui (basso livello, stesso principio delle altre funzioni di questo
// file) - il chiamante verifica che il batch sia ancora modificabile
// (bozza o confermato, MAI pubblicato) prima di chiamare questa funzione.
export async function aggiornaImpostazioniBatch(batchId: number, impostazioni: Record<string, unknown>) {
  await db
    .update(batchPubblicazione)
    .set({ impostazioniBatch: impostazioni })
    .where(eq(batchPubblicazione.id, batchId));
}

// --- Consegna/Annulla consegna/Rientro (solo asta_fisica, 2026-09-25,
// sessione 5) -------------------------------------------------------------
// Flusso reale case d'asta fisiche (Cambi/Bolaffi/Wannenes/Libero):
// candidato -> Accetta -> accettato -> Consegna -> accettato + consegnatoAt
// (badge "Consegnato" in piu', nessun nuovo stato riga) -> o Annulla consegna
// (torna accettato senza consegnatoAt) o Rientro (rimuove il lotto dal
// batch, il pezzo e' tornato indietro invenduto/ritirato).
export type ConsegnaDettagli = {
  proprietarioId: number;
  ubicazioneOrigineId: number;
  ubicazioneDestinazioneId: number;
  quantita: number;
};

// Sposta fisicamente `quantita` unita' (proprietario scelto) dall'ubicazione di
// origine a quella di destinazione (di norma la casa d'asta stessa) e segna
// il lotto come consegnato. SCELTA GUIDATA MANUALE (confermato dal cliente
// 2026-09-25 dopo il rischio segnalato): nessun automatismo indovina "dove
// si trova adesso" un sku - puo' essere splittato su piu' ubicazioni/
// proprieta' nel Registro Movimenti, che non ha un concetto di "ubicazione
// attuale unica". L'operatore sceglie origine/destinazione, il form li
// precompila da saldi reali (vedi getSaldiSkuPerUbicazione in
// src/db/queries.ts). Registra DUE righe movimenti (uscita+entrata, MAI un
// campo quantita' sovrascritto, stesso principio del Registro Movimenti) piu'
// consegnaDettagli su batch_lotti - serve SOLO per poter invertire
// esattamente lo stesso movimento da Annulla consegna/Rientro, mai
// ricalcolato/indovinato di nuovo. Nessun controllo di stato qui (batch/
// canale/statoRiga "accettato") - il chiamante (server action) verifica
// prima, stesso principio di basso livello delle altre funzioni di questo
// file.
export async function consegnaLotto(
  batchLottoId: number,
  skuId: number,
  dettagli: ConsegnaDettagli
) {
  await db.transaction(async (tx) => {
    await tx.insert(movimentiMagazzino).values([
      {
        skuId,
        proprietarioId: dettagli.proprietarioId,
        ubicazioneId: dettagli.ubicazioneOrigineId,
        causale: "consegna_asta_fisica",
        quantitaDelta: -dettagli.quantita,
        note: `Consegna lotto batch #${batchLottoId}`,
      },
      {
        skuId,
        proprietarioId: dettagli.proprietarioId,
        ubicazioneId: dettagli.ubicazioneDestinazioneId,
        causale: "consegna_asta_fisica",
        quantitaDelta: dettagli.quantita,
        note: `Consegna lotto batch #${batchLottoId}`,
      },
    ]);
    await tx
      .update(batchLotti)
      .set({ consegnatoAt: new Date(), consegnaDettagli: dettagli })
      .where(eq(batchLotti.id, batchLottoId));
  });
}

// "Ho cliccato Consegna per errore" (2026-09-25, richiesta esplicita
// utente). Inverte ESATTAMENTE il movimento fatto da consegnaLotto (stessi
// proprieta'/ubicazioni/quantita' presi da consegnaDettagli, mai
// ricalcolati), azzera consegnatoAt/consegnaDettagli. statoRiga NON cambia
// (resta "accettato" - quell'asse e' gestito da accettaLotto/
// annullaAccettazione sopra, indipendente da questo).
export async function annullaConsegna(
  batchLottoId: number,
  skuId: number,
  dettagli: ConsegnaDettagli
) {
  await db.transaction(async (tx) => {
    await tx.insert(movimentiMagazzino).values([
      {
        skuId,
        proprietarioId: dettagli.proprietarioId,
        ubicazioneId: dettagli.ubicazioneDestinazioneId,
        causale: "annulla_consegna_asta_fisica",
        quantitaDelta: -dettagli.quantita,
        note: `Annulla consegna lotto batch #${batchLottoId}`,
      },
      {
        skuId,
        proprietarioId: dettagli.proprietarioId,
        ubicazioneId: dettagli.ubicazioneOrigineId,
        causale: "annulla_consegna_asta_fisica",
        quantitaDelta: dettagli.quantita,
        note: `Annulla consegna lotto batch #${batchLottoId}`,
      },
    ]);
    await tx
      .update(batchLotti)
      .set({ consegnatoAt: null, consegnaDettagli: null })
      .where(eq(batchLotti.id, batchLottoId));
  });
}

// Rientro: la casa d'asta restituisce il pezzo (invenduto/ritirato) - "il
// rientro cancella il lotto" (2026-09-25, richiesta esplicita utente),
// stesso principio gia' in uso per Rimuovi/Elimina batch: nessun vincolo
// strutturale che lascia lotti "appesi". Se il lotto era stato consegnato
// (dettagli valorizzato, passato dal chiamante) inverte anche il movimento
// fisico PRIMA di cancellare la riga - altrimenti (mai consegnato
// fisicamente, solo accettato) cancella e basta. Nessun controllo di stato
// qui - il chiamante verifica statoRiga "accettato" prima.
export async function rientroLotto(
  batchLottoId: number,
  skuId: number,
  dettagli: ConsegnaDettagli | null
) {
  await db.transaction(async (tx) => {
    if (dettagli) {
      await tx.insert(movimentiMagazzino).values([
        {
          skuId,
          proprietarioId: dettagli.proprietarioId,
          ubicazioneId: dettagli.ubicazioneDestinazioneId,
          causale: "rientro_asta_fisica",
          quantitaDelta: -dettagli.quantita,
          note: `Rientro lotto batch #${batchLottoId}`,
        },
        {
          skuId,
          proprietarioId: dettagli.proprietarioId,
          ubicazioneId: dettagli.ubicazioneOrigineId,
          causale: "rientro_asta_fisica",
          quantitaDelta: dettagli.quantita,
          note: `Rientro lotto batch #${batchLottoId}`,
        },
      ]);
    }
    await tx.delete(batchLotti).where(eq(batchLotti.id, batchLottoId));
  });
}

// Elimina un batch in QUALSIASI stato (bozza/confermato/pubblicato), SENZA
// ECCEZIONI - regola allentata una prima volta il 2026-09-24 (permesso fuori
// da bozza, ma ancora bloccato se un lotto era "accettato" da un'asta
// fisica), poi CAMBIO DI ROTTA ESPLICITO il 2026-09-25 (vedi
// backlog_ux_FINALIZZATO_2026_09_25_sessione_3 in
// claude/09c_python_pubblicazione.yaml, punto 2, confermato dal cliente con
// "confermo che sostituisci"): la cancellazione non e' PIU' MAI bloccata,
// nemmeno con lotti "accettato" - cascade-elimina sempre anche le righe
// batch_lotti, nessun lotto puo' restare "appeso" per vincolo strutturale.
// Questo libera automaticamente qualsiasi prenotazione quei lotti tenevano
// (vedi impegnatoSql, che conta solo i batch_lotti ancora esistenti).
// Il chiamante (server action, poi UI) e' responsabile di mostrare
// l'AVVISO NON BLOCCANTE con conferma esplicita PRIMA di chiamare questa
// funzione quando il batch tiene ancora una prenotazione reale (vedi
// contaLottiConPrenotazione in src/lib/prenotazione-batch.ts) - qui nessun
// controllo, nessuna eccezione: filosofia esplicitata dal cliente, "e' un
// picker senza modulo vendite agganciato [...] permettiamo con le dovute
// sicurezze, il torna indietro & simili" - le sicurezze sono avvisi, non
// blocchi duri.
// batch_lotti non ha onDelete cascade sullo schema (vedi schema.ts) -
// cancellazione manuale delle righe figlie prima del batch, dentro una
// transazione (stesso pattern gia' in uso in src/app/magazzino/actions.ts).
export async function eliminaBatch(batchId: number) {
  const batch = await db.query.batchPubblicazione.findFirst({
    where: (b, { eq }) => eq(b.id, batchId),
  });
  if (!batch) throw new Error("Batch non trovato");

  await db.transaction(async (tx) => {
    await rientraConsegnati(tx, await tx.select().from(batchLotti).where(eq(batchLotti.batchId, batchId)));
    await tx.delete(batchLotti).where(eq(batchLotti.batchId, batchId));
    await tx.delete(batchPubblicazione).where(eq(batchPubblicazione.id, batchId));
  });
}

// Colonne del PDF delle aste fisiche, per portale (2026-11-25): stanno in
// canali.impostazioni.pdfColonne, senza toccare le altre impostazioni del canale.
export async function salvaColonnePdfCanale(canaleId: number, config: { colonne: string[]; libere: string[] }) {
  const c = await getCanaleById(canaleId);
  if (!c) throw new Error("Portale non trovato");
  const nuove = { ...((c.impostazioni ?? {}) as Record<string, unknown>), pdfColonne: config };
  await db.update(canali).set({ impostazioni: nuove }).where(eq(canali.id, canaleId));
}
