import { getRegolePrezzi } from "@/db/impostazioni-app-queries";
import { getSkuConFotoPerse, getUltimoControlloFoto } from "@/db/foto-perse-queries";
import { ControlloFotoPerse } from "@/components/magazzino/controllo-foto-perse";
import { getCampiPersonalizzati } from "@/db/campi-personalizzati-queries";
import { Header } from "@/components/header";
import { getMagazzino, getSupportiPresenti, getProprietariAttivi, getTipiOggetto, getUbicazioniAttive, type ColonnaOrdinabile } from "@/db/queries";
import { getCanaliStatici } from "@/db/esposizione-queries";
import { VistaMagazzino } from "@/components/magazzino/vista-magazzino";
import { getTagBrevi } from "@/db/tag-queries";
import { CodiciSku } from "@/components/magazzino/codici-sku";
import { TestataMagazzino } from "@/components/magazzino/testata-magazzino";
import { calcolaTestata } from "@/lib/testata-magazzino";
import { campiMancanti } from "@/lib/campi-mancanti-pubblicazione";
import { getBlocchiConUso, prossimoSkuLibero } from "@/db/codici-sku-queries";
import { DIMENSIONE_BLOCCO_STANDARD } from "@/lib/codici-sku";
import { leggiTagParam } from "@/lib/tag-filtro";
import { leggiSupportoParam } from "@/lib/supporto";

// Whitelist di validazione del parametro URL ?ordina= (2026-09-23, estesa a
// tutte le colonne per regola permanente - vedi ColonnaOrdinabile in
// src/db/queries.ts e MAPPA_ORDINABILI in vista-magazzino.tsx, che devono
// restare allineate a questa lista).
const COLONNE_ORDINABILI: ColonnaOrdinabile[] = [
  "skuCode", "artista", "opera", "larghezza", "supporto", "anno", "tipo", "condizione",
  "proprieta", "deposito", "disponibile", "numeroFoto", "valoreCarico", "prezzoEbay", "prezzoCatawiki",
  "riservaCatawiki", "prezzoShopify", "prezzoSubito", "prezzoBidspirit", "riservaBidspirit", "tag", "note", "stato", "creato", "aggiornato", "datiMancanti",
];

type SearchParams = {
  q?: string;
  tipo?: string;
  condizione?: string;
  proprieta?: string;
  deposito?: string;
  bloccato?: string;
  disponibilita?: string;
  sempre?: string;
  senzafoto?: string;
  fotoperse?: string;
  skueliminato?: string;
  ordina?: string;
  direzione?: string;
  // "Solo con dati mancanti" (2026-09-29, indicatore Magazzino generale) -
  // vedi src/lib/campi-mancanti-pubblicazione.ts e campiMancantiCountSql in
  // src/db/queries.ts.
  mancanti?: string;
  // Filtro per tag: id separati da virgola (lo sku deve averli tutti).
  tag?: string;
  // Filtro "Senza il tag": id separati da virgola.
  notag?: string;
  supporto?: string;
  // Valore di carico minimo/massimo (2026-12-16), interi in euro.
  valoreCaricoMin?: string;
  valoreCaricoMax?: string;
};

// Solo interi >= 0: un valore non valido si ignora, mai un errore.
function numeroParam(v: string | undefined): number | undefined {
  if (!v) return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : undefined;
}

export const dynamic = "force-dynamic";

