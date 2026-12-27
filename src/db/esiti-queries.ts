// Esiti dei lotti Catawiki: anteprima e applicazione (2026-12-16).
// BATCH non tocca MAI il Magazzino: qui si scrivono solo le colonne esito di batch_lotti
// (e, per i lotti gia' in asta che BATCH non conosceva, un batch "Importati dal portale").
// Regole decise: gli import non cancellano mai batch o lotti; la fonte "portale" vince su
// "manuale" e "stima"; un venduto non torna "in asta".
import { eq, inArray, sql } from "drizzle-orm";
import { vendutoApertoSql } from "./queries";
import { db } from "./index";
import { batchLotti, batchPubblicazione, canali, sku } from "./schema";
import { normalizzaArtistaCatawiki } from "@/lib/catawiki-config";
import type { EsitoLotto, RigaEsito } from "@/lib/esiti-import";

export type RigaNonAbbinata = {
  chiave: string; // identifica la riga lato interfaccia
  riga: number;
  numeroLotto: string | null;
  titolo: string | null;
  stato: EsitoLotto;
  motivo: string;
  // Sku possibili quando il titolo corrisponde a piu' sku (misure o supporti diversi).
  candidati: string[];
  // Per ogni candidato: codice, misura e supporto, cosi' si sceglie guardando (2026-12-22).
  dettaglioCandidati: { codice: string; misura: string; supporto: string }[];
};

export type RiepilogoEsiti = {
  totale: number;
  daAggiornare: number; // lotti gia' in un batch
  daAggiungere: number; // in asta ma sconosciuti a BATCH: finiscono nel batch "Importati dal portale"
  nulla: number; // concluse e senza lotto in BATCH: non c'e' niente da liberare
  dalTitolo: number; // righe abbinate allo sku dal titolo (artista - opera)
  // Effetto sugli sku se si conferma (solo righe abbinate a un lotto o da registrare):
  effetti: { inAsta: number; liberati: number; venduti: number };
  nonAbbinate: RigaNonAbbinata[];
  perStato: Record<EsitoLotto, number>;
  // Solo "situazione attuale": lotti dei batch inviati che non sono piu' in asta e non risultano venduti.
  // Tornano liberi, ma solo se non restano lotti in asta con piu' sku possibili (bloccato = no).
  invenduti: { daLiberare: number; bloccato: boolean; elenco: LottoDaLiberare[] };
};

// Un lotto che la "situazione attuale" renderebbe libero. maiVisto = BATCH non ha mai letto il suo
// numero sul portale: di solito e' un batch confermato e non ancora caricato su Catawiki.
export type LottoDaLiberare = { id: number; codice: string; maiVisto: boolean };

export const CHIAVE_RIGA = (r: RigaEsito) => `${r.riga}`;

type MappaSku = Map<string, number>;

