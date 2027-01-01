"use client";

import { SkuAnteprima } from "@/components/sku-anteprima";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CellTesto } from "@/components/magazzino/editable-cell";
import { FiltroTag } from "@/components/tag/filtro-tag";
import { BarraFiltri, CampoFiltro, type ChipFiltro } from "@/components/filtri/barra-filtri";
import { BarraSelezione } from "@/components/filtri/barra-selezione";
import { TitoloColonnaOrdinabile } from "@/components/filtri/titolo-colonna-ordinabile";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChevronDown } from "lucide-react";
import { AssegnaTagSelezione } from "@/components/tag/assegna-tag-dialog";
import type { TagBreve } from "@/db/tag-queries";
import {
  confermaFileAction,
  generaFilePortaleAction,
  generaFiltriShopifyAction,
  ripristinaCellePortaleAction,
  ritiraDaPortaliAction,
  salvaCellaPortaleAction,
  scartaFileAction,
  segnaFattoAction,
  sospendiAction,
  type FileGenerato,
} from "@/app/pubblicazione/esposizione-actions";
import { useSelezioneMultipla } from "@/lib/selezione-multipla";
import { generaPacchettoAction, scollegaSkuAction } from "@/app/pubblicazione/subito-actions";
import { descriviLavoro, salvaInAttesa, scaricaZip } from "@/lib/subito-passo";
import { SelettoreColonneLotti, useColonneVisibili } from "@/components/pubblicazione/selettore-colonne-lotti";
import { apriLink } from "@/lib/apri-link";
import {
  ETICHETTA_MOTIVO_MODIFICA,
  ETICHETTA_STATO,
  riassuntoModifiche,
  cosaManca,
  type RigaPortale,
  type StatoRiga,
} from "@/lib/tabella-portale";
import { prezziDiversi } from "@/lib/esposizione";
import { pl } from "@/lib/plurale";
import { contaElencoSku, leggiElencoSku } from "@/lib/elenco-sku";

// Colonne a scelta, uguali su tutti i portali; su Subito Pezzi e Condizione partono nascoste.
const colonnePortale = (portale: string) => [
  { id: "prezzo", etichetta: "Prezzo", defaultVisibile: true },
  { id: "descrizione", etichetta: "Descrizione", defaultVisibile: true },
  { id: "pezzi", etichetta: "Pezzi ora → dopo", defaultVisibile: portale !== "Subito" },
  { id: "condizione", etichetta: "Condizione", defaultVisibile: portale !== "Subito" },
];

type Filtro = "tutti" | "da-inviare" | "nuovo" | "modificato" | "personalizzati" | "togliere" | "collegare" | "completare";

const euro = (n: number | null) => (n === null ? "—" : `${n.toFixed(2).replace(".", ",")} €`);

const SFONDO: Record<StatoRiga, string> = {
  online: "",
  nuovo: "bg-emerald-500/10",
  modificato: "bg-amber-400/15",
  esaurito: "bg-orange-400/15",
  archiviare: "bg-red-500/10",
};
const CHIP: Record<StatoRiga, string> = {
  online: "text-muted-foreground",
  nuovo: "bg-emerald-500/20 text-emerald-900 dark:text-emerald-200",
  modificato: "bg-amber-400/30 text-amber-950 dark:text-amber-100",
  esaurito: "bg-orange-400/30 text-orange-950 dark:text-orange-100",
  archiviare: "bg-red-500/20 text-red-950 dark:text-red-100",
};
const ORDINE: Record<StatoRiga, number> = { nuovo: 0, modificato: 1, esaurito: 2, archiviare: 3, online: 4 };
const LIMITE_RIGHE = 300;