export default async function MagazzinoPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const { q, skueliminato } = sp;

  const tipoId = sp.tipo && sp.tipo !== "tutti" ? Number(sp.tipo) : undefined;
  const condizione = sp.condizione && sp.condizione !== "tutti" ? sp.condizione : undefined;
  const proprietarioId = sp.proprieta && Number.isInteger(Number(sp.proprieta)) && Number(sp.proprieta) > 0 ? Number(sp.proprieta) : undefined;
  const ubicazioneId = sp.deposito && Number.isInteger(Number(sp.deposito)) && Number(sp.deposito) > 0 ? Number(sp.deposito) : undefined;
  const bloccato = sp.bloccato === "si" || sp.bloccato === "no" ? sp.bloccato : undefined;
  const disponibilita = sp.disponibilita === "disponibile" || sp.disponibilita === "esaurito" ? sp.disponibilita : undefined;
  const senzaFoto = sp.senzafoto === "si";
  const soloSempre = sp.sempre === "si";
  const soloFotoPerse = sp.fotoperse === "si";
  const soloDatiMancanti = sp.mancanti === "si";
  const tagIds = leggiTagParam(sp.tag);
  const escludiTagIds = leggiTagParam(sp.notag);
  const supporti = leggiSupportoParam(sp.supporto);
  const ordina = sp.ordina && ((COLONNE_ORDINABILI as string[]).includes(sp.ordina) || /^cp_\d+$/.test(sp.ordina)) ? (sp.ordina as ColonnaOrdinabile) : undefined;
  const direzione = sp.direzione === "desc" ? "desc" : sp.direzione === "asc" ? "asc" : undefined;
  const valoreCaricoMin = numeroParam(sp.valoreCaricoMin);
  const valoreCaricoMax = numeroParam(sp.valoreCaricoMax);

  const filtriAttivi = Boolean(soloSempre || soloFotoPerse || q || tipoId || condizione || proprietarioId || ubicazioneId || bloccato || disponibilita || senzaFoto || soloDatiMancanti || tagIds.length > 0 || escludiTagIds.length > 0 || supporti.length > 0 || valoreCaricoMin != null || valoreCaricoMax != null);

  const regolePrezzi = await getRegolePrezzi();
  const campiPersonalizzati = await getCampiPersonalizzati();
  const [righe, tipi, proprietari, ubicazioni, canaliStatici, tagDisponibili, prossimoLibero, blocchiCodici, righeTutte, supportiPresenti] = await Promise.all([
    getMagazzino({ ricerca: q, tagIds, escludiTagIds, supporti, tipoId, condizione, proprietarioId, ubicazioneId, bloccato, disponibilita, soloSempre, senzaFoto, soloDatiMancanti, valoreCaricoMin, valoreCaricoMax, ordina, direzione }),
    getTipiOggetto(),
    getProprietariAttivi(),
    getUbicazioniAttive(),
    getCanaliStatici(),
    getTagBrevi(),
    prossimoSkuLibero(),
    getBlocchiConUso(),
    // La testata vale per tutto il magazzino: se ci sono filtri serve l'elenco completo.
    filtriAttivi ? getMagazzino({}) : Promise.resolve(null),
    getSupportiPresenti(),
  ]);
  const conFotoPerse = await getSkuConFotoPerse(await getUltimoControlloFoto());
  const righeConFoto = righe
    .map((r) => ({ ...r, fotoPerse: conFotoPerse.has(r.id) }))
    .filter((r) => !soloFotoPerse || r.fotoPerse);

  const testata = calcolaTestata(
    righeTutte ?? righe,
    new Set(proprietari.filter((p) => p.contaValoreAziendale).map((p) => p.id)),
    regolePrezzi.sogliaMinimaCatawiki
  );

  // Numeri sui chip veloci: su tutto il magazzino (non bloccati esclusi: qui si contano tutti).
  const base = righeTutte ?? righe;
  const conteggi = {
    senzaFoto: base.filter((r) => r.numeroFoto === 0).length,
    fotoPerse: base.filter((r) => conFotoPerse.has(r.id)).length,
    mancanti: base.filter((r) => campiMancanti(r, regolePrezzi.sogliaMinimaCatawiki).length > 0).length,
    bloccati: base.filter((r) => r.bloccatoVendita).length,
    sempre: base.filter((r) => r.sempreDisponibile).length,
  };

  return (
    <div className="min-h-full flex flex-col">
      <Header />
      <main className="mx-auto w-full max-w-[2200px] flex-1 px-4 py-8">
        {skueliminato && (
          <div className="mb-4 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">Sku eliminato.</div>
        )}
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold tracking-tight">Magazzino</h1>
            <p className="text-sm text-muted-foreground">{righeConFoto.length} sku {filtriAttivi ? "con questi filtri" : "totali"}</p>
          </div>
          <CodiciSku prossimo={prossimoLibero} blocchi={blocchiCodici} dimensioneStandard={DIMENSIONE_BLOCCO_STANDARD} />
        </div>

        <TestataMagazzino dati={testata} />

        <ControlloFotoPerse />

        <VistaMagazzino
          righe={righeConFoto}
          conteggi={conteggi}
          canaliStatici={canaliStatici.map((c) => ({ id: c.id, nome: c.nome }))}
          tagDisponibili={tagDisponibili}
          supportiPresenti={supportiPresenti}
          sogliaCatawiki={regolePrezzi.sogliaMinimaCatawiki}
          campiPersonalizzati={campiPersonalizzati}
          tipi={tipi}
          proprietari={proprietari}
          ubicazioni={ubicazioni}
          filtriAttivi={filtriAttivi}
          filtriIniziali={{
            q: q ?? "",
            tipo: tipoId ? String(tipoId) : "tutti",
            condizione: condizione ?? "tutti",
            proprieta: proprietarioId ? String(proprietarioId) : "tutti",
            deposito: ubicazioneId ? String(ubicazioneId) : "tutti",
            bloccato: bloccato ?? "tutti",
            disponibilita: disponibilita ?? "tutti",
            senzafoto: senzaFoto ? "si" : "no",
            sempre: soloSempre ? "si" : "no",
            fotoperse: soloFotoPerse ? "si" : "no",
            mancanti: soloDatiMancanti ? "si" : "no",
            tag: tagIds.join(","),
            notag: escludiTagIds.join(","),
            supporto: supporti.join(","),
            valoreCaricoMin: sp.valoreCaricoMin ?? "",
            valoreCaricoMax: sp.valoreCaricoMax ?? "",
          }}
          ordinaAttuale={ordina}
          direzioneAttuale={direzione ?? "asc"}
        />
      </main>
    </div>
  );
}
