"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FiltroTag } from "@/components/tag/filtro-tag";
import { BarraFiltri, CampoFiltro, type ChipFiltro } from "@/components/filtri/barra-filtri";
import { AssegnaTagSelezione } from "@/components/tag/assegna-tag-dialog";
import type { TagBreve } from "@/db/tag-queries";
import { leggiTagParam, scriviTagParam } from "@/lib/tag-filtro";
import { TableEmpty } from "@/components/ui/table-empty";
import { Columns3, ArrowUp, ArrowDown, ArrowUpDown, TriangleAlert, RotateCcw, ChevronUp, ChevronDown } from "lucide-react";
import type { RigaMagazzino, ColonnaOrdinabile } from "@/db/queries";
import { aggiungiLottiABatch } from "@/app/pubblicazione/actions";
import { applicaOrdine, spostaColonna, useOrdineColonne } from "@/lib/ordine-colonne";
import { useSelezioneMultipla } from "@/lib/selezione-multipla";
import { pl } from "@/lib/plurale";

const CONDIZIONI = ["A", "A-", "B+", "B", "B-", "C"];

// Modulo dedicato per il picker lotti di Pubblicazione - NON e' VistaMagazzino
// riusata (vedi decisione 2026-09-23 sera: quel componente e' troppo
// accoppiato a editing inline/bulk-edit/undo, qui serve sola lettura +
// selezione multipla). Stessi PATTERN pero': filtri in useState + router.push
// con URLSearchParams (mai form nativo GET con Radix <Select>, vedi
// fix_filtri_lista_magazzino_2026_09_23 - il bug WKWebView e' reale anche
// qui), colonne visibili in localStorage via useSyncExternalStore, intestazioni
// ordinabili a tre stati (asc -> desc -> azzerato). Chiave localStorage
// distinta dal Magazzino: e' una preferenza di visualizzazione diversa,
// stesso utente ma contesto diverso.
const CHIAVE_COLONNE = "posterclub.pubblicazione.selettoreLotti.colonneVisibili.v1";

type ColonnaId =
  | "artista"
  | "opera"
  | "misura"
  | "supporto"
  | "anno"
  | "tipo"
  | "condizione"
  | "proprieta"
  | "numeroFoto"
  | "valoreCarico"
  | "prezzoEbay"
  | "prezzoCatawiki"
  | "riservaCatawiki"
  | "prezzoBidspirit"
  | "riservaBidspirit"
  | "tag"
  | "note";

type DefinizioneColonna = {
  id: ColonnaId;
  etichetta: string;
  defaultVisibile: boolean;
  allineaDestra?: boolean;
  chiaveOrdinamento: ColonnaOrdinabile;
  render: (r: RigaMagazzino) => React.ReactNode;
};

function formatEuro(v: string | null) {
  return v ? `€ ${v}` : "—";
}
function condizioneVariant(c: string) {
  if (c === "A" || c === "A-") return "success" as const;
  if (c === "B+" || c === "B") return "secondary" as const;
  return "warning" as const;
}

