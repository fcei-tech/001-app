import { and, eq } from "drizzle-orm";
import { db } from "./index";
import { esposizioneCanale, impostazioniApp, sku, storicoPortale } from "./schema";
import { getRegolePrezzi } from "./impostazioni-app-queries";
import { prezzoPerPortale } from "@/lib/esposizione";
import { abbina, candidatiPer, type Annuncio, type AnnuncioLetto, type ElencoSubito, type SkuAbbinabile } from "@/lib/subito-allinea";

// L'elenco letto da Subito sta in impostazioni_app (nessuna tabella nuova); il
// legame con lo sku sta nel registro dei portali (esposizione_canale.id_portale).
export const CHIAVE_ELENCO = "subito_elenco";
// Un annuncio appena pubblicato puo' non essere ancora in elenco (revisione
// di Subito): per 3 giorni resta online, per non ripubblicarlo doppio.
const ATTESA_REVISIONE = 3 * 24 * 60 * 60 * 1000;

export async function getElencoSubito(): Promise<ElencoSubito | null> {
  const riga = await db.query.impostazioniApp.findFirst({ where: eq(impostazioniApp.chiave, CHIAVE_ELENCO) });
  const v = riga?.valore as ElencoSubito | undefined;
  return v && Array.isArray(v.annunci) ? v : null;
}

async function getSkuAbbinabili() {
  const [righe, regole] = await Promise.all([db.select().from(sku), getRegolePrezzi()]);
  return righe
    .filter((s) => s.skuCode !== "IGNORA")
    .map((s) => ({
      id: s.id,
      skuCode: s.skuCode,
      artista: s.artista,
      opera: s.opera,
      prezzo: prezzoPerPortale("Subito", s, regole),
      misure: s.larghezza && s.altezza ? `${Number(s.larghezza)}x${Number(s.altezza)} cm` : "",
    }));
}

async function prepara(canaleId: number, letti: AnnuncioLetto[]) {
  const [skus, registro, prima] = await Promise.all([
    getSkuAbbinabili(),
    db.select().from(esposizioneCanale).where(eq(esposizioneCanale.canaleId, canaleId)),
    getElencoSubito(),
  ]);
  // Gli annunci tolti possono comparire ancora per un po' come "Cancellato".
  const rimossi = new Set(prima?.rimossi ?? []);
  const validi = letti.filter((a) => !rimossi.has(a.id));
  const noti = new Map<string, { skuId: number | null; ignorato?: boolean; scollegati?: number[]; link?: string }>();
  for (const a of prima?.annunci ?? []) noti.set(a.id, a);
  for (const r of registro) if (r.idPortale) noti.set(r.idPortale, { ...noti.get(r.idPortale), skuId: r.skuId });
  const annunci = abbina(validi, skus, noti);
  const collegati = new Set(annunci.flatMap((a) => (a.skuId === null ? [] : [a.skuId])));
  // Segnati online in BATCH ma senza annuncio nell'elenco appena letto.
  const recente = (r: (typeof registro)[number]) => !!r.idPortale && Date.now() - r.aggiornatoAt.getTime() < ATTESA_REVISIONE;
  const inElenco = new Set(validi.map((a) => a.id));
  const spariti = registro.filter((r) => r.inVetrina && !collegati.has(r.skuId) && !(recente(r) && !inElenco.has(r.idPortale!)));
  return { annunci, spariti, registro, rimossi: [...rimossi] };
}

export type AnteprimaElenco = { letti: number; collegati: number; daCollegare: number; nonPiuOnline: number; primaOnline: number };

