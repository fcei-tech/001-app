import { relations } from "drizzle-orm";
import {
  pgTable,
  pgEnum,
  serial,
  text,
  numeric,
  integer,
  boolean,
  timestamp,
  index,
  jsonb,
  primaryKey,
} from "drizzle-orm/pg-core";

// --- Vocabolari chiusi -------------------------------------------------
// Condizione: scala a 6 gradi presa dal dizionario ufficiale Catawiki
// (Posters_dictionary.csv / D:Condition). Default sku = 'A-'.
export const condizioneEnum = pgEnum("condizione", [
  "A",
  "A-",
  "B+",
  "B",
  "B-",
  "C",
]);


// --- Vocabolari Pubblicazione (modulo 2026-09-23, struttura di base) ---
// Tipo canale: determina quale meccanismo di consumo disponibilita' si
// applica (vedi meccanismo_aste_candidato_accettato_2026_09_14):
// - statico: Shopify/eBay/Etsy/Subito, sempre paralleli, mai esclusivi.
// - asta_online: Catawiki/Bidspirit/eBay Asta, nessuno stato candidato,
//   presentare il lotto = accettazione istantanea = consumo istantaneo.
// - asta_fisica: Cambi/Bolaffi/Wannenes/Libero, candidato NON consuma
//   (si puo' candidare lo stesso pezzo a piu' case in parallelo),
//   accettato SI' consuma - scelta di consegna sempre manuale.
export const canaleTipoEnum = pgEnum("canale_tipo", [
  "statico",
  "asta_online",
  "asta_fisica",
]);

// Stato batch: bozza (selezione/anteprima ancora modificabile, nessun
// effetto su impegnato) -> confermato (snapshot congelato, consuma
// disponibilita' secondo le regole del canale) -> pubblicato (output
// prodotto almeno una volta, ripetibile - vedi sequenza_operativa_e_
// batch_2026_09_14, "pubblicazione" e' un evento ripetibile sullo stesso
// batch confermato, non un nuovo stato terminale).
// RINOMINATO da "generato" a "pubblicato" (2026-09-25, sessione 5, richiesta
// esplicita cliente: "al posto di generato puo' chiamarsi pubblicato" -
// generato non comunicava nulla, pubblicato = l'evento reale, generare
// l'output per il portale/inviarlo). impegnatoSql() e
// contaLottiConPrenotazione() contano 'confermato' E 'pubblicato' come
// prenotazione attiva (fix 2026-09-25: prima smettevano di contare appena il
// batch passava a 'generato', anche senza toccare i lotti - vedi
// claude/09c_python_pubblicazione.yaml).
export const batchStatoEnum = pgEnum("batch_stato", [
  "bozza",
  "confermato",
  "pubblicato",
]);

// Stato riga (per singolo lotto dentro un batch): 'attivo' e' l'unico
// stato rilevante per canali statico/asta_online (nessun concetto di
// candidatura). 'candidato'/'accettato' si applicano solo a batch su
// canali asta_fisica - vedi canaleTipoEnum sopra.
export const lottoStatoEnum = pgEnum("lotto_stato", [
  "attivo",
  "candidato",
  "accettato",
]);

// --- Vocabolari aperti (tabelle di lookup, editabili da Impostazioni) --

// Tipo oggetto: oggi solo 'Poster', aperto per futuri tipi (Quadro, ecc.)
export const tipiOggetto = pgTable("tipi_oggetto", {
  id: serial("id").primaryKey(),
  nome: text("nome").notNull().unique(),
  attivo: boolean("attivo").notNull().default(true),
});