// Minuscolo, senza accenti, solo lettere e cifre.
function normTitolo(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

// "70.0" x "100.0" -> "70x100" (cm). Vuoto se manca una delle due misure.
function misuraSku(larghezza: string | null, altezza: string | null): string {
  const num = (v: string | null) => (v === null || v === "" || !Number.isFinite(Number(v)) ? "" : String(Number(v)));
  const l = num(larghezza);
  const a = num(altezza);
  return l && a ? `${l}x${a}` : "";
}

async function caricaMappe() {
  const righeSku = await db
    .select({ id: sku.id, codice: sku.skuCode, artista: sku.artista, opera: sku.opera, larghezza: sku.larghezza, altezza: sku.altezza, supporto: sku.supporto })
    .from(sku);
  const perCodice: MappaSku = new Map(righeSku.map((s) => [s.codice.toUpperCase(), s.id]));
  // Titolo Catawiki = "artista - opera": stessa stringa di artista e opera dello sku, senza accenti ne' simboli.
  const perTitolo = new Map<string, { id: number; codice: string; misura: string; supporto: string }[]>();
  for (const s of righeSku) {
    // Su Catawiki l'artista generico (Anonimo, Sconosciuto...) diventa "Anonymous": si prova anche quella forma.
    const chiavi = new Set([normTitolo(`${s.artista}${s.opera}`), normTitolo(`${normalizzaArtistaCatawiki(s.artista)}${s.opera}`)]);
    for (const k of chiavi) {
      if (!k) continue;
      const l = perTitolo.get(k) ?? [];
      l.push({ id: s.id, codice: s.codice, misura: misuraSku(s.larghezza, s.altezza), supporto: s.supporto ?? "" });
      perTitolo.set(k, l);
    }
  }
  const lotti = await db
    .select({
      id: batchLotti.id,
      skuId: batchLotti.skuId,
      batchId: batchLotti.batchId,
      numero: batchLotti.numeroLottoPortale,
      esito: batchLotti.esito,
      stato: batchPubblicazione.stato,
      creato: batchLotti.createdAt,
      confermato: batchPubblicazione.confermatoAt,
      statoRiga: batchLotti.statoRiga,
      nomeCanale: canali.nome,
    })
    .from(batchLotti)
    .innerJoin(batchPubblicazione, eq(batchPubblicazione.id, batchLotti.batchId))
    .innerJoin(canali, eq(canali.id, batchPubblicazione.canaleId))
    .where(eq(canali.nome, "Catawiki"));
  const perNumero = new Map<string, (typeof lotti)[number]>();
  for (const l of lotti) if (l.numero) perNumero.set(l.numero, l);
  return { perCodice, perTitolo, lotti, perNumero };
}

type Piano =
  | { tipo: "aggiorna"; riga: RigaEsito; lottoId: number; dalTitolo?: boolean }
  | { tipo: "aggiungi"; riga: RigaEsito; skuId: number; dalTitolo?: boolean }
  | { tipo: "nulla"; riga: RigaEsito; dalTitolo?: boolean };

// Decide cosa fare di ogni riga. Usata sia dall'anteprima sia dall'applicazione,
// cosi' le due non possono divergere.
// Le righe ancora in asta scelgono per prime il loro lotto, poi i venduti, poi le altre: cosi' un
// vecchio esito dello stesso sku non prende il posto del lotto che e' online adesso (2026-12-27).
const PRECEDENZA: Record<EsitoLotto, number> = { in_asta: 0, venduto: 1, non_venduto: 2, scaduto: 2, annullato: 2 };

// Un'asta chiusa prima che il lotto partisse da BATCH non puo' essere quel lotto. Nella "situazione
// attuale" un esito senza data non si prende nessun lotto senza numero (se non c'e' piu', torna libero
// comunque); con "Importa esiti" resta come prima.
function puoEssereQuelLotto(r: RigaEsito, lotto: { creato: Date; confermato: Date | null }, situazione: boolean): boolean {
  if (r.stato === "in_asta") return true;
  if (!r.data) return !situazione;
  const partito = Math.max(lotto.creato.getTime(), lotto.confermato?.getTime() ?? 0);
  return new Date(r.data).getTime() > partito;
}

async function costruisciPiano(righe: RigaEsito[], manuali: Record<string, string>, situazione: boolean) {
  const { perCodice, perTitolo, lotti, perNumero } = await caricaMappe();
  const piano: Piano[] = [];
  const nonAbbinate: RigaNonAbbinata[] = [];
  // Un numero lotto compare una volta sola: vale l'ultima riga del file.
  const viste = new Map<string, RigaEsito>();
  const senzaNumero: RigaEsito[] = [];
  for (const r of righe) {
    if (r.numeroLotto) viste.set(r.numeroLotto, r);
    else senzaNumero.push(r);
  }
  const unici = [...viste.values(), ...senzaNumero].sort((a, b) => PRECEDENZA[a.stato] - PRECEDENZA[b.stato]);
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
    let codice = (r.sku ?? manuali[chiave] ?? "").trim().toUpperCase();
    let skuId = codice ? perCodice.get(codice) : undefined;
    let dalTitolo = false;
    let candidati: string[] = [];
    let dettaglioCandidati: { codice: string; misura: string; supporto: string }[] = [];
    // Nessuno sku scritto: provo con il titolo (artista - opera). Un solo sku = abbinato;
    // piu' sku (misure/supporti diversi) = li propongo e scegli tu.
    if (!codice && r.titolo) {
      const trovati = perTitolo.get(normTitolo(r.titolo.replace(/\s+-\s+/, ""))) ?? [];
      if (trovati.length === 1) {
        skuId = trovati[0].id;
        codice = trovati[0].codice.toUpperCase();
        dalTitolo = true;
      } else if (trovati.length > 1) {
        candidati = trovati.map((t) => t.codice).slice(0, 6);
        dettaglioCandidati = trovati.slice(0, 6).map((t) => ({ codice: t.codice, misura: t.misura, supporto: t.supporto }));
      }
    }
    if (!skuId) {
      // Chiedono aiuto i lotti in asta e i venduti (impegnano uno sku); un invenduto sconosciuto non ha
      // nulla da liberare, e un venduto di cui non si trova nessuno sku non si puo' abbinare.
      if (r.stato === "in_asta" || (r.stato === "venduto" && candidati.length > 0)) {
        nonAbbinate.push({
          chiave,
          riga: r.riga,
          numeroLotto: r.numeroLotto,
          titolo: r.titolo,
          stato: r.stato,
          motivo: codice ? `sku "${codice}" non trovato` : candidati.length ? "titolo valido per piu' sku" : "sku non trovato dal titolo",
          candidati,
          dettaglioCandidati,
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
          l.statoRiga === "attivo" &&
          (l.stato === "pubblicato" || l.stato === "confermato") &&
          (l.esito === null || l.esito === "in_asta") &&
          puoEssereQuelLotto(r, l, situazione)
      )
      .sort((a, b) => b.creato.getTime() - a.creato.getTime())[0];
    if (candidato) {
      piano.push({ tipo: "aggiorna", riga: { ...r, sku: codice }, lottoId: candidato.id, dalTitolo });
      giaAssegnati.add(candidato.id);
      continue;
    }
    // 4) sconosciuto a BATCH: si registrano i lotti in asta e i venduti (impegnano lo sku, i venduti
    //    finche' il pezzo non esce dal Magazzino); un invenduto senza lotto non ha nulla da liberare.
    if (r.stato === "in_asta" || r.stato === "venduto") piano.push({ tipo: "aggiungi", riga: { ...r, sku: codice }, skuId, dalTitolo });
    else piano.push({ tipo: "nulla", riga: r, dalTitolo });
  }
  return { piano, nonAbbinate };
}

// Lotti Catawiki dei batch pronti/inviati ancora "aperti" (senza esito o in asta) che il file non nomina:
// sono finiti senza vendita (o la vendita non e' ancora stata importata).
async function lottiNonPiuInAsta(piano: Piano[]): Promise<LottoDaLiberare[]> {
  const trattati = new Set(piano.filter((p): p is Extract<Piano, { tipo: "aggiorna" }> => p.tipo === "aggiorna").map((p) => p.lottoId));
  const aperti = await db
    .select({ id: batchLotti.id, codice: sku.skuCode, numero: batchLotti.numeroLottoPortale })
    .from(batchLotti)
    .innerJoin(sku, eq(sku.id, batchLotti.skuId))
    .innerJoin(batchPubblicazione, eq(batchPubblicazione.id, batchLotti.batchId))
    .innerJoin(canali, eq(canali.id, batchPubblicazione.canaleId))
    .where(
      sql`${canali.nome} = 'Catawiki' and ${batchPubblicazione.stato} in ('confermato', 'pubblicato') and ${batchLotti.statoRiga} = 'attivo' and (${batchLotti.esito} is null or ${batchLotti.esito} = 'in_asta')`
    );
  return aperti
    .filter((a) => !trattati.has(a.id))
    .map((a) => ({ id: a.id, codice: a.codice, maiVisto: !a.numero }))
    .sort((a, b) => a.codice.localeCompare(b.codice) || a.id - b.id);
}

// Situazione attuale (2026-12-22): il file porta tutti gli stati (in asta, venduto, non venduto, annullato).
// La liberazione dei lotti spariti dal file si ferma solo se resta una riga in asta o venduta con piu' sku
// possibili: potrebbe essere un nostro lotto, e lo libereremmo per errore. Un invenduto o annullato dubbio non blocca.
function liberazioneBloccata(nonAbbinate: RigaNonAbbinata[]): boolean {
  return nonAbbinate.some((n) => n.candidati.length > 0 && (n.stato === "in_asta" || n.stato === "venduto"));
}

export async function anteprimaEsiti(
  righeFile: RigaEsito[],
  manuali: Record<string, string> = {},
  soloInAsta = false
): Promise<RiepilogoEsiti> {
  const righe = righeFile;
  const { piano, nonAbbinate } = await costruisciPiano(righe, manuali, soloInAsta);
  const elenco = soloInAsta ? await lottiNonPiuInAsta(piano) : [];
  const perStato: Record<EsitoLotto, number> = { in_asta: 0, venduto: 0, non_venduto: 0, scaduto: 0, annullato: 0 };
  for (const r of righeFile) perStato[r.stato] += 1;
  return {
    totale: righeFile.length,
    daAggiornare: piano.filter((p) => p.tipo === "aggiorna").length,
    daAggiungere: piano.filter((p) => p.tipo === "aggiungi").length,
    nulla: piano.filter((p) => p.tipo === "nulla").length,
    dalTitolo: piano.filter((p) => p.dalTitolo).length,
    effetti: {
      inAsta: piano.filter((p) => p.tipo !== "nulla" && p.riga.stato === "in_asta").length,
      liberati: piano.filter(
        (p) => p.tipo !== "nulla" && (p.riga.stato === "non_venduto" || p.riga.stato === "scaduto" || p.riga.stato === "annullato")
      ).length,
      venduti: piano.filter((p) => p.tipo !== "nulla" && p.riga.stato === "venduto").length,
    },
    nonAbbinate,
    perStato,
    invenduti: { daLiberare: elenco.length, bloccato: liberazioneBloccata(nonAbbinate), elenco },
  };
}

export type RisultatoApplica = { aggiornati: number; aggiunti: number; nonAbbinati: number; liberati: number; batchImportatiId: number | null };

export async function applicaEsiti(
  righeFile: RigaEsito[],
  manuali: Record<string, string> = {},
  soloInAsta = false
): Promise<RisultatoApplica> {
  const righe = righeFile;
  const { piano, nonAbbinate } = await costruisciPiano(righe, manuali, soloInAsta);
  // Situazione attuale: cio' che non e' piu' in asta e non e' venduto torna libero. Non si fa se restano
  // lotti in asta con piu' sku possibili: uno di quelli potrebbe essere un nostro lotto, e lo libereremmo per errore.
  // (Un lotto "sku non trovato" non puo' essere nostro: senza sku non c'e' nessun lotto in BATCH.)
  const daLiberare =
    soloInAsta && !liberazioneBloccata(nonAbbinate) ? (await lottiNonPiuInAsta(piano)).map((l) => l.id) : [];
  let liberati = 0;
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
            ...(p.riga.data ? { esitoData: new Date(p.riga.data) } : {}),
            ...(p.riga.numeroLotto ? { numeroLottoPortale: p.riga.numeroLotto } : {}),
            ...(p.riga.prezzo !== null ? { esitoPrezzo: String(p.riga.prezzo) } : {}),
          })
          .where(eq(batchLotti.id, p.lottoId));
        aggiornati += 1;
      } else if (p.tipo === "aggiungi") {
        if (batchImportatiId === null) {
          // Un solo batch "Importati dal portale": si riusa il piu' recente, se c'e' gia'.
          const esistente = await tx
            .select({ id: batchPubblicazione.id })
            .from(batchPubblicazione)
            .where(sql`${batchPubblicazione.canaleId} = ${canale.id} and ${batchPubblicazione.nome} like 'Importati dal portale%'`)
            .orderBy(sql`${batchPubblicazione.createdAt} desc, ${batchPubblicazione.id} desc`)
            .limit(1);
          if (esistente[0]) batchImportatiId = esistente[0].id;
        }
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
          esitoData: p.riga.data ? new Date(p.riga.data) : null,
          numeroLottoPortale: p.riga.numeroLotto,
          esitoPrezzo: p.riga.prezzo !== null ? String(p.riga.prezzo) : null,
        });
        aggiunti += 1;
      }
    }
    if (daLiberare.length > 0) {
      const r = await tx
        .update(batchLotti)
        .set({ esito: "non_venduto", esitoFonte: "portale", esitoAt: ora })
        .where(inArray(batchLotti.id, daLiberare))
        .returning();
      liberati = r.length;
    }
  });
  return { aggiornati, aggiunti, nonAbbinati: nonAbbinate.length, liberati, batchImportatiId };
}