export async function anteprimaElenco(canaleId: number, letti: AnnuncioLetto[]): Promise<AnteprimaElenco> {
  const { annunci, spariti, registro } = await prepara(canaleId, letti);
  return {
    letti: annunci.length,
    collegati: annunci.filter((a) => a.skuId !== null).length,
    daCollegare: annunci.filter((a) => a.skuId === null && !a.ignorato).length,
    nonPiuOnline: spariti.length,
    primaOnline: registro.filter((r) => r.inVetrina).length,
  };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function segnaOnline(tx: Tx, canaleId: number, skuId: number, a: Annuncio) {
  const valori = {
    quantitaCaricata: 1,
    prezzoCaricato: a.prezzo === null ? null : a.prezzo.toFixed(2),
    inVetrina: true,
    idPortale: a.id,
    titoloPortale: a.titolo,
    aggiornatoAt: new Date(),
  };
  await tx
    .insert(esposizioneCanale)
    .values({ skuId, canaleId, ...valori })
    .onConflictDoUpdate({ target: [esposizioneCanale.skuId, esposizioneCanale.canaleId], set: valori });
}

async function salvaElenco(tx: Tx, elenco: ElencoSubito) {
  await tx
    .insert(impostazioniApp)
    .values({ chiave: CHIAVE_ELENCO, valore: elenco })
    .onConflictDoUpdate({ target: impostazioniApp.chiave, set: { valore: elenco, updatedAt: new Date() } });
}

export async function applicaElenco(canaleId: number, letti: AnnuncioLetto[]): Promise<AnteprimaElenco> {
  const riepilogo = await anteprimaElenco(canaleId, letti);
  const { annunci, spariti, rimossi } = await prepara(canaleId, letti);
  await db.transaction(async (tx) => {
    for (const r of spariti) {
      await tx
        .update(esposizioneCanale)
        .set({ inVetrina: false, quantitaCaricata: 0, idPortale: null, titoloPortale: null, aggiornatoAt: new Date() })
        .where(and(eq(esposizioneCanale.skuId, r.skuId), eq(esposizioneCanale.canaleId, canaleId)));
      await tx.insert(storicoPortale).values({ canaleId, skuId: r.skuId, azione: "archiviato", dettaglio: "Non presente nell'elenco Subito" });
    }
    for (const a of annunci) if (a.skuId !== null) await segnaOnline(tx, canaleId, a.skuId, a);
    await salvaElenco(tx, { lettoIl: new Date().toISOString(), annunci, rimossi });
  });
  return riepilogo;
}

export type ScelteCandidato = Pick<SkuAbbinabile, "id" | "skuCode" | "artista" | "opera" | "prezzo"> & { misure: string };
export type AnnuncioDaCollegare = Annuncio & { candidati: ScelteCandidato[] };

export async function getDaCollegare(): Promise<AnnuncioDaCollegare[]> {
  const elenco = await getElencoSubito();
  const aperti = (elenco?.annunci ?? []).filter((a) => a.skuId === null && !a.ignorato);
  if (aperti.length === 0) return [];
  const skus = await getSkuAbbinabili();
  const collegati = new Set(elenco!.annunci.map((a) => a.skuId));
  const perId = new Map(skus.map((s) => [s.id, s]));
  const candidati = candidatiPer(aperti, skus.filter((s) => !collegati.has(s.id)));
  return aperti.map((a) => ({ ...a, candidati: (candidati.get(a.id) ?? []).slice(0, 4).map((c) => perId.get(c.skuId)!) }));
}

// codice = sku scelto; null = "non e' in BATCH".
export async function collegaAnnuncio(canaleId: number, idAnnuncio: string, codice: string | null): Promise<{ ok: boolean; errore?: string }> {
  const elenco = await getElencoSubito();
  const annuncio = elenco?.annunci.find((a) => a.id === idAnnuncio);
  if (!elenco || !annuncio) return { ok: false, errore: "Annuncio non trovato: ricarica l'elenco." };
  let skuId: number | null = null;
  if (codice !== null) {
    const cercato = codice.trim().toLowerCase();
    const trovato = (await db.select({ id: sku.id, skuCode: sku.skuCode }).from(sku)).find((s) => s.skuCode.toLowerCase() === cercato);
    if (!trovato) return { ok: false, errore: `Sku "${codice.trim()}" non trovato.` };
    if (elenco.annunci.some((a) => a.skuId === trovato.id)) {
      return { ok: false, errore: "Questo sku ha gia' un annuncio collegato: questo potrebbe essere un doppione." };
    }
    skuId = trovato.id;
  }
  const aggiornato: Annuncio = { ...annuncio, skuId, ignorato: codice === null };
  await db.transaction(async (tx) => {
    if (skuId !== null) await segnaOnline(tx, canaleId, skuId, aggiornato);
    await salvaElenco(tx, { ...elenco, annunci: elenco.annunci.map((a) => (a.id === idAnnuncio ? aggiornato : a)) });
  });
  return { ok: true };
}

// Toglie un collegamento sbagliato: cambia solo quello che BATCH si e' segnato,
// su Subito non succede niente. L'annuncio torna tra quelli da collegare.
export async function scollegaSku(canaleId: number, skuId: number): Promise<{ ok: boolean; errore?: string }> {
  const dove = and(eq(esposizioneCanale.skuId, skuId), eq(esposizioneCanale.canaleId, canaleId));
  const [riga] = await db.select().from(esposizioneCanale).where(dove);
  const elenco = await getElencoSubito();
  if (!riga?.idPortale) return { ok: false, errore: "Questo sku non ha un annuncio collegato." };
  await db.transaction(async (tx) => {
    await tx
      .update(esposizioneCanale)
      .set({ inVetrina: false, quantitaCaricata: 0, prezzoCaricato: null, idPortale: null, titoloPortale: null, aggiornatoAt: new Date() })
      .where(dove);
    await tx.insert(storicoPortale).values({ canaleId, skuId, azione: "archiviato", dettaglio: "Annuncio Subito scollegato (resta online)" });
    if (elenco) {
      await salvaElenco(tx, {
        ...elenco,
        annunci: elenco.annunci.map((a) =>
          a.id === riga.idPortale || a.skuId === skuId ? { ...a, skuId: null, scollegati: [...(a.scollegati ?? []), skuId] } : a
        ),
      });
    }
  });
  return { ok: true };
}