// Proprietari (2026-10-01, release 1 Manutenzione): sostituisce l'enum
// chiuso "proprieta" (FP/CV/TERZI). "Di chi e' il pezzo" e' ora un elenco
// aperto, uno per ogni soggetto - FP (la societa'), CV (i due privati
// soci, voce unica) e ogni cliente che ci affida merce.
// - tipo: 'azienda' | 'soci' | 'terzo' (vocabolario applicativo, non enum
//   DB, come ubicazioni.tipo). L'import Excel mappa il foglio STOCK FP sul
//   primo proprietario attivo di tipo 'azienda' e STOCK FOGLI CV sul primo
//   di tipo 'soci', cosi' i nomi si possono cambiare senza rompere l'import.
// - contaValoreAziendale: informativo per ora (nessun totale di magazzino
//   esiste ancora) - il valore di magazzino aziendale si calcolera' solo
//   sui proprietari con questo interruttore acceso (FP), indipendentemente
//   da dove sta la merce.
export const proprietari = pgTable("proprietari", {
  id: serial("id").primaryKey(),
  nome: text("nome").notNull().unique(),
  tipo: text("tipo").notNull().default("terzo"),
  contaValoreAziendale: boolean("conta_valore_aziendale").notNull().default(false),
  attivo: boolean("attivo").notNull().default(true),
});

// Ubicazione fisica ("deposito"): elenco aperto.
// - tipo: 'deposito' (aziendale) | 'presso_proprietario' | 'esposizione' |
//   'asta_fisica'. Vocabolario applicativo, non enum DB. Le ubicazioni
//   'asta_fisica' nascono insieme al canale omonimo (il nome deve restare
//   uguale a quello del canale: legame con Consegna/Rientro) e hanno nome
//   e tipo bloccati.
// - vendibile / fiscale: informativi per ora, non cambiano ancora nessun
//   conteggio. vendibile = i pezzi qui sono pubblicabili sui portali;
//   fiscale = e' il magazzino segnalato a livello fiscale.
// - referente: testo libero (persona o spazio di riferimento).
export const ubicazioni = pgTable("ubicazioni", {
  id: serial("id").primaryKey(),
  nome: text("nome").notNull().unique(),
  tipo: text("tipo").notNull().default("deposito"),
  vendibile: boolean("vendibile").notNull().default(true),
  fiscale: boolean("fiscale").notNull().default(false),
  referente: text("referente"),
  attivo: boolean("attivo").notNull().default(true),
});