function scarica(nome: string, testo: string) {
  const url = URL.createObjectURL(new Blob([testo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

function CellaDescrizione({ r, salva }: { r: RigaPortale; salva: (v: string | null) => void }) {
  const [aperta, setAperta] = useState(false);
  const [bozza, setBozza] = useState(r.descrizioneOverride ?? "");
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setBozza(r.descrizioneOverride ?? "");
          setAperta(true);
        }}
        className="rounded px-1.5 py-1 text-left text-xs hover:bg-muted/60"
      >
        {r.descrizioneOverride ? <span className="font-medium">Personalizzata</span> : <span className="text-muted-foreground">Automatica</span>}
      </button>
      <Dialog open={aperta} onOpenChange={setAperta}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Descrizione di {r.skuCode} su questo portale</DialogTitle>
            <DialogDescription>
              Sostituisce il blocco Artista / Opera / Epoca / Dimensioni / Condizioni. Garanzia e Spedizione restano. Una riga per capoverso. Vuota = descrizione automatica.
            </DialogDescription>
          </DialogHeader>
          <Textarea value={bozza} onChange={(e) => setBozza(e.target.value)} rows={10} />
          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="ghost" onClick={() => { salva(null); setAperta(false); }}>
              Torna all&apos;automatica
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setAperta(false)}>Annulla</Button>
              <Button type="button" onClick={() => { salva(bozza); setAperta(false); }}>Salva</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// Istruzioni ricavate dal nome del file (il nome contiene numero, tipo e spunte).
function istruzioneDaNome(nome: string, portale: string): string {
  if (portale === "Shopify") {
    if (nome.includes("[SOVRASCRIVI+PUBBLICA]")) return 'Shopify: Importa, spunta "Sovrascrivi" e "Pubblica i nuovi prodotti".';
    return 'Shopify: Importa, spunta solo "Sovrascrivi" (togli "Pubblica i nuovi prodotti").';
  }
  return nome.includes("DA-PROVARE") ? "eBay: File Exchange. DA PROVARE su 1–2 annunci." : "eBay: File Exchange.";
}

export function TabellaPortale({
  canaleId,
  nomePortale,
  righe,
  file,
  tagDisponibili,
  tagPerSku,
  skuDaCollegare = [],
  linkAnnunci = {},
}: {
  canaleId: number;
  nomePortale: string;
  righe: RigaPortale[];
  tagDisponibili: TagBreve[];
  // id sku -> id dei tag dello sku; il filtro tiene gli sku che hanno TUTTI i tag scelti.
  tagPerSku: Record<number, number[]>;
  file: { nomi: string[]; creatoAtTesto: string; righe: number } | null;
  // Solo Subito: sku forse gia' online con un annuncio ancora da collegare.
  skuDaCollegare?: number[];
  // Solo Subito: indirizzo di ogni annuncio (per id).
  linkAnnunci?: Record<string, string>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [cerca, setCerca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("tutti");
  const [tagScelti, setTagScelti] = useState<number[]>([]);
  // null = ordine predefinito (prima gli sku con modifiche in attesa, poi per SKU)
  const [ordinamento, setOrdinamento] = useState<{ chiave: string; dir: "asc" | "desc" } | null>(null);
  const [mostraTutte, setMostraTutte] = useState(false);
  const [esito, setEsito] = useState<{ ok: boolean; testo: string; dettaglio?: string[] } | null>(null);
  const conFile = nomePortale === "Shopify" || nomePortale === "eBay";
  const soloSegna = !conFile;
  const [scaricati, setScaricati] = useState<FileGenerato[]>([]);

  const eSubito = nomePortale === "Subito";
  const incerti = useMemo(() => new Set(skuDaCollegare), [skuDaCollegare]);
  const daVerificare = (r: RigaPortale) => r.stato === "nuovo" && incerti.has(r.skuId);

  // Chi non ha foto o prezzo non si puo' pubblicare: sta a parte e non conta
  // tra le cose da fare.
  const manca = (r: RigaPortale) => (daVerificare(r) ? null : cosaManca(r, nomePortale));
  const chiaveColonne = `${nomePortale.toLowerCase()}-portale`;
  const colonne = useMemo(() => colonnePortale(nomePortale), [nomePortale]);
  const scelteColonne = useColonneVisibili(chiaveColonne, colonne);
  const vede = (id: string) => scelteColonne[id] !== false;
  const griglia = ["1.25rem", "6rem", "minmax(6rem,1fr)", vede("pezzi") && "7.5rem", vede("prezzo") && "6.5rem", vede("condizione") && "8rem", vede("descrizione") && "6rem", "8.5rem"].filter(Boolean).join(" ");
  const [daScollegare, setDaScollegare] = useState<number | null>(null);

  const riassunto = useMemo(() => riassuntoModifiche(righe), [righe]);
  const nCollegare = righe.filter(daVerificare).length;
  const nCompletare = righe.filter((r) => manca(r) !== null).length;
  const totale = riassunto.totale - nCompletare;
  const nPubblicare = riassunto.nuovi - nCollegare - nCompletare;

  const filtrate = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    // Elenco di sku incollato (come nei picker): tiene solo quei codici.
    const elenco = leggiElencoSku(cerca);
    const codici = elenco ? new Set(elenco) : null;
    return righe
      .filter((r) => {
        if (codici) {
          if (!codici.has(r.skuCode.toUpperCase())) return false;
        } else if (q && !`${r.skuCode} ${r.artista} ${r.opera}`.toLowerCase().includes(q)) return false;
        if (tagScelti.length > 0) {
          const suoi = tagPerSku[r.skuId] ?? [];
          if (!tagScelti.every((t) => suoi.includes(t))) return false;
        }
        if (filtro === "da-inviare") return r.stato !== "online" && manca(r) === null;
        if (filtro === "completare") return manca(r) !== null;
        if (filtro === "nuovo" && manca(r) !== null) return false;
        if (filtro === "collegare") return daVerificare(r);
        if (filtro === "togliere") return r.stato === "esaurito" || r.stato === "archiviare";
        if (filtro === "nuovo" && daVerificare(r)) return false;
        if (filtro === "personalizzati") return r.pezziOverride !== null || r.condizioneOverride !== null || r.descrizioneOverride !== null;
        if (filtro === "nuovo" || filtro === "modificato") return r.stato === filtro;
        return true;
      })
      .sort((a, b) => {
        if (!ordinamento) return ORDINE[a.stato] - ORDINE[b.stato] || a.skuCode.localeCompare(b.skuCode);
        const segno = ordinamento.dir === "desc" ? -1 : 1;
        if (ordinamento.chiave === "stato") return segno * (ORDINE[a.stato] - ORDINE[b.stato] || a.skuCode.localeCompare(b.skuCode));
        if (ordinamento.chiave === "prezzo") return segno * ((Number(a.prezzoOggi) || 0) - (Number(b.prezzoOggi) || 0) || a.skuCode.localeCompare(b.skuCode));
        if (ordinamento.chiave === "opera") return segno * (`${a.artista} ${a.opera}`.localeCompare(`${b.artista} ${b.opera}`, "it") || a.skuCode.localeCompare(b.skuCode));
        return segno * a.skuCode.localeCompare(b.skuCode);
      });
    // daVerificare e manca dipendono solo da "incerti" e "nomePortale".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [righe, cerca, filtro, tagScelti, tagPerSku, ordinamento, incerti, nomePortale]);

  const mostrate = mostraTutte ? filtrate : filtrate.slice(0, LIMITE_RIGHE);
  const { selezionati, setSelezionati, gestisciSeleziona, segnalaShift, selezionaTutti } =
    useSelezioneMultipla<number>(mostrate.map((r) => r.skuId), { mantieni: true });
  const scelti = righe.filter((r) => selezionati.has(r.skuId));
  const tutti = mostrate.length > 0 && mostrate.every((r) => selezionati.has(r.skuId));
  const sceltiDaInviare = scelti.filter((r) => r.stato !== "online").length;
  const nFile = scelti.length > 0 ? sceltiDaInviare : totale;
  // Su Subito "Segna come fatto" vale solo per le righe scelte: centinaia di
  // annunci non si registrano tutti insieme per sbaglio.
  const nFatti = eSubito ? scelti.filter((r) => r.stato !== "online" && !daVerificare(r)).length : nFile;

  // File per Claude (Subito): solo le righe spuntate per cui c'e' qualcosa da fare.
  const nelPacchetto = scelti.filter((r) => r.stato !== "online" && !daVerificare(r) && manca(r) === null);
  const lavoro = {
    togli: nelPacchetto.filter((r) => r.stato === "esaurito" || r.stato === "archiviare").length,
    modifica: nelPacchetto.filter((r) => r.stato === "modificato").length,
    pubblica: nelPacchetto.filter((r) => r.stato === "nuovo").length,
  };
  const spiegaVista: Partial<Record<Filtro, string>> = {
    togliere: `Non sono più disponibili ma risultano ancora disponibili su ${nomePortale}.`,
    modificato: `Su ${nomePortale} c'è un prezzo, un testo o una quantità vecchia.`,
    nuovo: `Disponibili ma non ancora in vendita su ${nomePortale}.`,
    completare: "Manca la foto o il prezzo: completali in Magazzino.",
    collegare: "Forse sono già online: collegali qui sopra.",
  };

  const chips: ChipFiltro[] = [];
  const nElencoSku = contaElencoSku(cerca);
  if (nElencoSku > 0) chips.push({ id: "elenco-sku", etichetta: "Elenco sku", valore: `${nElencoSku} codici`, rimuovi: () => setCerca("") });
  for (const t of tagDisponibili.filter((x) => tagScelti.includes(x.id))) {
    chips.push({ id: `tag-${t.id}`, etichetta: "Tag", valore: t.nome, rimuovi: () => setTagScelti(tagScelti.filter((x) => x !== t.id)) });
  }

  // Clic sul titolo di colonna: crescente, poi decrescente, poi ordine predefinito.
  function ordinaPer(chiave: string) {
    setOrdinamento((o) => (o && o.chiave === chiave ? (o.dir === "asc" ? { chiave, dir: "desc" } : null) : { chiave, dir: "asc" }));
  }

  function esegui(fn: () => Promise<{ ok: boolean; errore?: string; messaggio?: string }>, dopo?: () => void) {
    start(async () => {
      const r = await fn();
      setEsito({ ok: r.ok, testo: r.ok ? (r.messaggio ?? "Fatto.") : (r.errore ?? "Errore.") });
      if (r.ok) dopo?.();
      router.refresh();
    });
  }

  function scaricaFile() {
    start(async () => {
      const r = await generaFilePortaleAction(canaleId, scelti.map((x) => x.skuId));
      if (!r.ok || !r.files || r.files.length === 0) {
        setEsito({
          ok: false,
          testo: r.errore ?? "Errore.",
          dettaglio: r.scartati?.map((s) => `${s.skuCode}: ${s.motivo}`),
        });
        return;
      }
      setScaricati(r.files);
      // Un file alla volta, con una pausa: il browser blocca i download in raffica.
      for (const f of r.files) {
        scarica(f.nome, f.csv);
        await new Promise((ok) => setTimeout(ok, 400));
      }
      setEsito({
        ok: true,
        testo: `${r.files.length} ${r.files.length === 1 ? "file scaricato" : "file scaricati"} (${r.inclusi} sku). Caricali su ${nomePortale} nell'ordine indicato qui sotto, poi premi "Ho caricato il file".`,
        dettaglio: r.scartati?.length ? r.scartati.map((s) => `Esclusi: ${s.skuCode} — ${s.motivo}`) : undefined,
      });
      setSelezionati(new Set());
      router.refresh();
    });
  }

  // Categoria e campi dei filtri del sito per tutti i prodotti gia' su Shopify.
  function scaricaFiltri() {
    start(async () => {
      const r = await generaFiltriShopifyAction(canaleId);
      const f = r.files?.[0];
      if (!r.ok || !f) {
        setEsito({ ok: false, testo: r.errore ?? "Errore." });
        return;
      }
      scarica(f.nome, f.csv);
      setEsito({ ok: true, testo: `File dei filtri scaricato (${f.nSku} sku): ${f.nome}`, dettaglio: [f.istruzione] });
    });
  }

  function generaPacchettoSubito() {
    start(async () => {
      const r = await generaPacchettoAction(canaleId, nelPacchetto.map((x) => x.skuId));
      const p = r.pacchetto;
      if (!r.ok || !p) {
        setEsito({ ok: false, testo: r.errore ?? "Errore." });
        return;
      }
      if (!p.zipBase64) {
        setEsito({ ok: false, testo: "Nessuna riga è pronta: vedi i motivi.", dettaglio: p.scartati });
        return;
      }
      const nome = `pacchetto_subito_${new Date().toISOString().slice(0, 10)}.zip`;
      scaricaZip(nome, p.zipBase64);
      salvaInAttesa(canaleId, { nome, ids: nelPacchetto.map((x) => x.skuId), ...p.quanti });
      setEsito(p.scartati.length > 0 ? { ok: false, testo: "Alcune righe sono rimaste fuori dal file:", dettaglio: p.scartati } : null);
      setSelezionati(new Set());
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  function salvaCella(skuId: number, campo: "quantita" | "condizione" | "descrizione", valore: string | null) {
    start(async () => {
      const r = await salvaCellaPortaleAction(skuId, canaleId, campo, valore);
      if (!r.ok) setEsito({ ok: false, testo: r.errore ?? "Errore." });
      router.refresh();
    });
  }

  return (
    <section className="mb-6" aria-label={`Tabella ${nomePortale}`}>
      {!eSubito && (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/50 bg-amber-400/10 px-4 py-3">
        <div>
          <div className="text-base font-semibold">
            {totale === 0 ? "Nessuna modifica in attesa" : `${totale} ${pl(totale, "modifica", "modifiche")} in attesa`}
          </div>
          <div className="text-xs text-muted-foreground">
            {`${nPubblicare} da pubblicare · ${riassunto.modificati} da modificare · ${riassunto.esauriti + riassunto.archiviati} da togliere${nCompletare > 0 ? ` · ${nCompletare} da completare (non contati)` : ""}`}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {conFile && file ? (
            // File già scaricato: il passo successivo è dire che l'hai caricato sul portale.
            <Button type="button" disabled={pending} onClick={() => esegui(() => confermaFileAction(canaleId), () => setScaricati([]))}>
              {pending ? "…" : "Ho caricato il file"}
            </Button>
          ) : conFile ? (
            <Button type="button" disabled={pending || nFile === 0} onClick={scaricaFile}>
              {pending ? "…" : `Scarica file ${nomePortale} (${nFile})`}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={pending || nFatti === 0}
              onClick={() => esegui(() => segnaFattoAction(canaleId, scelti.filter((x) => !daVerificare(x)).map((x) => x.skuId)), () => setSelezionati(new Set()))}
            >
              {pending ? "…" : `Segna come fatto (${nFatti})`}
            </Button>
          )}
          {conFile && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" disabled={pending}>
                  Altre azioni <ChevronDown className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80">
                {file && (
                  <DropdownMenuItem className="flex-col items-start gap-0.5" disabled={nFile === 0} onSelect={scaricaFile}>
                    <span className="font-medium">Genera un nuovo file ({nFile})</span>
                    <span className="text-xs text-muted-foreground">Sostituisce il file già pronto con uno nuovo.</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  className="flex-col items-start gap-0.5"
                  disabled={nFile === 0}
                  onSelect={() => esegui(() => segnaFattoAction(canaleId, scelti.map((x) => x.skuId)), () => setSelezionati(new Set()))}
                >
                  <span className="font-medium">Segna come fatto, senza file ({nFile})</span>
                  <span className="text-xs text-muted-foreground">Per modifiche che hai già fatto a mano sul portale.</span>
                </DropdownMenuItem>
                {nomePortale === "Shopify" && (
                  <DropdownMenuItem className="flex-col items-start gap-0.5" onSelect={scaricaFiltri}>
                    <span className="font-medium">File dei filtri del sito</span>
                    <span className="text-xs text-muted-foreground">Autore, tema, misura, epoca e formato di tutti i prodotti già online.</span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      )}
      {conFile && (scaricati.length > 0 || file) && (
        <div className="mb-3 rounded-md border px-3 py-2 text-xs">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="font-medium">
              File da caricare su {nomePortale}
              {file ? ` (generati il ${file.creatoAtTesto}, ${file.righe} sku)` : ""}
            </span>
            {file && (
              <button type="button" className="text-muted-foreground underline-offset-4 hover:underline" onClick={() => esegui(() => scartaFileAction(canaleId), () => setScaricati([]))}>
                Scarta
              </button>
            )}
          </div>
          <ol className="flex flex-col gap-1">
            {(scaricati.length > 0 ? scaricati.map((f) => ({ nome: f.nome, nSku: f.nSku, csv: f.csv, istruzione: f.istruzione })) : (file?.nomi ?? []).map((n) => ({ nome: n, nSku: null as number | null, csv: null as string | null, istruzione: istruzioneDaNome(n, nomePortale) }))).map((f) => (
              <li key={f.nome} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-mono">{f.nome}</span>
                {f.nSku !== null && <span className="text-muted-foreground">({f.nSku} sku)</span>}
                <span className="text-muted-foreground">— {f.istruzione}</span>
                {f.csv && (
                  <button type="button" className="underline-offset-4 hover:underline" onClick={() => scarica(f.nome, f.csv!)}>
                    scarica di nuovo
                  </button>
                )}
              </li>
            ))}
          </ol>
          <p className="mt-1 text-muted-foreground">Carica nell&apos;ordine del numero davanti al nome. Se non carichi tutti i file, non premere &quot;Ho caricato il file&quot;.</p>
        </div>
      )}
      {soloSegna && !eSubito && (
        <p className="mb-3 text-xs text-muted-foreground">
          Il file per {nomePortale} non è ancora pronto: fai le modifiche sul portale e poi premi &quot;Segna come fatto&quot;.
        </p>
      )}

      {esito && (
        <div className={`mb-3 rounded-md border px-3 py-2 text-sm ${esito.ok ? "bg-emerald-500/10" : "bg-destructive/10 text-destructive"}`}>
          <div className="flex items-start justify-between gap-3">
            <span>{esito.testo}</span>
            <button type="button" className="shrink-0 text-xs opacity-70 hover:opacity-100" onClick={() => setEsito(null)}>Chiudi</button>
          </div>
          {esito.dettaglio && esito.dettaglio.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs">{esito.dettaglio.slice(0, 8).map((d) => <li key={d}>{d}</li>)}</ul>
          )}
        </div>
      )}

      <div className="rounded-xl border">
        <div className="px-4 py-3">
          <BarraFiltri
            className=""
            ricerca={cerca}
            onRicerca={setCerca}
            segnaposto="Cerca o incolla un elenco di sku…"
            chips={chips}
            onAzzera={() => setTagScelti([])}
          >
            <CampoFiltro etichetta="Tag">
              <FiltroTag tag={tagDisponibili} valore={tagScelti} onChange={setTagScelti} />
            </CampoFiltro>
          </BarraFiltri>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtro per stato">
            {(([
                ["tutti", "Tutti", righe.length, ""],
                ["da-inviare", "Da fare", totale, ""],
                ["nuovo", "Da pubblicare", nPubblicare, "bg-emerald-500/40"],
                ["modificato", "Da modificare", riassunto.modificati, "bg-amber-400/50"],
                ["togliere", "Da togliere", riassunto.esauriti + riassunto.archiviati, "bg-red-500/40"],
                // Solo Subito, e solo se ce ne sono.
                ...(nCollegare > 0 ? [["collegare", "Da collegare", nCollegare, ""]] : []),
                ["completare", "Da completare", nCompletare, "bg-orange-400/50"],
              ]) as [Filtro, string, number, string][]
            ).map(([k, nome, n, colore]) => (
              <button
                key={k}
                type="button"
                aria-pressed={filtro === k}
                onClick={() => setFiltro(k)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors ${
                  filtro === k ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                }`}
              >
                {colore && <span className={`size-2.5 rounded-full ${colore}`} />}
                {nome} <span className="opacity-70">{n}</span>
              </button>
            ))}
            <button
              type="button"
              aria-pressed={filtro === "personalizzati"}
              onClick={() => setFiltro(filtro === "personalizzati" ? "tutti" : "personalizzati")}
              className={`inline-flex h-7 items-center rounded-full border px-3 text-xs transition-colors ${
                filtro === "personalizzati" ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              }`}
            >
              Modificati a mano
            </button>
            <span className="ml-auto">
              <SelettoreColonneLotti tipoCanale={chiaveColonne} colonne={colonne} />
            </span>
          </div>
        </div>

        {spiegaVista[filtro] && <p className="border-t px-4 py-2 text-sm text-muted-foreground">{spiegaVista[filtro]}</p>}

        {scelti.length > 0 && (
          <BarraSelezione n={scelti.length} nonVisibili={scelti.length - mostrate.filter((r) => selezionati.has(r.skuId)).length} totale={mostrate.length} onDeseleziona={() => setSelezionati(new Set())} className="rounded-none border-y">
            <AssegnaTagSelezione
              tag={tagDisponibili}
              skuIds={scelti.map((x) => x.skuId)}
              onEsito={(e) => setEsito({ ok: e.ok, testo: e.testo })}
            />
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => esegui(() => ripristinaCellePortaleAction(scelti.map((x) => x.skuId), canaleId), () => setSelezionati(new Set()))}
            >
              Ripristina valori automatici
            </Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => esegui(() => sospendiAction(scelti.map((x) => x.skuId), canaleId), () => setSelezionati(new Set()))}>
              Sospendi (pezzi a 0)
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => esegui(() => ritiraDaPortaliAction(scelti.map((x) => x.skuId), [canaleId], true), () => setSelezionati(new Set()))}
            >
              Escludi da questo portale
            </Button>
          </BarraSelezione>
        )}

        {filtrate.length > mostrate.length && (
          <div className="flex items-center gap-3 border-t px-4 py-2 text-xs text-muted-foreground">
            <span>Mostro {mostrate.length} di {filtrate.length}.</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => setMostraTutte(true)}>Mostra tutti</Button>
          </div>
        )}

        <div className="hidden items-center gap-3 border-t bg-muted/40 px-4 py-2 text-[11px] uppercase tracking-wide text-muted-foreground md:grid" style={{ gridTemplateColumns: griglia }}>
          <Checkbox
            checked={tutti ? true : scelti.length > 0 ? "indeterminate" : false}
            onCheckedChange={(v) => selezionaTutti(v === true)}
            aria-label="Seleziona tutti quelli mostrati"
          />
          <TitoloColonnaOrdinabile etichetta="Sku" attiva={ordinamento?.chiave === "skuCode"} direzione={ordinamento?.dir ?? "asc"} onClick={() => ordinaPer("skuCode")} />
          <TitoloColonnaOrdinabile etichetta="Opera" attiva={ordinamento?.chiave === "opera"} direzione={ordinamento?.dir ?? "asc"} onClick={() => ordinaPer("opera")} />
          {vede("pezzi") && <span>Pezzi ora → dopo</span>}
          {vede("prezzo") && <TitoloColonnaOrdinabile etichetta="Prezzo" allineaDestra attiva={ordinamento?.chiave === "prezzo"} direzione={ordinamento?.dir ?? "asc"} onClick={() => ordinaPer("prezzo")} />}
          {vede("condizione") && <span>Condizione</span>}
          {vede("descrizione") && <span>Descrizione</span>}
          <TitoloColonnaOrdinabile etichetta="Stato" attiva={ordinamento?.chiave === "stato"} direzione={ordinamento?.dir ?? "asc"} onClick={() => ordinaPer("stato")} />
        </div>

        {mostrate.length === 0 ? (
          <p className="border-t px-4 py-4 text-sm text-muted-foreground">
            {righe.length === 0 ? `Su ${nomePortale} non c'è ancora niente. Quando ci sono sku disponibili compaiono qui come "Nuovo".` : "Nessuno sku con questi filtri."}
          </p>
        ) : (
          <ul>
            {mostrate.map((r) => {
              const cambiato = prezziDiversi(r.prezzoOnline, r.prezzoOggi);
              const link = r.idPortale ? linkAnnunci[r.idPortale] : undefined;
              const collegato = eSubito && r.inVetrina && !!r.idPortale;
              const etichettaStato = manca(r) ?? (daVerificare(r) ? "Da collegare" : r.stato === "esaurito" || r.stato === "archiviare" ? "Da togliere" : r.stato === "nuovo" && nomePortale === "Shopify" && r.idPortale ? "Da riattivare" : r.stato === "nuovo" ? "Da pubblicare" : r.stato === "modificato" ? r.motivi.map((m) => ETICHETTA_MOTIVO_MODIFICA[m]).join(", ") : r.esauritoOnline ? "Esaurito (online)" : ETICHETTA_STATO[r.stato]);
              return (
                <li key={r.skuId} style={{ gridTemplateColumns: griglia }} className={`grid items-center gap-3 border-t px-4 py-2 text-sm ${SFONDO[r.stato]}`}>
                  <span onClickCapture={segnalaShift}>
                    <Checkbox checked={selezionati.has(r.skuId)} onCheckedChange={(v) => gestisciSeleziona(r.skuId, v === true)} aria-label={`Seleziona ${r.skuCode}`} />
                  </span>
                  <span className="font-mono text-xs"><SkuAnteprima skuId={r.skuId}>{r.skuCode}</SkuAnteprima></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {r.artista} — {r.opera}
                    </span>
                    {collegato && (
                      <span className="flex flex-wrap gap-x-2 whitespace-nowrap text-xs">
                        {link && (
                          <button type="button" className="underline underline-offset-4" onClick={() => apriLink(link)}>
                            Vedi
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={pending}
                          className="text-destructive underline underline-offset-4"
                          onClick={() => {
                            if (daScollegare !== r.skuId) return setDaScollegare(r.skuId);
                            setDaScollegare(null);
                            esegui(() => scollegaSkuAction(canaleId, r.skuId));
                          }}
                        >
                          {daScollegare === r.skuId ? "Confermi?" : "Scollega"}
                        </button>
                      </span>
                    )}
                  </span>
                  {vede("pezzi") && (
                  <span className="flex items-center gap-1 text-xs">
                    <span className="text-muted-foreground">{r.inVetrina ? r.pezziOra : "—"}</span>
                    <span className="text-muted-foreground">→</span>
                    {r.stato === "archiviare" ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <span className="w-12">
                        <CellTesto
                          valore={r.pezziOverride === null ? null : String(r.pezziOverride)}
                          placeholder={String(r.pezziDopo)}
                          numerico
                          onSalva={(v) => salvaCella(r.skuId, "quantita", v.trim() === "" ? null : v)}
                        />
                      </span>
                    )}
                  </span>
                  )}
                  {vede("prezzo") && (
                  <span className="text-right text-xs">
                    {cambiato ? (
                      <>
                        <span className="text-muted-foreground line-through">{euro(r.prezzoOnline)}</span> {euro(r.prezzoOggi)}
                      </>
                    ) : r.mancaPrezzo ? (
                      <span className="text-destructive">manca prezzo</span>
                    ) : (
                      euro(r.prezzoOggi)
                    )}
                  </span>
                  )}
                  {vede("condizione") && (
                  <span className="text-xs">
                    <CellTesto
                      valore={r.condizioneOverride}
                      placeholder="Buone (come da foto)"
                      onSalva={(v) => salvaCella(r.skuId, "condizione", v.trim() === "" ? null : v)}
                    />
                  </span>
                  )}
                  {vede("descrizione") && (
                  <span>
                    <CellaDescrizione r={r} salva={(v) => salvaCella(r.skuId, "descrizione", v)} />
                  </span>
                  )}
                  <span>
                    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] ${CHIP[r.stato]}`}>{etichettaStato}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {eSubito && (
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t bg-background px-4 py-3">
            <span className="text-sm text-muted-foreground">
              {scelti.length === 0 ? "Nessun annuncio selezionato" : `${scelti.length} ${pl(scelti.length, "selezionato", "selezionati")}${nelPacchetto.length > 0 ? ` · ${descriviLavoro(lavoro)}` : ""}`}
            </span>
            <span className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={pending || nFatti === 0}
                onClick={() => esegui(() => segnaFattoAction(canaleId, scelti.filter((x) => !daVerificare(x)).map((x) => x.skuId)), () => setSelezionati(new Set()))}
              >
                L&apos;ho già fatto a mano
              </Button>
              <Button type="button" disabled={pending || nelPacchetto.length === 0} onClick={generaPacchettoSubito}>
                {pending
                  ? "Preparo…"
                  : nelPacchetto.length === 0
                    ? "Prepara il file per Claude"
                    : `Prepara ${lavoro.togli === nelPacchetto.length || lavoro.modifica === nelPacchetto.length || lavoro.pubblica === nelPacchetto.length ? descriviLavoro(lavoro) : `${nelPacchetto.length} operazioni`}`}
              </Button>
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
