import { liberoPerLotti } from "@/lib/sempre-disponibile";
import { and, asc, desc, eq, exists, ilike, inArray, notExists, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { db } from "./index";
import {
  batchLotti,
  batchPubblicazione,
  canali,
  condizioneEnum,
  fotoSku,
  movimentiMagazzino,
  proprietari,
  sku,
  skuTag,
  tag,
  tipiOggetto,
  ubicazioni,
} from "./schema";
import { getRegolePrezzi } from "./impostazioni-app-queries";
import { getCampiPersonalizzati } from "./campi-personalizzati-queries";
import { leggiValori, type ValoriCampi } from "@/lib/campi-personalizzati";
import { leggiElencoSku } from "@/lib/elenco-sku";
import { CAUSALE_CORREZIONE, type GiacenzaRiga } from "@/lib/giacenza";

export type RigaMagazzino = {
  id: number;
  skuCode: string;
  artista: string;
  opera: string;
  larghezza: string | null;
  altezza: string | null;
  supporto: string | null;
  sempreDisponibile: boolean;
  anno: string | null;
  condizione: string;
  tipo: string;
  tipoId: number;
  // Nomi dei tag dello sku, es. "res, Sport" (2026-10-30: non piu' il testo
  // libero di sku.tag, ma l'elenco dei tag assegnati da Archivi > Tag).
  tag: string | null;
  tagIds: number[];
  note: string | null;
  bloccatoVendita: boolean;
  valoreCarico: string | null;
  prezzoEbay: string | null;
  prezzoCatawiki: string | null;
  riservaCatawiki: string | null;
  prezzoShopify: string | null;
  prezzoSubito: string | null;
  prezzoBidspirit: string | null;
  riservaBidspirit: string | null;
  campiPersonalizzati: ValoriCampi;
  quantitaDisponibile: number;
  // Proprieta' viste sui movimenti di questo sku (puo' averne piu' di una,
  // es. un carico FP e uno CV sullo stesso sku) - stringa gia' pronta per
  // la colonna, es. "FP", "FP, CV", o "" se nessun movimento ancora.
  proprieta: string;
  // Dove stanno i pezzi, es. "Deposito (3), Cambi (1)" - solo saldi diversi da 0.
  depositi: string;
  // Dettaglio strutturato dei saldi != 0 per proprietario e deposito.
  giacenze: GiacenzaRiga[];
  numeroFoto: number;
  // Ha almeno una foto il cui file non esiste piu' su Shopify (controllo giornaliero).
  fotoPerse?: boolean;
  // Quanto di quantitaDisponibile e' gia' bloccato su un altro batch
  // CONFERMATO su un canale ESCLUSIVO (vedi impegnatoSql sotto) - disponibile
  // reale = quantitaDisponibile - impegnato. Spostato qui da
  // pubblicazione-queries.ts (2026-09-23 sera): serve nella vista Magazzino
  // generale tanto quanto nel picker lotti di Pubblicazione, e cosi'
  // getMagazzino resta l'unica fonte per RigaMagazzino invece di duplicare
  // il concetto in due punti.
  impegnato: number;
  createdAt: string;
  updatedAt: string;
};

// REGOLA PERMANENTE (2026-09-23): tutte le colonne della tabella Magazzino
// devono essere ordinabili, non solo un sottoinsieme - vedi
// MAPPA_ORDINABILI (Record totale, non Partial) in
// src/components/magazzino/vista-magazzino.tsx, che forza a compilazione
// una voce qui per ogni ColonnaId lato client.
export type ColonnaOrdinabileFissa =
  | "skuCode"
  | "artista"
  | "opera"
  | "larghezza"
  | "supporto"
  | "anno"
  | "tipo"
  | "condizione"
  | "proprieta"
  | "deposito"
  | "disponibile"
  | "impegnato"
  | "libero"
  | "numeroFoto"
  | "valoreCarico"
  | "prezzoEbay"
  | "prezzoCatawiki"
  | "riservaCatawiki"
  | "prezzoShopify"
  | "prezzoSubito"
  | "prezzoBidspirit"
  | "riservaBidspirit"
  | "tag"
  | "note"
  | "stato"
  | "creato"
  | "aggiornato"
  | "datiMancanti";

// Colonna ordinabile: una fissa oppure un campo personalizzato ("cp_<id>").
export type ColonnaOrdinabile = ColonnaOrdinabileFissa | `cp_${number}`;

export type FiltriMagazzino = {
  ricerca?: string;
  // Tag scelti (id): lo sku deve averli TUTTI.
  tagIds?: number[];
  tipoId?: number;
  condizione?: string;
  // id del proprietario (tabella proprietari) - il nome del parametro URL
  // resta "proprieta" per non rompere link/preferenze esistenti.
  proprietarioId?: number;
  // id del deposito (ubicazione): solo sku con almeno 1 pezzo li' dentro.
  ubicazioneId?: number;
  // Filtro "Senza il tag": esclude solo chi ha QUEL tag, anche se lo sku ha altri tag.
  // Basta averne uno fra quelli scelti per essere escluso.
  escludiTagIds?: number[];
  // Supporto: codici (F, T, C...), basta che lo sku ne abbia uno. Vedi lib/supporto.ts.
  supporti?: string[];
  // Solo per i picker: con disponibilita "disponibile" tiene anche gli sku "Sempre disponibile" a 0.
  ancheSempreDisponibili?: boolean;
  // Solo picker: "si" = solo sku gia' presenti in un batch di questo canale (qualunque stato),
  // "no" = solo sku che non sono in nessun batch di questo canale.
  giaInBatch?: { valore: "si" | "no"; canaleId: number };
  bloccato?: "si" | "no";
  // Solo gli sku con la spunta "Sempre disponibile".
  soloSempre?: boolean;
  disponibilita?: "disponibile" | "esaurito";
  senzaFoto?: boolean;
  // Inverso di senzaFoto - solo sku con almeno una foto salvata. Dimensione
  // indipendente (non un terzo valore sullo stesso campo) apposta: la vista
  // Magazzino generale non la usa mai, solo il picker lotti di Pubblicazione
  // (vedi getSkuSelezionabiliPerBatch sotto) - tenerla separata da senzaFoto
  // evita di toccare il filtro gia' in uso su src/app/page.tsx.
  conFoto?: boolean;
  // Filtri di profondita' min/max (2026-09-29, richiesta esplicita cliente:
  // "i valori di prezzo, riserva, disponibilita'/quantita' mi servono
  // filtrabili piu' profondamente", confermato con l'elenco esatto dei 4
  // campi - vedi commento su SelettoreLottiBatch/picker in
  // selettore-lotti.tsx). Ognuno indipendente e opzionale: min e max
  // possono essere passati anche singolarmente. prezzoEbayMin/Max e
  // prezzoCatawikiMin/Max e riservaCatawikiMin/Max confrontano la colonna
  // sku diretta (WHERE); quantitaMin/Max confronta la SUM aggregata dei
  // movimenti (HAVING, stesso motivo di "disponibilita'" sotto).
  prezzoEbayMin?: number;
  prezzoEbayMax?: number;
  prezzoCatawikiMin?: number;
  prezzoCatawikiMax?: number;
  riservaCatawikiMin?: number;
  riservaCatawikiMax?: number;
  quantitaMin?: number;
  quantitaMax?: number;
  // Valore di carico dello sku (2026-12-16): confronto diretto sulla colonna, nessuna divisione; gli sku senza valore escono se il filtro e' attivo.
  valoreCaricoMin?: number;
  valoreCaricoMax?: number;
  // "Solo con dati mancanti" (2026-09-29, indicatore Magazzino generale) -
  // vedi campiMancantiCountSql sotto e src/lib/campi-mancanti-pubblicazione.ts
  // per la stessa logica lato client (badge in tabella).
  soloDatiMancanti?: boolean;
  ordina?: ColonnaOrdinabile;
  direzione?: "asc" | "desc";
};

// Condizione e' un codice testuale (A/A-/B+/B/B-/C), non ordinabile
// alfabeticamente in modo sensato (l'ordine lessicografico mischia i gradi:
// "A" < "A-" < "B" < "B+" < "B-" < "C"). Rango numerico esplicito che
// rispecchia la scala qualitativa vera, vedi 09_python_checklist.yaml/
// modulo_magazzino_design_2026_09_11/vocabolario_condizione_2026_09_11.
const RANGO_CONDIZIONE = sql`case ${sku.condizione}
  when 'A' then 1
  when 'A-' then 2
  when 'B+' then 3
  when 'B' then 4
  when 'B-' then 5
  when 'C' then 6
  else 7 end`;

// Frammenti SQL aggregati/derivati condivisi fra la select e l'ordinamento
// (2026-09-23) - stessa espressione usata in entrambi i punti cosi'
// l'ordinamento su "disponibile"/"proprieta"/"numeroFoto" resta coerente col
// valore mostrato in colonna. Ordinare su un'espressione aggregata ripetuta
// in ORDER BY e' valido in Postgres nello stesso contesto GROUP BY della
// select principale. Funzioni (non costanti) apposta: sql`` costruisce un
// oggetto SQL mutabile (.mapWith imposta un decoder in place) - una
// funzione garantisce un'istanza fresca per ogni chiamata invece di
// condividerne una fra tutte le esecuzioni concorrenti di getMagazzino.
const quantitaDisponibileSql = () => sql`coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0)`;
// Stesso raggruppamento di codiceSupporto() in lib/supporto.ts.
const supportoSql = () => sql<string>`case upper(trim(coalesce(${sku.supporto}, '')))
  when '' then 'F' when 'CARTA' then 'F' when 'TELATO' then 'T' when 'CORNICE' then 'C'
  else upper(trim(${sku.supporto})) end`;

// I supporti presenti a Magazzino, per le voci del filtro.
export async function getSupportiPresenti(): Promise<string[]> {
  const righe = await db.selectDistinct({ s: supportoSql() }).from(sku);
  return righe.map((r) => r.s).sort();
}

const proprietaSql = () => sql`coalesce(string_agg(distinct ${proprietari.nome}, ', '), '')`;
// Elenco "Nome (qtà)" dei depositi dove sta lo sku (solo saldi != 0). Stringa
// letterale "sku"."id" per lo stesso motivo spiegato su impegnatoSql.
const depositiSql = () => sql<string>`coalesce((
  select string_agg(u.nome || ' (' || s.q || ')', ', ' order by u.nome)
  from (
    select m.ubicazione_id, sum(m.quantita_delta) as q
    from movimenti_magazzino m
    where m.sku_id = "sku"."id"
    group by m.ubicazione_id
    having sum(m.quantita_delta) <> 0
  ) s
  inner join ubicazioni u on u.id = s.ubicazione_id
), '')`;
const giacenzeSql = () => sql<GiacenzaRiga[]>`coalesce((
  select json_agg(json_build_object(
    'proprietarioId', s.pid, 'proprietarioNome', p.nome,
    'ubicazioneId', s.uid, 'ubicazioneNome', u.nome, 'ubicazioneTipo', u.tipo,
    'saldo', s.q
  ) order by u.nome, p.nome)
  from (
    select m.proprietario_id as pid, m.ubicazione_id as uid, sum(m.quantita_delta)::int as q
    from movimenti_magazzino m
    where m.sku_id = "sku"."id"
    group by m.proprietario_id, m.ubicazione_id
    having sum(m.quantita_delta) <> 0
  ) s
  inner join ubicazioni u on u.id = s.uid
  inner join proprietari p on p.id = s.pid
), '[]'::json)`;
const numeroFotoSql = () => sql`(select count(*) from foto_sku fs where fs.sku_id = ${sku.id})`;
// Tag dello sku (2026-10-30): nomi in una stringa e id in un array, da
// subquery correlate (nessun left join: non deve moltiplicare le righe dei
// movimenti). Stringa letterale "sku"."id" per lo stesso motivo di impegnatoSql.
const tagNomiSql = () => sql<string | null>`(
  select string_agg(t.nome, ', ' order by lower(t.nome))
  from sku_tag st inner join tag t on t.id = st.tag_id
  where st.sku_id = "sku"."id"
)`;
const tagIdsSql = () => sql<number[]>`coalesce((
  select array_agg(st.tag_id order by st.tag_id)
  from sku_tag st where st.sku_id = "sku"."id"
), '{}'::int[])`;

// Conteggio campi mancanti (2026-09-29) - stessa identica logica di
// campiMancanti() in src/lib/campi-mancanti-pubblicazione.ts, riscritta in
// SQL per poter ordinare/filtrare lato server senza scaricare tutto il
// Magazzino in memoria. Le due versioni (qui e in TS) vanno tenute allineate
// a mano se la regola cambia - stesso principio gia' in uso per
// RANGO_CONDIZIONE (ordinamento) rispetto a condizioneVariant() lato client.
// Nessuna dipendenza da GROUP BY: opera solo su colonne dirette di sku' e
// una subquery scalare correlata (numeroFotoSql), quindi utilizzabile sia in
// WHERE sia in ORDER BY di una query con GROUP BY sku.id.
function campiMancantiCountSql(soglia: number) {
  return sql<number>`(
    (case when ${sku.prezzoEbay} is null or ${sku.prezzoEbay} <= 0 then 1 else 0 end)
    + (case when ${sku.prezzoCatawiki} is null or ${sku.prezzoCatawiki} < ${soglia} then 1 else 0 end)
    + (case when ${sku.anno} is null or trim(${sku.anno}) = '' then 1 else 0 end)
    + (case when ${numeroFotoSql()} <= 0 then 1 else 0 end)
  )`;
}
// Un lotto venduto (e pagato) sul portale occupa UN pezzo dello sku finche' il pezzo e' ancora in giacenza a Magazzino.
// Regola (2026-12-22): si libera da solo al primo aggiornamento di FP/CV fatto DOPO la vendita (data della vendita
// piu' vecchia dell'ultimo import FP/CV), oppure se la giacenza dello sku e' 0 (o meno), oppure a mano (chiuso_at).
// Non si deduce piu' dalle uscite: un aggiornamento FP/CV porta solo la differenza netta, e non dice cosa e' uscito.
// L'ultimo import e' in impostazioni_app ("ultimo_import_fpcv"); se manca, si usa l'ultima "vendita_esterna" registrata
// da un import. Alias lotto: bl.
export const CHIAVE_ULTIMO_IMPORT_FPCV = "ultimo_import_fpcv";
export function vendutoApertoSql() {
  return sql`(
    bl.esito = 'venduto'
    and bl.chiuso_at is null
    and not exists (select 1 from ${sku} sd where sd.id = bl.sku_id and sd.sempre_disponibile)
    and coalesce((select sum(ms.quantita_delta) from ${movimentiMagazzino} ms where ms.sku_id = bl.sku_id), 0) > 0
    and coalesce(bl.esito_data, bl.esito_at, bl.created_at) > coalesce(
      (select (ia.valore->>'at')::timestamp from impostazioni_app ia where ia.chiave = 'ultimo_import_fpcv'),
      (select max(mv.created_at) from ${movimentiMagazzino} mv where mv.causale = 'vendita_esterna'),
      '-infinity'::timestamp
    )
  )`;
}


// Equivalente dinamico di MASTER!QTY_DISPONIBILE_REALE: conta le righe
// batch_lotti dove il batch e' confermato O pubblicato (fix 2026-09-25,
// sessione 5: un batch "pubblicato" - ex "generato" - continua a tenere la
// prenotazione, non la libera in silenzio solo perche' l'output e' stato
// generato), il canale e' esclusivo, e (asta_fisica: statoRiga=accettato) OR
// (asta_online/statico: statoRiga=attivo).
// Spostata qui da pubblicazione-queries.ts (2026-09-23 sera, insieme al
// campo impegnato su RigaMagazzino sopra). Stringa letterale "sku"."id" (non
// ${sku.id} interpolato) DELIBERATA: interpolare un oggetto Column di
// Drizzle in una subquery correlata dentro una select che unisce piu'
// tabelle con colonne dallo stesso nome puo' perdere il prefisso tabella e
// generare "column reference is ambiguous" (42702) - gia' scoperto e
// corretto in una sessione precedente, vedi note storiche del modulo
// Pubblicazione. Funzione (non costante) per lo stesso motivo di
// quantitaDisponibileSql/proprietaSql/numeroFotoSql sopra.
export function impegnatoSql() {
  return sql<number>`(
    select count(*)::int
    from ${batchLotti} bl
    inner join ${batchPubblicazione} bp on bp.id = bl.batch_id
    inner join ${canali} c on c.id = bp.canale_id
    where bl.sku_id = "sku"."id"
      and bp.stato in ('confermato', 'pubblicato')
      and c.esclusivo = true
      and (bl.esito is null or bl.esito = 'in_asta' or ${vendutoApertoSql()})
      and (
        (c.tipo = 'asta_fisica' and bl.stato_riga = 'accettato')
        or (c.tipo != 'asta_fisica' and bl.stato_riga = 'attivo')
      )
  )`;
}

export async function getImpegnatoPerSku(skuId: number): Promise<number> {
  const [riga] = await db
    .select({ impegnato: impegnatoSql() })
    .from(sku)
    .where(eq(sku.id, skuId));
  return riga?.impegnato ?? 0;
}

export async function getMagazzino(filtri: FiltriMagazzino = {}): Promise<RigaMagazzino[]> {
  const sogliaCatawiki = (await getRegolePrezzi()).sogliaMinimaCatawiki;
  const condizioniWhere = [];

  // Elenco di sku incollato (anche sporco: nomi di foto, link, ecc.): si cerca solo per codice.
  const elencoSku = leggiElencoSku(filtri.ricerca);
  if (elencoSku) {
    condizioniWhere.push(sql`upper(${sku.skuCode}) in (${sql.join(elencoSku.map((c) => sql`${c}`), sql`, `)})`);
  } else if (filtri.ricerca?.trim()) {
    condizioniWhere.push(
      or(
        ilike(sku.artista, `%${filtri.ricerca}%`),
        ilike(sku.opera, `%${filtri.ricerca}%`),
        ilike(sku.skuCode, `%${filtri.ricerca}%`),
        exists(
          db
            .select({ uno: sql`1` })
            .from(skuTag)
            .innerJoin(tag, eq(tag.id, skuTag.tagId))
            .where(and(eq(skuTag.skuId, sku.id), ilike(tag.nome, `%${filtri.ricerca}%`)))
        )
      )
    );
  }
  // Filtro per tag: lo sku deve avere TUTTI i tag scelti.
  for (const tagId of filtri.tagIds ?? []) {
    condizioniWhere.push(
      exists(db.select({ uno: sql`1` }).from(skuTag).where(and(eq(skuTag.skuId, sku.id), eq(skuTag.tagId, tagId))))
    );
  }
  // Filtro "non ha il tag": esclude chi ha almeno uno dei tag scelti.
  if (filtri.escludiTagIds && filtri.escludiTagIds.length > 0) {
    condizioniWhere.push(
      notExists(
        db
          .select({ uno: sql`1` })
          .from(skuTag)
          .where(and(eq(skuTag.skuId, sku.id), inArray(skuTag.tagId, filtri.escludiTagIds)))
      )
    );
  }
  if (filtri.supporti && filtri.supporti.length > 0) condizioniWhere.push(inArray(supportoSql(), filtri.supporti));
  if (filtri.tipoId) condizioniWhere.push(eq(sku.tipoId, filtri.tipoId));
  if (filtri.condizione) {
    condizioniWhere.push(eq(sku.condizione, filtri.condizione as (typeof condizioneEnum.enumValues)[number]));
  }
  if (filtri.bloccato === "si") condizioniWhere.push(eq(sku.bloccatoVendita, true));
  if (filtri.bloccato === "no") condizioniWhere.push(eq(sku.bloccatoVendita, false));
  if (filtri.soloSempre) condizioniWhere.push(eq(sku.sempreDisponibile, true));
  if (filtri.proprietarioId) {
    condizioniWhere.push(
      exists(
        db
          .select({ uno: sql`1` })
          .from(movimentiMagazzino)
          .where(and(eq(movimentiMagazzino.skuId, sku.id), eq(movimentiMagazzino.proprietarioId, filtri.proprietarioId!)))
      )
    );
  }
  if (filtri.giaInBatch) {
    const dentro = db
      .select({ uno: sql`1` })
      .from(batchLotti)
      .innerJoin(batchPubblicazione, eq(batchPubblicazione.id, batchLotti.batchId))
      .where(and(eq(batchLotti.skuId, sku.id), eq(batchPubblicazione.canaleId, filtri.giaInBatch.canaleId)));
    condizioniWhere.push(filtri.giaInBatch.valore === "si" ? exists(dentro) : notExists(dentro));
  }
  if (filtri.ubicazioneId) {
    condizioniWhere.push(
      exists(
        db
          .select({ uno: sql`1` })
          .from(movimentiMagazzino)
          .where(and(eq(movimentiMagazzino.skuId, sku.id), eq(movimentiMagazzino.ubicazioneId, filtri.ubicazioneId!)))
          .groupBy(movimentiMagazzino.skuId)
          .having(sql`sum(${movimentiMagazzino.quantitaDelta}) > 0`)
      )
    );
  }
  if (filtri.senzaFoto) {
    condizioniWhere.push(
      notExists(db.select({ uno: sql`1` }).from(fotoSku).where(eq(fotoSku.skuId, sku.id)))
    );
  }
  if (filtri.conFoto) {
    condizioniWhere.push(
      exists(db.select({ uno: sql`1` }).from(fotoSku).where(eq(fotoSku.skuId, sku.id)))
    );
  }
  if (filtri.prezzoEbayMin != null) condizioniWhere.push(sql`${sku.prezzoEbay} >= ${filtri.prezzoEbayMin}`);
  if (filtri.prezzoEbayMax != null) condizioniWhere.push(sql`${sku.prezzoEbay} <= ${filtri.prezzoEbayMax}`);
  if (filtri.prezzoCatawikiMin != null) condizioniWhere.push(sql`${sku.prezzoCatawiki} >= ${filtri.prezzoCatawikiMin}`);
  if (filtri.prezzoCatawikiMax != null) condizioniWhere.push(sql`${sku.prezzoCatawiki} <= ${filtri.prezzoCatawikiMax}`);
  if (filtri.riservaCatawikiMin != null) condizioniWhere.push(sql`${sku.riservaCatawiki} >= ${filtri.riservaCatawikiMin}`);
  if (filtri.riservaCatawikiMax != null) condizioniWhere.push(sql`${sku.riservaCatawiki} <= ${filtri.riservaCatawikiMax}`);
  if (filtri.valoreCaricoMin != null) condizioniWhere.push(sql`${sku.valoreCarico} >= ${filtri.valoreCaricoMin}`);
  if (filtri.valoreCaricoMax != null) condizioniWhere.push(sql`${sku.valoreCarico} <= ${filtri.valoreCaricoMax}`);
  if (filtri.soloDatiMancanti) condizioniWhere.push(sql`${campiMancantiCountSql(sogliaCatawiki)} > 0`);

  // disponibilita'/quantitaMin/quantitaMax condividono lo stesso HAVING
  // (tutti e tre confrontano la SUM aggregata dei movimenti) - combinati con
  // and() invece di sovrascriversi a vicenda, cosi' "Esaurito" e un range
  // quantita' esplicito possono coesistere senza conflitti impliciti.
  const condizioniHaving = [];
  if (filtri.disponibilita === "disponibile") {
    condizioniHaving.push(
      filtri.ancheSempreDisponibili
        ? sql`(coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0) > 0 or ${sku.sempreDisponibile})`
        : sql`coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0) > 0`
    );
  }
  if (filtri.disponibilita === "esaurito") condizioniHaving.push(sql`coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0) <= 0`);
  if (filtri.quantitaMin != null) condizioniHaving.push(sql`coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0) >= ${filtri.quantitaMin}`);
  if (filtri.quantitaMax != null) condizioniHaving.push(sql`coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0) <= ${filtri.quantitaMax}`);
  const having = condizioniHaving.length ? and(...condizioniHaving) : undefined;

  // Colonne cliccabili in intestazione per l'ordinamento lista (2026-09-23,
  // esteso lo stesso giorno a TUTTE le colonne della tabella per regola
  // permanente - vedi commento su ColonnaOrdinabile sopra).
  // Whitelist esplicita: mai interpolare filtri.ordina direttamente in SQL.
  const COLONNE_ORDINABILI = {
    skuCode: sku.skuCode,
    artista: sku.artista,
    opera: sku.opera,
    larghezza: sku.larghezza,
    supporto: sku.supporto,
    anno: sku.anno,
    tipo: tipiOggetto.nome,
    condizione: RANGO_CONDIZIONE,
    proprieta: proprietaSql(),
    deposito: depositiSql(),
    disponibile: quantitaDisponibileSql(),
    impegnato: impegnatoSql(),
    // Libero = Disponibile - Impegnato (2026-12-16: ordinabile come le altre colonne)
    libero: sql`${quantitaDisponibileSql()} - ${impegnatoSql()}`,
    numeroFoto: numeroFotoSql(),
    valoreCarico: sku.valoreCarico,
    prezzoEbay: sku.prezzoEbay,
    prezzoCatawiki: sku.prezzoCatawiki,
    riservaCatawiki: sku.riservaCatawiki,
    prezzoShopify: sku.prezzoShopify,
    prezzoSubito: sku.prezzoSubito,
    prezzoBidspirit: sku.prezzoBidspirit,
    riservaBidspirit: sku.riservaBidspirit,
    tag: tagNomiSql(),
    note: sku.note,
    stato: sku.bloccatoVendita,
    creato: sku.createdAt,
    aggiornato: sku.updatedAt,
    datiMancanti: campiMancantiCountSql(sogliaCatawiki),
  };
  // Colonna fissa, oppure un campo personalizzato ("cp_<id>"): ordinato sul
  // valore dentro il jsonb (numeri come numeri, il resto come testo).
  let colonnaOrdinamento: SQL | AnyColumn = sku.skuCode;
  if (filtri.ordina?.startsWith("cp_")) {
    const idCampo = Number(filtri.ordina.slice(3));
    const campo = (await getCampiPersonalizzati()).find((c) => c.id === idCampo);
    if (campo) {
      colonnaOrdinamento =
        campo.tipo === "numero"
          ? sql`(${sku.campiPersonalizzati} ->> ${String(idCampo)})::numeric`
          : sql`${sku.campiPersonalizzati} ->> ${String(idCampo)}`;
    }
  } else if (filtri.ordina) {
    colonnaOrdinamento = COLONNE_ORDINABILI[filtri.ordina as ColonnaOrdinabileFissa];
  }
  const direzioneOrdinamento = filtri.direzione === "desc" ? desc : asc;

  const righe = await db
    .select({
      id: sku.id,
      skuCode: sku.skuCode,
      artista: sku.artista,
      opera: sku.opera,
      larghezza: sku.larghezza,
      altezza: sku.altezza,
      supporto: sku.supporto,
      sempreDisponibile: sku.sempreDisponibile,
      anno: sku.anno,
      condizione: sku.condizione,
      tipo: tipiOggetto.nome,
      tipoId: sku.tipoId,
      tag: tagNomiSql(),
      tagIds: tagIdsSql(),
      note: sku.note,
      bloccatoVendita: sku.bloccatoVendita,
      valoreCarico: sku.valoreCarico,
      prezzoEbay: sku.prezzoEbay,
      prezzoCatawiki: sku.prezzoCatawiki,
      riservaCatawiki: sku.riservaCatawiki,
      prezzoShopify: sku.prezzoShopify,
      prezzoSubito: sku.prezzoSubito,
      prezzoBidspirit: sku.prezzoBidspirit,
      riservaBidspirit: sku.riservaBidspirit,
      campiPersonalizzati: sku.campiPersonalizzati,
      quantitaDisponibile: quantitaDisponibileSql().mapWith(Number),
      // string_agg ignora da solo i NULL (righe senza movimenti per via del
      // left join) - nessun gate esplicito necessario.
      proprieta: proprietaSql().mapWith(String),
      depositi: depositiSql().mapWith(String),
      giacenze: giacenzeSql(),
      // Subquery correlata (non un altro left join): un secondo left join a
      // foto_sku qui creerebbe un fan-out incrociato con i movimenti gia'
      // joinati, gonfiando quantitaDisponibile. Stesso pattern gia' in uso
      // in cercaCandidatiDuplicati sotto. impegnato segue lo stesso motivo,
      // in piu' vedi la nota sulla stringa letterale "sku"."id" su
      // impegnatoSql sopra.
      numeroFoto: numeroFotoSql().mapWith(Number),
      impegnato: impegnatoSql().mapWith(Number),
      createdAt: sku.createdAt,
      updatedAt: sku.updatedAt,
    })
    .from(sku)
    .innerJoin(tipiOggetto, eq(sku.tipoId, tipiOggetto.id))
    .leftJoin(movimentiMagazzino, eq(movimentiMagazzino.skuId, sku.id))
    .leftJoin(proprietari, eq(movimentiMagazzino.proprietarioId, proprietari.id))
    .where(condizioniWhere.length ? and(...condizioniWhere) : undefined)
    .groupBy(sku.id, tipiOggetto.nome)
    .having(having)
    .orderBy(direzioneOrdinamento(colonnaOrdinamento), asc(sku.skuCode));

  return righe.map((r) => ({
    ...r,
    campiPersonalizzati: leggiValori(r.campiPersonalizzati),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

// Filtri esposti al picker lotti di Pubblicazione: stessa forma di
// FiltriMagazzino MA senza bloccato/disponibilita - quei due non sono una
// scelta dell'utente li', sono sempre forzati (vedi
// getSkuSelezionabiliPerBatch sotto), quindi non ha senso lasciarli
// nell'interfaccia pubblica di questa funzione.
export type FiltriPickerPubblicazione = Omit<FiltriMagazzino, "bloccato" | "disponibilita"> & {
  // Solo gli sku con almeno N pezzi LIBERI (Disponibile - Impegnato >= N), es. 2 per un batch Bidspirit.
  pezziLiberiMin?: number;
};

// Vista Pubblicazione (picker lotti da aggiungere a un batch, 2026-09-23
// sera) - riusa getMagazzino con tre esclusioni SEMPRE attive, mai
// togglabili da UI, confermate con l'utente:
// - bloccatoVendita=true -> mai selezionabile per un batch (stessa regola
//   gia' in vigore ovunque altro nel Magazzino).
// - quantitaDisponibile <= 0 -> mai selezionabile (equivalente al
//   doppio_cancello_base gia' fissato per i fogli portale Excel:
//   QTY_TOTALE > 0). A differenza della vista Magazzino generale, qui non
//   e' un filtro opzionale: non ha senso proporre in un batch uno sku senza
//   scorta.
// - skuCode = "IGNORA" -> mai selezionabile. A differenza di Excel (dove
//   RANK_SKU/COUNTIF tollerava un duplicato "IGNORA" per foglio), qui
//   skuCode e' UNIQUE quindi non puo' comunque esisterne piu' di uno, ma va
//   comunque escluso se presente.
// NOTA RANK_SKU (Master colonna B, COUNTIF progressivo su FP/CV): nessun
// filtro equivalente qui - il problema che risolve in Excel (stesso sku
// duplicato su due righe fisiche, foglio FP e foglio CV) non esiste in
// questo schema, dove sku.skuCode e' UNIQUE e quantitaDisponibile e' gia'
// una SUM aggregata su tutti i movimenti (FP e CV inclusi) dello stesso sku.
export async function getSkuSelezionabiliPerBatch(
  filtri: FiltriPickerPubblicazione = {},
  // 2026-09-25, sessione 6 - bug segnalato dal cliente: uno sku gia'
  // interamente impegnato su un canale esclusivo (anche gia' "Consegnato" a
  // una casa d'asta fisica - statoRiga resta "accettato" anche dopo la
  // consegna, vedi consegnatoAt su batch_lotti in schema.ts, quindi e' gia'
  // conteggiato in impegnatoSql) restava comunque selezionabile in un ALTRO
  // picker esclusivo, con solo un avviso non bloccante. Cambio di rotta
  // rispetto al principio generale "avviso non blocco" del modulo
  // Pubblicazione: qui il cliente ha scelto esplicitamente l'esclusione dura
  // (opzione 2, non opzione 1 "solo avviso piu' evidente") - vedi
  // 08d_punti_aperti_e_decisioni.yaml. Quando true, filtra in memoria le
  // righe gia' calcolate da getMagazzino (quantitaDisponibile e impegnato
  // sono gia' selezionati su ogni riga, nessuna query aggiuntiva) tenendo
  // solo quelle con quantita' reale residua > 0. Passato dal chiamante SOLO
  // quando il canale del batch corrente e' esclusivo (vedi call site in
  // src/app/pubblicazione/[canaleId]/[batchId]/page.tsx) - un canale non
  // esclusivo non genera mai impegnato su altri canali, quindi non ha senso
  // applicare il filtro li'.
  soloDisponibileReale = false
): Promise<RigaMagazzino[]> {
  const { pezziLiberiMin, ...filtriMagazzino } = filtri;
  const righe = await getMagazzino({ ...filtriMagazzino, bloccato: "no", disponibilita: "disponibile", ancheSempreDisponibili: true });
  let risultato = righe.filter((r) => r.skuCode !== "IGNORA");
  if (soloDisponibileReale) risultato = risultato.filter((r) => liberoPerLotti(r) > 0);
  if (pezziLiberiMin != null) risultato = risultato.filter((r) => (r.sempreDisponibile || liberoPerLotti(r) >= pezziLiberiMin));
  return risultato;
}

export async function contaSku(): Promise<number> {
  const [{ count }] = await db.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(sku);
  return count;
}

export async function cercaCandidatiDuplicati(query: string) {
  const q = query.trim();
  if (!q) return [];
  return db
    .select({
      id: sku.id,
      skuCode: sku.skuCode,
      artista: sku.artista,
      opera: sku.opera,
      larghezza: sku.larghezza,
      altezza: sku.altezza,
      supporto: sku.supporto,
      quantitaDisponibile: sql<number>`coalesce((select sum(m.quantita_delta) from movimenti_magazzino m where m.sku_id = ${sku.id}), 0)`.mapWith(Number),
    })
    .from(sku)
    .where(or(ilike(sku.artista, `%${q}%`), ilike(sku.opera, `%${q}%`)))
    .orderBy(asc(sku.artista))
    .limit(10);
}

export async function getTipiOggetto() {
  return db.query.tipiOggetto.findMany({
    where: (t, { eq }) => eq(t.attivo, true),
    orderBy: (t, { asc }) => asc(t.nome),
  });
}

export async function getUbicazioniAttive() {
  return db.query.ubicazioni.findMany({
    where: (u, { eq }) => eq(u.attivo, true),
    orderBy: (u, { asc }) => asc(u.nome),
  });
}

export async function getProprietariAttivi() {
  return db.query.proprietari.findMany({
    where: (p, { eq }) => eq(p.attivo, true),
    orderBy: (p, { asc }) => asc(p.nome),
  });
}

// Tutti i proprietari (anche disattivati) con uso: numero di movimenti e
// pezzi attualmente a magazzino. Alimenta la finestra Manutenzione.
export async function getProprietariConUso() {
  const righe = await db
    .select({
      id: proprietari.id,
      nome: proprietari.nome,
      tipo: proprietari.tipo,
      contaValoreAziendale: proprietari.contaValoreAziendale,
      attivo: proprietari.attivo,
      movimenti: sql<number>`count(${movimentiMagazzino.id})`.mapWith(Number),
      pezzi: sql<number>`coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0)`.mapWith(Number),
    })
    .from(proprietari)
    .leftJoin(movimentiMagazzino, eq(movimentiMagazzino.proprietarioId, proprietari.id))
    .groupBy(proprietari.id)
    .orderBy(asc(proprietari.id));
  return righe;
}

// Tutti i depositi (anche disattivati) con uso e, per le aste fisiche, se
// esiste un canale con lo stesso nome (collegamento voluto).
export async function getUbicazioniConUso() {
  const righe = await db
    .select({
      id: ubicazioni.id,
      nome: ubicazioni.nome,
      tipo: ubicazioni.tipo,
      vendibile: ubicazioni.vendibile,
      fiscale: ubicazioni.fiscale,
      referente: ubicazioni.referente,
      attivo: ubicazioni.attivo,
      movimenti: sql<number>`count(${movimentiMagazzino.id})`.mapWith(Number),
      pezzi: sql<number>`coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0)`.mapWith(Number),
      collegatoCanale: sql<boolean>`exists (select 1 from canali c where c.nome = ${ubicazioni.nome})`,
    })
    .from(ubicazioni)
    .leftJoin(movimentiMagazzino, eq(movimentiMagazzino.ubicazioneId, ubicazioni.id))
    .groupBy(ubicazioni.id)
    .orderBy(asc(ubicazioni.id));
  return righe;
}

export async function getSkuById(id: number) {
  return db.query.sku.findFirst({
    where: (s, { eq }) => eq(s.id, id),
    with: { tipo: true },
  });
}

export async function getFotoSku(skuId: number) {
  return db
    .select({ id: fotoSku.id, url: fotoSku.url, ordine: fotoSku.ordine })
    .from(fotoSku)
    .where(eq(fotoSku.skuId, skuId))
    .orderBy(asc(fotoSku.ordine));
}

// Foto di piu' sku in una sola query (2026-09-28, generazione output
// Catawiki: sia per la colonna "Stato export" - conteggio foto per riga -
// sia per il generatore CSV vero e proprio, che ha bisogno dell'elenco URL
// gia' ordinato per costruire "Public photo URL", vedi buildElencoFotoUrl in
// src/lib/catawiki-export.ts) - una singola query invece di N chiamate a
// getFotoSku, stesso principio "batch intero, non riga per riga" gia' in
// uso per gli altri dati della pagina batch. Ordine preservato per sku
// (asc su ordine) cosi' il chiamante puo' semplicemente fare
// mappa.get(skuId) ?? [] e avere gia' l'elenco nell'ordine giusto.
export async function getFotoPerSkuIds(skuIds: number[]): Promise<Map<number, { id: number; url: string; ordine: number }[]>> {
  const mappa = new Map<number, { id: number; url: string; ordine: number }[]>();
  if (skuIds.length === 0) return mappa;

  const righe = await db
    .select({ skuId: fotoSku.skuId, id: fotoSku.id, url: fotoSku.url, ordine: fotoSku.ordine })
    .from(fotoSku)
    .where(inArray(fotoSku.skuId, skuIds))
    .orderBy(asc(fotoSku.ordine));

  for (const r of righe) {
    const elenco = mappa.get(r.skuId) ?? [];
    elenco.push({ id: r.id, url: r.url, ordine: r.ordine });
    mappa.set(r.skuId, elenco);
  }
  return mappa;
}

// Saldo per combinazione proprieta'+ubicazione di uno sku, solo saldi > 0 -
// usato dal form Consegna (asta_fisica, 2026-09-25 sessione 5) per far
// scegliere all'operatore l'ubicazione di ORIGINE reale invece di indovinarla
// (vedi nota su consegnaLotto in pubblicazione-queries.ts: un sku puo' essere
// splittato su piu' ubicazioni/proprieta', nessun automatismo qui).
export async function getSaldiSkuPerUbicazione(skuId: number) {
  return db
    .select({
      ubicazioneId: movimentiMagazzino.ubicazioneId,
      ubicazioneNome: ubicazioni.nome,
      ubicazioneTipo: ubicazioni.tipo,
      proprietarioId: movimentiMagazzino.proprietarioId,
      proprietarioNome: proprietari.nome,
      saldo: sql<number>`coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0)`.mapWith(Number),
    })
    .from(movimentiMagazzino)
    .innerJoin(ubicazioni, eq(movimentiMagazzino.ubicazioneId, ubicazioni.id))
    .innerJoin(proprietari, eq(movimentiMagazzino.proprietarioId, proprietari.id))
    .where(eq(movimentiMagazzino.skuId, skuId))
    .groupBy(movimentiMagazzino.ubicazioneId, ubicazioni.nome, ubicazioni.tipo, movimentiMagazzino.proprietarioId, proprietari.nome)
    .having(sql`coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0) > 0`)
    .orderBy(asc(ubicazioni.nome));
}

export async function getMovimentiSku(skuId: number) {
  return db
    .select({
      id: movimentiMagazzino.id,
      proprieta: proprietari.nome,
      ubicazione: ubicazioni.nome,
      causale: movimentiMagazzino.causale,
      quantitaDelta: movimentiMagazzino.quantitaDelta,
      note: movimentiMagazzino.note,
      createdAt: movimentiMagazzino.createdAt,
    })
    .from(movimentiMagazzino)
    .innerJoin(ubicazioni, eq(movimentiMagazzino.ubicazioneId, ubicazioni.id))
    .innerJoin(proprietari, eq(movimentiMagazzino.proprietarioId, proprietari.id))
    .where(and(eq(movimentiMagazzino.skuId, skuId), sql`${movimentiMagazzino.causale} <> ${CAUSALE_CORREZIONE}`))
    .orderBy(desc(movimentiMagazzino.createdAt));
}

// Quantita' disponibile totale di uno sku (somma di TUTTI i movimenti,
// correzioni nascoste incluse - sono nascoste solo alla vista, non al conto).
export async function getDisponibileSku(skuId: number): Promise<number> {
  const [riga] = await db
    .select({ totale: sql<number>`coalesce(sum(${movimentiMagazzino.quantitaDelta}), 0)`.mapWith(Number) })
    .from(movimentiMagazzino)
    .where(eq(movimentiMagazzino.skuId, skuId));
  return riga?.totale ?? 0;
}