// --- Magazzino -----------------------------------------------------------
// Identita' sku: un modello/soggetto specifico di poster. Generazione nuovi
// sku CONFERMATA invariata: sequenza Z-NNNNN (storici restano alfanumerici).
export const sku = pgTable("sku", {
  id: serial("id").primaryKey(),
  skuCode: text("sku_code").notNull().unique(),

  artista: text("artista").notNull(),
  opera: text("opera").notNull(),
  larghezza: numeric("larghezza", { precision: 6, scale: 1 }), // cm
  altezza: numeric("altezza", { precision: 6, scale: 1 }), // cm
  supporto: text("supporto"), // es. TELATO, CARTA - testo libero per ora
  // "Sempre disponibile" (2026-12-30): es. i telati fatti su richiesta. La quantita' a Magazzino non conta per
  // pubblicare (vedi lib/sempre-disponibile.ts) e l'import FP/CV la ignora.
  sempreDisponibile: boolean("sempre_disponibile").notNull().default(false),

  anno: text("anno"), // epoca/anno, facoltativo, testo libero ("circa 1965")

  condizione: condizioneEnum("condizione").notNull().default("A-"),
  tipoId: integer("tipo_id")
    .notNull()
    .references(() => tipiOggetto.id),

  tag: text("tag"), // testo libero personale, nessun vocabolario chiuso
  note: text("note"),

  bloccatoVendita: boolean("bloccato_vendita").notNull().default(false),

  // Valore di carico: OBBLIGATORIO in applicazione quando proprieta=FP
  // (costo di acquisto, per calcolare il margine alla vendita). Nullable
  // a livello DB (non ha senso su CV/TERZI, che non hanno un costo di
  // acquisto aziendale) - vincolo "obbligatorio per FP" fatto rispettare
  // in form/import, non con un CHECK, coerente con lo stile gia' in uso
  // per gli altri campi condizionali di questo schema.
  valoreCarico: numeric("valore_carico", { precision: 10, scale: 2 }),

  // Dati commerciali (livello 2, editati dopo l'inserimento fisico)
  prezzoEbay: numeric("prezzo_ebay", { precision: 10, scale: 2 }),
  prezzoCatawiki: numeric("prezzo_catawiki", { precision: 10, scale: 2 }),
  riservaCatawiki: numeric("riserva_catawiki", { precision: 10, scale: 2 }),
  // Prezzi propri per i portali che di norma DERIVANO da un altro prezzo
  // (Release 9, 2026-11-10, richiesta del cliente): se compilati valgono
  // loro, se vuoti nei file va la regola di sempre (Shopify = prezzo eBay x
  // sconto, Subito = prezzo eBay, Bidspirit = prezzo/riserva Catawiki).
  prezzoShopify: numeric("prezzo_shopify", { precision: 10, scale: 2 }),
  prezzoSubito: numeric("prezzo_subito", { precision: 10, scale: 2 }),
  prezzoBidspirit: numeric("prezzo_bidspirit", { precision: 10, scale: 2 }),
  riservaBidspirit: numeric("riserva_bidspirit", { precision: 10, scale: 2 }),

  // Valori dei campi personalizzati (Release 9): { "<id campo>": valore }.
  // Testo = stringa, numero = numero, elenco = una delle opzioni, si_no = boolean.
  // Chiave assente = vuoto.
  campiPersonalizzati: jsonb("campi_personalizzati").notNull().default({}),

  // Ultimo valore letto da STOCK FP / STOCK FOGLI CV per ciascun campo
  // (Release 10, "regola dei tre valori"): { campo: valore }. Serve a capire,
  // alla reimportazione, se a cambiare e' stato Excel, BATCH o entrambi, e al
  // pulsante "Ripristina valore da Excel". Vuoto = mai importato.
  valoriExcel: jsonb("valori_excel").notNull().default({}),
  // Quando lo sku e' stato "riportato" su Excel (importato da li' oppure
  // segnato dopo aver scaricato il file righe). Null = ancora da riportare.
  riportatoExcelAt: timestamp("riportato_excel_at"),

  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Foto sku: galleria ordinata, upload su Shopify CDN (stagedUploadsCreate +
// fileCreate via Admin API - vedi lib/shopify.ts). url e' il link CDN
// definitivo restituito da Shopify dopo il processing del file caricato.
// ordine=0 e' la copertina (prima immagine mostrata/usata sui portali).
export const fotoSku = pgTable(
  "foto_sku",
  {
    id: serial("id").primaryKey(),
    skuId: integer("sku_id")
      .notNull()
      .references(() => sku.id),
    url: text("url").notNull(),
    ordine: integer("ordine").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("foto_sku_sku_idx").on(table.skuId, table.ordine)]
);

// Registro movimenti: fonte di verita' dello stock, per combinazione
// sku + proprieta + ubicazione. MAI un campo quantita' sovrascritto.
export const movimentiMagazzino = pgTable(
  "movimenti_magazzino",
  {
    id: serial("id").primaryKey(),
    skuId: integer("sku_id")
      .notNull()
      .references(() => sku.id),
    proprietarioId: integer("proprietario_id")
      .notNull()
      .references(() => proprietari.id),
    ubicazioneId: integer("ubicazione_id")
      .notNull()
      .references(() => ubicazioni.id),

    // Vocabolario APERTO per costruzione: carico, vendita_<canale>,
    // vendita_diretta_fattura, correzione, asta_fisica_accettata, ...
    // Testo libero (vincolato in applicazione), non enum DB - per poter
    // aggiungere nuove causali senza modifiche di schema.
    causale: text("causale").notNull(),

    quantitaDelta: integer("quantita_delta").notNull(),
    note: text("note"),

    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("mov_sku_idx").on(table.skuId, table.createdAt)]
);

// --- Pubblicazione (modulo 2026-09-23, struttura di base: canale/batch/
// impegnato) --------------------------------------------------------------
// Canale come entita' di prima classe (vedi canale_entita_prima_classe_
// 2026_09_14 e conferma_architettura_canale_2026_09_23): sostituisce le
// colonne PUB_*/FISICO_* fisse del vecchio Master con righe - aggiungere
// un portale e' inserire una riga, non modificare lo schema.
// "impostazioni" (jsonb) porta il livello 1 (valore fisso/singolo per
// eBay/Shopify/Subito; default di riferimento per Catawiki/Bidspirit, i
// cui livelli 2/3 veri vivono per-batch, non per-canale) - scelta
// deliberata jsonb invece di colonne tipizzate per canale, per restare
// "parassita": un nuovo canale/modulo si aggiunge senza mai alterare
// questa tabella.
export const canali = pgTable("canali", {
  id: serial("id").primaryKey(),
  nome: text("nome").notNull().unique(),
  tipo: canaleTipoEnum("tipo").notNull(),
  // true per i 7 canali "un pezzo alla volta" (Catawiki/Bidspirit/eBay
  // Asta/le 4 fisiche - vedi scope_confermato in controllo_scorte_aste_
  // 2026_09_09), false per Shopify/eBay/Etsy/Subito che lavorano apposta
  // in parallelo sullo stesso pezzo. Guida il calcolo di "impegnato".
  esclusivo: boolean("esclusivo").notNull().default(false),
  attivo: boolean("attivo").notNull().default(true),
  impostazioni: jsonb("impostazioni").notNull().default({}),
  // Colori del portale (Release 12, 2026-11-20): da 1 a 4 colori hex
  // "#RRGGBB". 1 = barra piena, 2-4 = fasce orizzontali; lo sfondo tenue
  // della pagina usa il primo. Vuoto = ricade sulla tabella per nome in
  // src/lib/colori-canali.ts.
  colori: jsonb("colori").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Batch: fascicolo di una singola pubblicazione su un canale. Modello
// batch-con-snapshot (sequenza_operativa_e_batch_2026_09_14): "snapshot"
// resta null finche' il batch e' in bozza (nessun effetto su impegnato),
// viene scritto UNA VOLTA alla conferma e mai piu' ricalcolato - rigenerare
// l'output piu' tardi rilegge lo snapshot, non i dati live del Magazzino.
// "impostazioniBatch" porta i livelli 2/3 (switch di modalita', modificatori
// percentuale/valore) rilevanti solo per Catawiki/Bidspirit - vuoto/ignorato
// per gli altri tipi di canale.
export const batchPubblicazione = pgTable(
  "batch_pubblicazione",
  {
    id: serial("id").primaryKey(),
    canaleId: integer("canale_id")
      .notNull()
      .references(() => canali.id),
    stato: batchStatoEnum("stato").notNull().default("bozza"),
    // Nome scelto dall'utente (facoltativo): se vuoto si mostra "Batch #N".
    nome: text("nome"),
    impostazioniBatch: jsonb("impostazioni_batch").notNull().default({}),
    snapshot: jsonb("snapshot"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    confermatoAt: timestamp("confermato_at"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("batch_pub_canale_idx").on(table.canaleId, table.stato)]
);

// Lotti di un batch: uno sku selezionato per quella pubblicazione.
// "override" (jsonb, opzionale) e' il meccanismo usa-e-getta (override_
// per_lotto_2026_09_14): vince su qualsiasi livello del canale/batch per
// quel campo, non scrive MAI nel Magazzino, non ha storicizzazione oltre
// la vita del batch stesso.
// "consegnatoAt"/"consegnaDettagli" (2026-09-25, sessione 5, flusso Consegna/
// Annulla consegna/Rientro per asta_fisica - vedi
// modulo_pubblicazione_aste_fisiche_flusso_consegna_FINALIZZATO_2026_09_25_
// sessione_5 in knowledge): NON un nuovo valore di lottoStatoEnum apposta
// (decisione 2026-09-14 di non aggiungere un terzo stato lotto) - solo un
// timestamp che, se valorizzato su un lotto "accettato", fa apparire il
// badge "Consegnato" in piu' in UI. consegnaDettagli (jsonb, stesso
// principio usa-e-getta di override) porta {proprieta, ubicazioneOrigineId,
// ubicazioneDestinazioneId, quantita} - SOLO per poter invertire esattamente
// lo stesso movimento da Annulla consegna/Rientro (vedi consegnaLotto in
// pubblicazione-queries.ts), mai ricalcolato/indovinato di nuovo.
export const batchLotti = pgTable(
  "batch_lotti",
  {
    id: serial("id").primaryKey(),
    batchId: integer("batch_id")
      .notNull()
      .references(() => batchPubblicazione.id),
    skuId: integer("sku_id")
      .notNull()
      .references(() => sku.id),
    statoRiga: lottoStatoEnum("stato_riga").notNull().default("attivo"),
    override: jsonb("override"),
    consegnatoAt: timestamp("consegnato_at"),
    consegnaDettagli: jsonb("consegna_dettagli"),
    // Esito del lotto sul portale (2026-12-16, aste Catawiki): in_asta | venduto |
    // non_venduto | scaduto | annullato. NULL = nessuna informazione (batch vecchi:
    // si comportano come prima). Non e' lo stato del batch ne' statoRiga.
    // esitoFonte: portale | manuale | stima (precedenza: portale > manuale > stima).
    // numeroLottoPortale: numero intero del lotto su Catawiki (testo, 9 cifre).
    esito: text("esito"),
    esitoFonte: text("esito_fonte"),
    esitoAt: timestamp("esito_at"),
    numeroLottoPortale: text("numero_lotto_portale"),
    esitoPrezzo: numeric("esito_prezzo", { precision: 10, scale: 2 }),
    // Data in cui il lotto e' stato venduto/concluso sul portale (Catawiki: "Data di termine dell'asta").
    // Un lotto venduto resta "occupato" finche' a Magazzino non c'e' un'uscita del pezzo dopo questa data.
    esitoData: timestamp("esito_data"),
    // Chiusura a mano di un venduto ("gia' scaricato"): da quel momento non occupa piu' lo sku.
    chiusoAt: timestamp("chiuso_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("batch_lotti_batch_idx").on(table.batchId, table.skuId),
    index("batch_lotti_numero_lotto_idx").on(table.numeroLottoPortale),
  ]
);

// Silenziamento errori di validazione output (modulo Pubblicazione,
// generazione output, 2026-09-28): un errore di validazione ricorrente e
// accettato dal cliente per uno sku+canale (es. "zero foto" su uno sku di
// test) puo' essere silenziato per non essere piu' segnalato nel banner di
// avviso ad ogni generazione - la riga resta comunque esclusa dal CSV (il
// silenziamento non forza mai un dato invalido dentro l'export, tocca solo
// la segnalazione). Chiave logica (skuId, canaleId, tipoErrore) - unique per
// evitare doppioni. "Sblocco automatico": NON un campo di stato scritto qui,
// e' calcolato al volo (vedi src/lib/catawiki-resolver.ts) confrontando ogni
// riga con gli errori correnti - se il tipoErrore silenziato non si
// ripresenta piu' per quello sku, il silenziamento e' considerato risolto e
// viene ripulito (DELETE) come effetto collaterale della prossima
// generazione file (mai una scrittura durante il render di una pagina,
// stesso principio del resto del modulo) o dal bottone dedicato nella
// pagina /pubblicazione/silenziamenti.
export const silenziamentiErrore = pgTable(
  "silenziamenti_errore",
  {
    id: serial("id").primaryKey(),
    skuId: integer("sku_id")
      .notNull()
      .references(() => sku.id),
    canaleId: integer("canale_id")
      .notNull()
      .references(() => canali.id),
    // Vocabolario aperto (testo libero, vincolato in applicazione), stesso
    // principio di movimentiMagazzino.causale: "prezzo_mancante_o_sotto_soglia"
    // | "anno_mancante" | "zero_foto" oggi, estendibile senza migrazione se
    // servono altri controlli in futuro.
    tipoErrore: text("tipo_errore").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("silenziamenti_sku_canale_idx").on(table.skuId, table.canaleId),
  ]
);

export const silenziamentiErroreRelations = relations(silenziamentiErrore, ({ one }) => ({
  sku: one(sku, { fields: [silenziamentiErrore.skuId], references: [sku.id] }),
  canale: one(canali, { fields: [silenziamentiErrore.canaleId], references: [canali.id] }),
}));

// --- Registro "esposto" dei portali statici (2026-10-07) -----------------
// Cosa e' realmente caricato su ogni portale statico (Shopify/eBay/Subito/
// Etsy), indipendente dai batch (i batch statici restano usa-e-getta: vedi
// meccanismo_caricato in knowledge). Una riga per sku+canale:
// - quantitaCaricata > 0: lo sku e' online con quel numero di pezzi
// - quantitaCaricata = 0: lo sku era online ed e' stato rimosso (la riga
//   resta per distinguere "mai caricato" da "tornato disponibile")
// Nessuna riga = mai caricato su quel portale.
export const esposizioneCanale = pgTable(
  "esposizione_canale",
  {
    skuId: integer("sku_id")
      .notNull()
      .references(() => sku.id),
    canaleId: integer("canale_id")
      .notNull()
      .references(() => canali.id),
    quantitaCaricata: integer("quantita_caricata").notNull().default(0),
    // Prezzo con cui lo sku e' online su quel portale (2026-10-19): serve
    // alla lista "Da riprezzare". null = non registrato (righe precedenti):
    // in quel caso non si segnala nulla finche' non viene confermato un prezzo.
    prezzoCaricato: numeric("prezzo_caricato", { precision: 10, scale: 2 }),
    // In vetrina sul portale (2026-10-27): true anche con 0 pezzi = prodotto
    // "Esaurito" ancora visibile. false = non c'e' (mai caricato, o archiviato).
    inVetrina: boolean("in_vetrina").notNull().default(false),
    // Numero oggetto / id del portale (eBay): si riempie con "Allinea con il portale".
    idPortale: text("id_portale"),
    // Titolo del prodotto sul portale (Shopify): serve a rimandarlo identico negli
    // aggiornamenti (Shopify lo vuole sempre) senza sovrascrivere quello reale.
    titoloPortale: text("titolo_portale"),
    // Il testo (descrizione/condizione) caricato sul portale era personalizzato (2026-10-28):
    // se poi si torna ai valori automatici la riga va rimandata con il testo automatico.
    testoInviato: boolean("testo_inviato").notNull().default(false),
    aggiornatoAt: timestamp("aggiornato_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.skuId, table.canaleId] })]
);

// Blocco per sku+portale: lo sku NON va pubblicato su quel portale (non
// compare mai in "Da aggiungere"; se era gia' caricato va in "Da togliere").
// Si imposta dalla scheda sku o in blocco dal Magazzino. All'avvio si
// importano gli 0 delle colonne PUB_* del Master.
export const bloccoSkuCanale = pgTable(
  "blocco_sku_canale",
  {
    skuId: integer("sku_id")
      .notNull()
      .references(() => sku.id),
    canaleId: integer("canale_id")
      .notNull()
      .references(() => canali.id),
    // "blocco" = non va mai su quel portale (importato dal Master o impostato
    // a mano); "ritiro" = tolto dal portale con "Ritira da…", si rimette con
    // "Rimetti in vendita". Per il resto il comportamento e' identico.
    motivo: text("motivo").notNull().default("blocco"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.skuId, table.canaleId] })]
);

// Valori scelti a mano per UN portale statico (2026-10-27), come le celle del
// batch Catawiki. null = valore automatico. "modificatoAt" confrontato con
// l'ultimo caricamento dice se la modifica e' ancora da mandare al portale.
export const overridePortale = pgTable(
  "override_portale",
  {
    skuId: integer("sku_id")
      .notNull()
      .references(() => sku.id),
    canaleId: integer("canale_id")
      .notNull()
      .references(() => canali.id),
    quantita: integer("quantita"),
    condizione: text("condizione"),
    descrizione: text("descrizione"),
    modificatoAt: timestamp("modificato_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.skuId, table.canaleId] })]
);

// Tag degli sku (2026-10-30): elenco scelto da menu, gestito in Archivi > Tag.
// "interno" = solo di lavoro (res, no res): non deve mai finire sui portali.
// "soggetto" = tema dello sku (Animali, Sport...). vaiSuShopify e' un
// interruttore pronto per dopo (all'inizio sempre spento): nessun file lo legge.
export const tag = pgTable("tag", {
  id: serial("id").primaryKey(),
  nome: text("nome").notNull().unique(),
  tipo: text("tipo").notNull().default("soggetto"),
  vaiSuShopify: boolean("va_su_shopify").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Un tag puo' essere su molti sku, uno sku puo' avere molti tag (anche
// "res" e "no res" insieme: sku polivalenti).
export const skuTag = pgTable(
  "sku_tag",
  {
    skuId: integer("sku_id")
      .notNull()
      .references(() => sku.id),
    tagId: integer("tag_id")
      .notNull()
      .references(() => tag.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.skuId, table.tagId] }), index("sku_tag_tag_idx").on(table.tagId)]
);

// Ultimo file generato per un portale: "Ho caricato il file" registra
// esattamente queste righe (anche dopo aver chiuso e riaperto l'app).
export const filePortale = pgTable("file_portale", {
  canaleId: integer("canale_id")
    .primaryKey()
    .references(() => canali.id),
  creatoAt: timestamp("creato_at").notNull().defaultNow(),
  nomeFile: text("nome_file").notNull(),
  righe: jsonb("righe").notNull(),
});

// Storico delle operazioni sui portali statici (2026-10-20): una riga per
// sku e per operazione (aggiunto, tolto, riprezzato, ritirato, annullato...).
export const storicoPortale = pgTable(
  "storico_portale",
  {
    id: serial("id").primaryKey(),
    canaleId: integer("canale_id")
      .notNull()
      .references(() => canali.id),
    skuId: integer("sku_id")
      .notNull()
      .references(() => sku.id),
    azione: text("azione").notNull(),
    dettaglio: text("dettaglio"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("storico_portale_canale_idx").on(table.canaleId, table.createdAt)]
);

// --- Relazioni (per db.query.*.findFirst/findMany con `with`) ----------
export const skuRelations = relations(sku, ({ one, many }) => ({
  tipo: one(tipiOggetto, { fields: [sku.tipoId], references: [tipiOggetto.id] }),
  movimenti: many(movimentiMagazzino),
  foto: many(fotoSku),
  batchLotti: many(batchLotti),
}));

export const movimentiMagazzinoRelations = relations(movimentiMagazzino, ({ one }) => ({
  sku: one(sku, { fields: [movimentiMagazzino.skuId], references: [sku.id] }),
  proprietario: one(proprietari, {
    fields: [movimentiMagazzino.proprietarioId],
    references: [proprietari.id],
  }),
  ubicazione: one(ubicazioni, {
    fields: [movimentiMagazzino.ubicazioneId],
    references: [ubicazioni.id],
  }),
}));

export const fotoSkuRelations = relations(fotoSku, ({ one }) => ({
  sku: one(sku, { fields: [fotoSku.skuId], references: [sku.id] }),
}));

export const canaliRelations = relations(canali, ({ many }) => ({
  batch: many(batchPubblicazione),
}));

export const batchPubblicazioneRelations = relations(batchPubblicazione, ({ one, many }) => ({
  canale: one(canali, { fields: [batchPubblicazione.canaleId], references: [canali.id] }),
  lotti: many(batchLotti),
}));

export const batchLottiRelations = relations(batchLotti, ({ one }) => ({
  batch: one(batchPubblicazione, {
    fields: [batchLotti.batchId],
    references: [batchPubblicazione.id],
  }),
  sku: one(sku, { fields: [batchLotti.skuId], references: [sku.id] }),
}));

// Impostazioni globali dell'app (Release 9): una riga per chiave, valore
// jsonb. Oggi: "regole_prezzi" (sconto Shopify, soglia/riserva Catawiki,
// offerta minima eBay, fasce quantita'). Riga assente = valori standard.
export const impostazioniApp = pgTable("impostazioni_app", {
  chiave: text("chiave").primaryKey(),
  valore: jsonb("valore").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Campi personalizzati degli sku (Release 9, 2026-11-10): colonne aggiunte
// dall'utente "stile Excel" (nome + tipo), mostrate in Magazzino e nella
// scheda sku. Il valore sta in sku.campi_personalizzati (jsonb) sotto la
// chiave = id del campo. tipo: testo | numero | elenco | si_no. opzioni:
// solo per "elenco" (array di stringhe).
export const campiPersonalizzati = pgTable("campi_personalizzati", {
  id: serial("id").primaryKey(),
  nome: text("nome").notNull().unique(),
  tipo: text("tipo").notNull().default("testo"),
  opzioni: jsonb("opzioni").notNull().default([]),
  ordine: integer("ordine").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