// Colonne opzionali del picker. Disponibile/impegnato NON sono qui dentro:
// sono sempre mostrate, fisse, perche' sono il motivo stesso per cui questo
// modulo esiste (segnalazione impegnato, mai un filtro opzionale - vedi
// avviso_gia_pubblicato_non_blocco confermato in sessione precedente).
const COLONNE: DefinizioneColonna[] = [
  { id: "artista", etichetta: "Artista", defaultVisibile: true, chiaveOrdinamento: "artista", render: (r) => r.artista },
  { id: "opera", etichetta: "Opera", defaultVisibile: true, chiaveOrdinamento: "opera", render: (r) => r.opera },
  {
    id: "misura", etichetta: "Misura", defaultVisibile: true, chiaveOrdinamento: "larghezza",
    render: (r) => (r.larghezza || r.altezza ? `${r.larghezza ?? "?"} × ${r.altezza ?? "?"} cm` : "—"),
  },
  { id: "supporto", etichetta: "Supporto", defaultVisibile: true, chiaveOrdinamento: "supporto", render: (r) => r.supporto || "—" },
  { id: "anno", etichetta: "Anno / epoca", defaultVisibile: true, chiaveOrdinamento: "anno", render: (r) => r.anno || "—" },
  { id: "tipo", etichetta: "Tipo", defaultVisibile: true, chiaveOrdinamento: "tipo", render: (r) => r.tipo },
  {
    id: "condizione", etichetta: "Condizione", defaultVisibile: true, chiaveOrdinamento: "condizione",
    render: (r) => <Badge variant={condizioneVariant(r.condizione)}>{r.condizione}</Badge>,
  },
  { id: "proprieta", etichetta: "Proprietario", defaultVisibile: false, chiaveOrdinamento: "proprieta", render: (r) => r.proprieta || "—" },
  { id: "numeroFoto", etichetta: "N. foto", defaultVisibile: true, allineaDestra: true, chiaveOrdinamento: "numeroFoto", render: (r) => r.numeroFoto },
  { id: "valoreCarico", etichetta: "Valore di carico", defaultVisibile: false, allineaDestra: true, chiaveOrdinamento: "valoreCarico", render: (r) => formatEuro(r.valoreCarico) },
  { id: "prezzoEbay", etichetta: "Prezzo eBay", defaultVisibile: true, allineaDestra: true, chiaveOrdinamento: "prezzoEbay", render: (r) => formatEuro(r.prezzoEbay) },
  { id: "prezzoCatawiki", etichetta: "Prezzo Catawiki", defaultVisibile: true, allineaDestra: true, chiaveOrdinamento: "prezzoCatawiki", render: (r) => formatEuro(r.prezzoCatawiki) },
  { id: "riservaCatawiki", etichetta: "Riserva Catawiki", defaultVisibile: true, allineaDestra: true, chiaveOrdinamento: "riservaCatawiki", render: (r) => formatEuro(r.riservaCatawiki) },
  { id: "prezzoBidspirit", etichetta: "Prezzo Bidspirit", defaultVisibile: false, allineaDestra: true, chiaveOrdinamento: "prezzoBidspirit", render: (r) => formatEuro(r.prezzoBidspirit) },
  { id: "riservaBidspirit", etichetta: "Riserva Bidspirit", defaultVisibile: false, allineaDestra: true, chiaveOrdinamento: "riservaBidspirit", render: (r) => formatEuro(r.riservaBidspirit) },
  { id: "tag", etichetta: "Tag", defaultVisibile: true, chiaveOrdinamento: "tag", render: (r) => r.tag || "—" },
  { id: "note", etichetta: "Note", defaultVisibile: false, chiaveOrdinamento: "note", render: (r) => r.note || "—" },
];

function colonneDiDefault(): Record<ColonnaId, boolean> {
  return Object.fromEntries(COLONNE.map((c) => [c.id, c.defaultVisibile])) as Record<ColonnaId, boolean>;
}
// Stesso motivo di COLONNE_DI_DEFAULT in vista-magazzino.tsx: riferimento
// stabile fra render, richiesto da useSyncExternalStore (getServerSnapshot).
const COLONNE_DI_DEFAULT = colonneDiDefault();

let colonneCache: Record<ColonnaId, boolean> | null = null;
const colonneListeners = new Set<() => void>();

function leggiColonneSalvate(): Record<ColonnaId, boolean> {
  if (colonneCache) return colonneCache;
  if (typeof window === "undefined") return COLONNE_DI_DEFAULT;
  try {
    const salvate = window.localStorage.getItem(CHIAVE_COLONNE);
    colonneCache = salvate
      ? { ...COLONNE_DI_DEFAULT, ...(JSON.parse(salvate) as Partial<Record<ColonnaId, boolean>>) }
      : COLONNE_DI_DEFAULT;
  } catch {
    colonneCache = COLONNE_DI_DEFAULT;
  }
  return colonneCache;
}
function scriviColonneSalvate(next: Record<ColonnaId, boolean>) {
  colonneCache = next;
  try {
    window.localStorage.setItem(CHIAVE_COLONNE, JSON.stringify(next));
  } catch {
    // preferenza non salvata (es. storage pieno/bloccato) - non blocca l'uso
  }
  colonneListeners.forEach((l) => l());
}
function sottoscriviColonne(listener: () => void) {
  colonneListeners.add(listener);
  return () => colonneListeners.delete(listener);
}

// Colonna "Disponibile": si accende e si spegne dal menu Colonne (di default accesa). Vale solo per la
// tabella a schermo: non finisce mai nei PDF ne' nei CSV.
const CHIAVE_DISPONIBILE = "posterclub.pubblicazione.selettoreLotti.mostraDisponibile.v1";
let disponibileCache: boolean | null = null;
const disponibileListeners = new Set<() => void>();
function leggiMostraDisponibile(): boolean {
  if (disponibileCache !== null) return disponibileCache;
  if (typeof window === "undefined") return true;
  try {
    disponibileCache = window.localStorage.getItem(CHIAVE_DISPONIBILE) !== "no";
  } catch {
    disponibileCache = true;
  }
  return disponibileCache;
}
function scriviMostraDisponibile(v: boolean) {
  disponibileCache = v;
  try {
    window.localStorage.setItem(CHIAVE_DISPONIBILE, v ? "si" : "no");
  } catch {
    // preferenza non salvata - non blocca l'uso
  }
  disponibileListeners.forEach((l) => l());
}
function sottoscriviMostraDisponibile(listener: () => void) {
  disponibileListeners.add(listener);
  return () => disponibileListeners.delete(listener);
}