// --- Venduti da chiudere (2026-12-18) -------------------------------------------------------------
// Lotti Catawiki venduti il cui pezzo non e' ancora uscito dal Magazzino: restano occupati (non si
// riproporranno) finche' non registri l'uscita o non li chiudi a mano.
export type VendutoDaChiudere = {
  id: number;
  codice: string;
  titolo: string;
  data: Date | null;
  prezzo: number | null;
  numeroLotto: string | null;
};

const SELEZIONE_APERTI = sql`select bl.id from ${batchLotti} bl
  inner join ${batchPubblicazione} bp on bp.id = bl.batch_id
  inner join ${canali} c on c.id = bp.canale_id
  where c.nome = 'Catawiki' and bp.stato in ('confermato', 'pubblicato') and ${vendutoApertoSql()}`;

export async function getVendutiDaChiudere(): Promise<VendutoDaChiudere[]> {
  const righe = await db
    .select({
      id: batchLotti.id,
      codice: sku.skuCode,
      artista: sku.artista,
      opera: sku.opera,
      data: batchLotti.esitoData,
      esitoAt: batchLotti.esitoAt,
      prezzo: batchLotti.esitoPrezzo,
      numero: batchLotti.numeroLottoPortale,
    })
    .from(batchLotti)
    .innerJoin(sku, eq(sku.id, batchLotti.skuId))
    .where(sql`${batchLotti.id} in (${SELEZIONE_APERTI})`);
  return righe
    .map((r) => ({
      id: r.id,
      codice: r.codice,
      titolo: `${r.artista} - ${r.opera}`,
      data: r.data ?? r.esitoAt,
      prezzo: r.prezzo === null ? null : Number(r.prezzo),
      numeroLotto: r.numero,
    }))
    .sort((a, b) => (a.data?.getTime() ?? 0) - (b.data?.getTime() ?? 0) || a.codice.localeCompare(b.codice));
}

// Chiude a mano ("gia' scaricato"): un solo lotto, oppure tutti quelli ancora aperti.
export async function chiudiVenduti(ids: number[] | "tutti"): Promise<number> {
  const ora = new Date();
  const aperti = (await getVendutiDaChiudere()).map((v) => v.id);
  const daChiudere = ids === "tutti" ? aperti : ids.filter((i) => aperti.includes(i));
  if (daChiudere.length === 0) return 0;
  await db.update(batchLotti).set({ chiusoAt: ora }).where(inArray(batchLotti.id, daChiudere));
  return daChiudere.length;
}