function IntestazioneOrdinabile({
  etichetta,
  chiave,
  attiva,
  direzione,
  allineaDestra,
  onOrdina,
}: {
  etichetta: string;
  chiave: ColonnaOrdinabile;
  attiva: boolean;
  direzione: "asc" | "desc";
  allineaDestra?: boolean;
  onOrdina: (chiave: ColonnaOrdinabile) => void;
}) {
  // Il riordino colonne NON passa piu' da qui (drag HTML5 rimosso il
  // 2026-11-25: in WKWebView/Tauri su Mac il drag di un elemento generico
  // viene intercettato dal sistema come "trascina fuori dalla pagina come
  // immagine", non come riordino interno - limite nativo, non risolvibile
  // via CSS. Il riordino si fa ora dal menu "Colonne" con le frecce su/giu',
  // vedi spostaIntestazione piu' sopra).
  const Icona = attiva ? (direzione === "desc" ? ArrowDown : ArrowUp) : ArrowUpDown;
  return (
    <TableHead className={allineaDestra ? "text-right" : ""}>
      <span
        role="button"
        tabIndex={0}
        onClick={() => onOrdina(chiave)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOrdina(chiave); } }}
        className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap hover:text-foreground ${attiva ? "font-medium text-foreground" : "text-muted-foreground"}`}
      >
        {etichetta}
        <Icona className={`size-3.5 ${attiva ? "" : "opacity-40"}`} />
      </span>
    </TableHead>
  );
}

// Coppia min/max riusabile per i filtri di profondita' (2026-09-29) - 4
// istanze identiche sotto (prezzo eBay, prezzo Catawiki, riserva Catawiki,
// quantita' disponibile), estratte qui per non ripetere 4 volte lo stesso
// JSX. Stringhe libere (non controllate oltre type="number" nativo): "" =
// nessun limite, min e max sono indipendenti fra loro.
function FiltroRange({
  etichetta,
  min,
  max,
  onMinChange,
  onMaxChange,
}: {
  etichetta: string;
  min: string;
  max: string;
  onMinChange: (v: string) => void;
  onMaxChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs text-muted-foreground">{etichetta}</label>
      <div className="flex items-center gap-1">
        <Input type="number" step="0.01" min="0" value={min} onChange={(e) => onMinChange(e.target.value)} placeholder="Min" className="h-8 w-20" />
        <span className="text-muted-foreground">–</span>
        <Input type="number" step="0.01" min="0" value={max} onChange={(e) => onMaxChange(e.target.value)} placeholder="Max" className="h-8 w-20" />
      </div>
    </div>
  );
}

export type FiltriPickerIniziali = {
  q: string;
  tipo: string;
  condizione: string;
  proprieta: string;
  confoto: string;
  // Filtri di profondita' min/max (2026-09-29, richiesta esplicita cliente
  // dopo il test batch #58: "i valori di prezzo, riserva, disponibilita'/
  // quantita' mi servono filtrabili piu' profondamente"). Stringhe (non
  // number) come tutti gli altri campi filtro di questo modulo - "" =
  // nessun limite impostato, non "0". Convertiti in numero solo al momento
  // di costruire l'URLSearchParams in applicaFiltri sotto.
  prezzoEbayMin: string;
  prezzoEbayMax: string;
  prezzoCatawikiMin: string;
  prezzoCatawikiMax: string;
  riservaCatawikiMin: string;
  riservaCatawikiMax: string;
  quantitaMin: string;
  quantitaMax: string;
  // Tag scelti come filtro: id separati da virgola ("" = nessuno).
  tag: string;
  // Filtri "non ha" (escludono solo chi ha quel tag / proprietario / deposito) e deposito.
  notag: string;
  noproprieta: string;
  deposito: string;
  nodeposito: string;
  // "Gia' in un batch di questo portale": tutti / si / no.
  inbatch: string;
};

export function SelettoreLottiBatch({
  righe,
  tagDisponibili,
  tipi,
  proprietari,
  ubicazioni,
  batchId,
  canaleId,
  basePath,
  filtriIniziali,
  ordinaAttuale,
  direzioneAttuale,
}: {
  righe: RigaMagazzino[];
  tagDisponibili: TagBreve[];
  tipi: { id: number; nome: string }[];
  proprietari: { id: number; nome: string }[];
  ubicazioni: { id: number; nome: string }[];
  batchId: number;
  canaleId: number;
  // Percorso base della pagina batch corrente (es. /pubblicazione/3/12) - i
  // filtri di questo picker vivono nella stessa URL del batch, non in una
  // route separata.
  basePath: string;
  filtriIniziali: FiltriPickerIniziali;
  filtriAttivi: boolean;
  ordinaAttuale?: ColonnaOrdinabile;
  direzioneAttuale: "asc" | "desc";
}) {
  const router = useRouter();
  const [filtri, setFiltri] = useState(filtriIniziali);
  const [infoTag, setInfoTag] = useState<string | null>(null);
  const ordinamentoCorrente: ColonnaOrdinabile = ordinaAttuale ?? "skuCode";
  const colonne = useSyncExternalStore(sottoscriviColonne, leggiColonneSalvate, () => COLONNE_DI_DEFAULT);
  // Selezione multipla stile file-manager (shift+click estende a un
  // intervallo) - 2026-09-25, punto 3 del backlog UX FINALIZZATO, vedi
  // src/lib/selezione-multipla.ts.
  const { selezionati, gestisciSeleziona, segnalaShift, selezionaTutti } = useSelezioneMultipla<number>(
    righe.map((r) => r.id)
  );
  const mostraDisponibile = useSyncExternalStore(sottoscriviMostraDisponibile, leggiMostraDisponibile, () => true);
  const colonneScelte = useMemo(() => COLONNE.filter((c) => colonne[c.id]), [colonne]);
  // Ordine scelto trascinando le intestazioni (solo queste: Sku, Disponibile e Impegnato restano fermi).
  const [ordineSalvato, impostaOrdine] = useOrdineColonne("posterclub.pubblicazione.selettoreLotti.ordineColonne.v1");
  const colonneVisibili = useMemo(() => applicaOrdine(colonneScelte, ordineSalvato, (c) => c.id), [colonneScelte, ordineSalvato]);
  function spostaIntestazione(da: string, a: string) {
    impostaOrdine(spostaColonna(colonneVisibili.map((c) => c.id), ordineSalvato, da, a));
  }

  function impostaColonna(id: ColonnaId, visibile: boolean) {
    scriviColonneSalvate({ ...colonne, [id]: visibile });
  }

  // "Ripristina colonne predefinite" (2026-09-25, stessa richiesta e stesso
  // meccanismo del Magazzino - vedi vista-magazzino.tsx). Chiave localStorage
  // distinta da quella del Magazzino MA condivisa fra TUTTI i picker di
  // Pubblicazione, qualsiasi canale (per design, vedi commento su
  // CHIAVE_COLONNE sopra) - il ripristino qui riporta al default anche i
  // picker degli altri canali, non solo quello aperto in questo momento.
  function ripristinaColonne() {
    scriviColonneSalvate(COLONNE_DI_DEFAULT);
    scriviMostraDisponibile(true);
    impostaOrdine([]);
  }

  // Testo e numeri si applicano da soli dopo una breve pausa di scrittura (o
  // subito con Invio); i menu si applicano al clic.
  const chiaveTestoDi = (f: typeof filtri) =>
    [f.q, f.prezzoEbayMin, f.prezzoEbayMax, f.prezzoCatawikiMin, f.prezzoCatawikiMax, f.riservaCatawikiMin, f.riservaCatawikiMax, f.quantitaMin, f.quantitaMax].join("|");
  const testoApplicato = useRef(chiaveTestoDi(filtriIniziali));
  const chiaveTesto = chiaveTestoDi(filtri);
  useEffect(() => {
    if (chiaveTesto === testoApplicato.current) return;
    const t = setTimeout(() => applicaFiltri(filtri), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chiaveTesto]);

  function cambia(patch: Partial<typeof filtri>) {
    const nuovi = { ...filtri, ...patch };
    setFiltri(nuovi);
    applicaFiltri(nuovi);
  }

  function applicaFiltri(
    f: typeof filtri,
    ordinaOverride?: ColonnaOrdinabile,
    direzioneOverride?: "asc" | "desc",
    azzeraOrdinamento?: boolean
  ) {
    testoApplicato.current = chiaveTestoDi(f);
    const params = new URLSearchParams();
    if (f.q) params.set("q", f.q);
    if (f.tipo !== "tutti") params.set("tipo", f.tipo);
    if (f.condizione !== "tutti") params.set("condizione", f.condizione);
    if (f.proprieta !== "tutti") params.set("proprieta", f.proprieta);
    if (f.confoto === "si") params.set("confoto", "si");
    if (f.prezzoEbayMin) params.set("prezzoEbayMin", f.prezzoEbayMin);
    if (f.prezzoEbayMax) params.set("prezzoEbayMax", f.prezzoEbayMax);
    if (f.prezzoCatawikiMin) params.set("prezzoCatawikiMin", f.prezzoCatawikiMin);
    if (f.prezzoCatawikiMax) params.set("prezzoCatawikiMax", f.prezzoCatawikiMax);
    if (f.riservaCatawikiMin) params.set("riservaCatawikiMin", f.riservaCatawikiMin);
    if (f.riservaCatawikiMax) params.set("riservaCatawikiMax", f.riservaCatawikiMax);
    if (f.quantitaMin) params.set("quantitaMin", f.quantitaMin);
    if (f.quantitaMax) params.set("quantitaMax", f.quantitaMax);
    if (f.tag) params.set("tag", f.tag);
    if (f.notag) params.set("notag", f.notag);
    if (f.noproprieta !== "tutti") params.set("noproprieta", f.noproprieta);
    if (f.deposito !== "tutti") params.set("deposito", f.deposito);
    if (f.nodeposito !== "tutti") params.set("nodeposito", f.nodeposito);
    if (f.inbatch !== "tutti") params.set("inbatch", f.inbatch);
    if (!azzeraOrdinamento) {
      const ordinaFinale = ordinaOverride ?? ordinaAttuale;
      const direzioneFinale = ordinaOverride ? (direzioneOverride ?? "asc") : direzioneAttuale;
      if (ordinaFinale) params.set("ordina", ordinaFinale);
      if (ordinaFinale && direzioneFinale === "desc") params.set("direzione", "desc");
    }
    const qs = params.toString();
    // scroll: false (2026-09-23 sera, feedback utente dopo test installazione
    // reale: "clicco ordina/azzera filtri e la finestra scrolla verso
    // l'alto"): router.push di Next.js riporta la pagina in cima ad ogni
    // navigazione per default, comodo per un cambio pagina vero, fastidioso
    // qui dove filtro/ordino la STESSA lista restando sul posto - lo stesso
    // identico pattern (router.push senza scroll:false) e' presente anche in
    // src/components/magazzino/vista-magazzino.tsx, non toccato qui - stesso
    // fix applicabile li' se richiesto separatamente.
    router.push(qs ? `${basePath}?${qs}` : basePath, { scroll: false });
  }

  function azzeraFiltri() {
    const vuoti: typeof filtri = {
      q: "", tipo: "tutti", condizione: "tutti", proprieta: "tutti", confoto: "no",
      prezzoEbayMin: "", prezzoEbayMax: "", prezzoCatawikiMin: "", prezzoCatawikiMax: "",
      riservaCatawikiMin: "", riservaCatawikiMax: "", quantitaMin: "", quantitaMax: "", tag: "",
      notag: "", noproprieta: "tutti", deposito: "tutti", nodeposito: "tutti", inbatch: "tutti",
    };
    setFiltri(vuoti);
    applicaFiltri(vuoti);
  }

  function gestisciOrdinamento(chiave: ColonnaOrdinabile) {
    const attiva = ordinamentoCorrente === chiave;
    const ordinamentoEsplicito = ordinaAttuale === chiave;
    if (attiva && ordinamentoEsplicito && direzioneAttuale === "desc") {
      applicaFiltri(filtri, undefined, undefined, true);
      return;
    }
    const prossimaDirezione: "asc" | "desc" = attiva && direzioneAttuale === "asc" ? "desc" : "asc";
    applicaFiltri(filtri, chiave, prossimaDirezione);
  }

  const tuttiSelezionati = righe.length > 0 && righe.every((r) => selezionati.has(r.id));
  const alcuniSelezionati = !tuttiSelezionati && righe.some((r) => selezionati.has(r.id));

  const nomeDi = (elenco: { id: number; nome: string }[], id: string) => elenco.find((x) => String(x.id) === id)?.nome ?? id;
  const chips: ChipFiltro[] = [];
  if (filtri.tipo !== "tutti") chips.push({ id: "tipo", etichetta: "Tipo", valore: nomeDi(tipi, filtri.tipo), rimuovi: () => cambia({ tipo: "tutti" }) });
  if (filtri.condizione !== "tutti") chips.push({ id: "condizione", etichetta: "Condizione", valore: filtri.condizione, rimuovi: () => cambia({ condizione: "tutti" }) });
  if (filtri.proprieta !== "tutti") chips.push({ id: "proprieta", etichetta: "Proprietario", valore: nomeDi(proprietari, filtri.proprieta), rimuovi: () => cambia({ proprieta: "tutti" }) });
  if (filtri.confoto === "si") chips.push({ id: "confoto", etichetta: "Foto", valore: "Solo con foto salvate", rimuovi: () => cambia({ confoto: "no" }) });
  for (const t of tagDisponibili.filter((x) => leggiTagParam(filtri.tag).includes(x.id))) {
    chips.push({ id: `tag-${t.id}`, etichetta: "Tag", valore: t.nome, rimuovi: () => cambia({ tag: scriviTagParam(leggiTagParam(filtri.tag).filter((x) => x !== t.id)) }) });
  }
  for (const t of tagDisponibili.filter((x) => leggiTagParam(filtri.notag).includes(x.id))) {
    chips.push({ id: `notag-${t.id}`, etichetta: "Non ha il tag", valore: t.nome, rimuovi: () => cambia({ notag: scriviTagParam(leggiTagParam(filtri.notag).filter((x) => x !== t.id)) }) });
  }
  if (filtri.noproprieta !== "tutti") chips.push({ id: "noproprieta", etichetta: "Non del proprietario", valore: nomeDi(proprietari, filtri.noproprieta), rimuovi: () => cambia({ noproprieta: "tutti" }) });
  if (filtri.deposito !== "tutti") chips.push({ id: "deposito", etichetta: "Deposito", valore: nomeDi(ubicazioni, filtri.deposito), rimuovi: () => cambia({ deposito: "tutti" }) });
  if (filtri.nodeposito !== "tutti") chips.push({ id: "nodeposito", etichetta: "Non nel deposito", valore: nomeDi(ubicazioni, filtri.nodeposito), rimuovi: () => cambia({ nodeposito: "tutti" }) });
  if (filtri.inbatch !== "tutti") chips.push({ id: "inbatch", etichetta: "Già in un batch", valore: filtri.inbatch === "si" ? "Sì" : "No", rimuovi: () => cambia({ inbatch: "tutti" }) });
  const range = (id: string, etichetta: string, a: "prezzoEbayMin" | "prezzoCatawikiMin" | "riservaCatawikiMin" | "quantitaMin", b: "prezzoEbayMax" | "prezzoCatawikiMax" | "riservaCatawikiMax" | "quantitaMax") => {
    if (filtri[a] || filtri[b]) chips.push({ id, etichetta, valore: `${filtri[a] || "…"} – ${filtri[b] || "…"}`, rimuovi: () => cambia({ [a]: "", [b]: "" }) });
  };
  range("prezzoEbay", "Prezzo eBay", "prezzoEbayMin", "prezzoEbayMax");
  range("prezzoCatawiki", "Prezzo Catawiki", "prezzoCatawikiMin", "prezzoCatawikiMax");
  range("riservaCatawiki", "Riserva Catawiki", "riservaCatawikiMin", "riservaCatawikiMax");
  range("quantita", "Quantità", "quantitaMin", "quantitaMax");

  return (
    <div className="flex flex-col gap-4">
      <BarraFiltri
        className=""
        ricerca={filtri.q}
        onRicerca={(v) => setFiltri((f) => ({ ...f, q: v }))}
        onInvio={() => applicaFiltri(filtri)}
        segnaposto="Cerca artista, opera, sku o tag..."
        chips={chips}
        onAzzera={azzeraFiltri}
        strumenti={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" title="Scegli quali colonne vedere nella tabella">
                  <Columns3 /> Colonne
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-96 overflow-y-auto">
                <DropdownMenuLabel>Colonne visibili</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {COLONNE.map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.id}
                    checked={colonne[c.id]}
                    onCheckedChange={(v) => impostaColonna(c.id, v === true)}
                    onSelect={(e) => e.preventDefault()}
                  >
                    {c.etichetta}
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuCheckboxItem
                  checked={mostraDisponibile}
                  onCheckedChange={(v) => scriviMostraDisponibile(v === true)}
                  onSelect={(e) => e.preventDefault()}
                >
                  Disponibile
                </DropdownMenuCheckboxItem>
                {colonneVisibili.length > 1 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Ordine colonne</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {colonneVisibili.map((c, i) => (
                      <div key={c.id} className="flex items-center justify-between gap-2 py-1 pl-2 pr-1 text-sm">
                        <span className="truncate">{c.etichetta}</span>
                        <div className="flex shrink-0 gap-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-6"
                            disabled={i === 0}
                            title="Sposta su"
                            onClick={() => spostaIntestazione(c.id, colonneVisibili[i - 1].id)}
                          >
                            <ChevronUp className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-6"
                            disabled={i === colonneVisibili.length - 1}
                            title="Sposta giù"
                            onClick={() => spostaIntestazione(c.id, colonneVisibili[i + 1].id)}
                          >
                            <ChevronDown className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={(e) => { e.preventDefault(); ripristinaColonne(); }}>
                  <RotateCcw /> Ripristina colonne predefinite
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      >
        <CampoFiltro etichetta="Tag">
          <FiltroTag tag={tagDisponibili} valore={leggiTagParam(filtri.tag)} onChange={(ids) => cambia({ tag: scriviTagParam(ids) })} />
        </CampoFiltro>
        <CampoFiltro etichetta="Non ha il tag">
          <FiltroTag tag={tagDisponibili} valore={leggiTagParam(filtri.notag)} onChange={(ids) => cambia({ notag: scriviTagParam(ids) })} />
        </CampoFiltro>
        <CampoFiltro etichetta="Già in un batch di questo portale">
          <Select value={filtri.inbatch} onValueChange={(v) => cambia({ inbatch: v })}>
            <SelectTrigger aria-label="Già in un batch"><SelectValue placeholder="Tutti" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">Tutti</SelectItem>
              <SelectItem value="si">Sì</SelectItem>
              <SelectItem value="no">No</SelectItem>
            </SelectContent>
          </Select>
        </CampoFiltro>
        <CampoFiltro etichetta="Tipo">
          <Select value={filtri.tipo} onValueChange={(v) => cambia({ tipo: v })}>
            <SelectTrigger aria-label="Tipo"><SelectValue placeholder="Tutti" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">Tutti</SelectItem>
              {tipi.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </CampoFiltro>
        <CampoFiltro etichetta="Condizione">
          <Select value={filtri.condizione} onValueChange={(v) => cambia({ condizione: v })}>
            <SelectTrigger aria-label="Condizione"><SelectValue placeholder="Tutte" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">Tutte</SelectItem>
              {CONDIZIONI.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </CampoFiltro>
        <CampoFiltro etichetta="Proprietario">
          <Select value={filtri.proprieta} onValueChange={(v) => cambia({ proprieta: v })}>
            <SelectTrigger aria-label="Proprietario"><SelectValue placeholder="Tutti" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">Tutti</SelectItem>
              {proprietari.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </CampoFiltro>
        <CampoFiltro etichetta="Non del proprietario">
          <Select value={filtri.noproprieta} onValueChange={(v) => cambia({ noproprieta: v })}>
            <SelectTrigger aria-label="Non del proprietario"><SelectValue placeholder="Nessuno" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">Nessuno</SelectItem>
              {proprietari.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </CampoFiltro>
        <CampoFiltro etichetta="Deposito">
          <Select value={filtri.deposito} onValueChange={(v) => cambia({ deposito: v })}>
            <SelectTrigger aria-label="Deposito"><SelectValue placeholder="Tutti" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">Tutti</SelectItem>
              {ubicazioni.map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </CampoFiltro>
        <CampoFiltro etichetta="Non nel deposito">
          <Select value={filtri.nodeposito} onValueChange={(v) => cambia({ nodeposito: v })}>
            <SelectTrigger aria-label="Non nel deposito"><SelectValue placeholder="Nessuno" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">Nessuno</SelectItem>
              {ubicazioni.map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </CampoFiltro>
        <CampoFiltro etichetta="Foto">
          <Select value={filtri.confoto} onValueChange={(v) => cambia({ confoto: v })}>
            <SelectTrigger aria-label="Foto"><SelectValue placeholder="Tutti" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="no">Tutti</SelectItem>
              <SelectItem value="si">Solo con foto salvate</SelectItem>
            </SelectContent>
          </Select>
        </CampoFiltro>
        <FiltroRange
          etichetta="Prezzo eBay (€)"
          min={filtri.prezzoEbayMin}
          max={filtri.prezzoEbayMax}
          onMinChange={(v) => setFiltri((f) => ({ ...f, prezzoEbayMin: v }))}
          onMaxChange={(v) => setFiltri((f) => ({ ...f, prezzoEbayMax: v }))}
        />
        <FiltroRange
          etichetta="Prezzo Catawiki (€)"
          min={filtri.prezzoCatawikiMin}
          max={filtri.prezzoCatawikiMax}
          onMinChange={(v) => setFiltri((f) => ({ ...f, prezzoCatawikiMin: v }))}
          onMaxChange={(v) => setFiltri((f) => ({ ...f, prezzoCatawikiMax: v }))}
        />
        <FiltroRange
          etichetta="Riserva Catawiki (€)"
          min={filtri.riservaCatawikiMin}
          max={filtri.riservaCatawikiMax}
          onMinChange={(v) => setFiltri((f) => ({ ...f, riservaCatawikiMin: v }))}
          onMaxChange={(v) => setFiltri((f) => ({ ...f, riservaCatawikiMax: v }))}
        />
        <FiltroRange
          etichetta="Quantità disponibile"
          min={filtri.quantitaMin}
          max={filtri.quantitaMax}
          onMinChange={(v) => setFiltri((f) => ({ ...f, quantitaMin: v }))}
          onMaxChange={(v) => setFiltri((f) => ({ ...f, quantitaMax: v }))}
        />
      </BarraFiltri>

      <form action={aggiungiLottiABatch} className="flex flex-col gap-3">
        <input type="hidden" name="batchId" value={batchId} />
        <input type="hidden" name="canaleId" value={canaleId} />
        {/* Prezzo/riserva NON si scrivono piu' qui (2026-09-29, richiesta
            esplicita del cliente, generalizzata a tutti i canali asta_online:
            aggiungi il lotto "nudo", il prezzo/riserva si scrive sempre e
            solo dopo in "Lotti nel batch" - un solo punto d'ingresso, meno
            ambiguita' su "dove l'ho gia' scritto"). aggiungiLotti accetta
            ancora prezzo/riserva nella sua firma per compatibilita', ma
            questo form ora invia sempre solo lo skuId. */}
        {Array.from(selezionati).map((id) => (
          <input key={id} type="hidden" name="skuId" value={id} />
        ))}

        {/* Bottone in cima, non in fondo (2026-09-23 notte, feedback utente
            dopo test installazione reale: "il bottone aggiungi sku in basso
            e' scomodo se le liste sono lunghe" -> "voglio i bottoni in
            alto", rigettando esplicitamente la versione precedente con
            barra sticky in fondo alla viewport). Sta comunque dentro questo
            form: la posizione nel JSX non deve coincidere con l'ultimo
            elemento del form perche' il submit funzioni. */}
        <div className="sticky top-16 z-30 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background/95 px-3 py-2 backdrop-blur">
          <p className="text-sm text-muted-foreground">
            {infoTag ?? `${righe.length} sku disponibili con questi filtri (già esclusi: bloccati per la vendita, quantità esaurita, già presenti nel batch).`}
          </p>
          <div className="flex items-center gap-3">
            {selezionati.size > 0 && (
              <span className="text-sm text-muted-foreground">{selezionati.size} {pl(selezionati.size, "selezionato", "selezionati")}</span>
            )}
            {selezionati.size > 0 && (
              <AssegnaTagSelezione tag={tagDisponibili} skuIds={Array.from(selezionati)} onEsito={(e) => setInfoTag(e.testo)} />
            )}
            <Button type="submit" disabled={selezionati.size === 0}>
              Aggiungi {selezionati.size > 0 ? `${selezionati.size} sku` : "selezionati"}
            </Button>
          </div>
        </div>

        <div className="rounded-xl border overflow-x-auto">
          {righe.length === 0 ? (
            <TableEmpty><p className="font-medium text-foreground">Nessuno sku trovato</p><p>Prova a modificare la ricerca o i filtri.</p></TableEmpty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      checked={tuttiSelezionati ? true : alcuniSelezionati ? "indeterminate" : false}
                      onCheckedChange={(v) => selezionaTutti(v === true)}
                      aria-label="Seleziona tutti"
                    />
                  </TableHead>
                  <IntestazioneOrdinabile
                    etichetta="SKU"
                    chiave="skuCode"
                    attiva={ordinamentoCorrente === "skuCode"}
                    direzione={direzioneAttuale}
                    onOrdina={gestisciOrdinamento}
                  />
                  {colonneVisibili.map((c) => (
                    <IntestazioneOrdinabile
                      key={c.id}
                      etichetta={c.etichetta}
                      chiave={c.chiaveOrdinamento}
                      attiva={ordinamentoCorrente === c.chiaveOrdinamento}
                      direzione={direzioneAttuale}
                      allineaDestra={c.allineaDestra}
                      onOrdina={gestisciOrdinamento}
                    />
                  ))}
                  {mostraDisponibile && (
                    <IntestazioneOrdinabile
                      etichetta="Disponibile"
                      chiave="disponibile"
                      attiva={ordinamentoCorrente === "disponibile"}
                      direzione={direzioneAttuale}
                      allineaDestra
                      onOrdina={gestisciOrdinamento}
                    />
                  )}
                  <IntestazioneOrdinabile
                    etichetta="Impegnato"
                    chiave="impegnato"
                    attiva={ordinamentoCorrente === "impegnato"}
                    direzione={direzioneAttuale}
                    allineaDestra
                    onOrdina={gestisciOrdinamento}
                  />
                </TableRow>
              </TableHeader>
              <TableBody>
                {righe.map((r) => {
                  const disponibileReale = r.quantitaDisponibile - r.impegnato;
                  return (
                    <TableRow key={r.id}>
                      <TableCell onClickCapture={segnalaShift}>
                        <Checkbox checked={selezionati.has(r.id)} onCheckedChange={(v) => gestisciSeleziona(r.id, v === true)} aria-label={`Seleziona ${r.skuCode}`} />
                      </TableCell>
                      <TableCell className="font-mono text-xs">{r.skuCode}</TableCell>
                      {colonneVisibili.map((c) => (
                        <TableCell key={c.id} className={c.allineaDestra ? "text-right tabular-nums" : undefined}>
                          {c.render(r)}
                        </TableCell>
                      ))}
                      {mostraDisponibile && <TableCell className="text-right tabular-nums">{r.quantitaDisponibile}</TableCell>}
                      <TableCell className="text-right tabular-nums">
                        {r.impegnato > 0 ? (
                          <span
                            className={`inline-flex items-center gap-1 ${disponibileReale <= 0 ? "font-medium text-warning" : "text-muted-foreground"}`}
                            title={
                              disponibileReale <= 0
                                ? "Già impegnato per intero su un altro batch confermato (canale esclusivo) - selezionabile comunque, verifica prima di confermare."
                                : "Parzialmente impegnato su un altro batch confermato (canale esclusivo)."
                            }
                          >
                            {disponibileReale <= 0 && <TriangleAlert className="size-3.5" />}
                            {r.impegnato}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">0</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>
      </form>
    </div>
  );
}
