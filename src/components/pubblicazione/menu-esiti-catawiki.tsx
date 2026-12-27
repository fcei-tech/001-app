"use client";

// Menu ⋯ della pagina Catawiki (2026-12-16): "Importa esiti" e "Carica situazione attuale".
// Si sceglie un file, si vede il riepilogo (nulla e' ancora scritto) e solo con "Conferma"
// si applica. Il Magazzino non viene mai toccato.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, FileDown, ListChecks, SlidersHorizontal, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { applicaEsitiAction, leggiEsitiAction, ricalcolaEsitiAction } from "@/app/pubblicazione/esiti-actions";
import { ImpostazioniStrategiaCatawiki } from "@/components/pubblicazione/impostazioni-strategia-catawiki";
import { AzzeraStatoCatawiki } from "@/components/pubblicazione/azzera-stato-catawiki";
import type { RigaEsito } from "@/lib/esiti-import";
import type { RiepilogoEsiti, RisultatoApplica } from "@/db/esiti-queries";

type Modo = "esiti" | "situazione";

function plurale(n: number, uno: string, molti: string): string {
  return `${n} ${n === 1 ? uno : molti}`;
}

export function MenuEsitiCatawiki() {
  const router = useRouter();
  const [modo, setModo] = useState<Modo | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [righe, setRighe] = useState<RigaEsito[] | null>(null);
  const [riepilogo, setRiepilogo] = useState<RiepilogoEsiti | null>(null);
  const [scartate, setScartate] = useState(0);
  const [manuali, setManuali] = useState<Record<string, string>>({});
  const [errore, setErrore] = useState<string | null>(null);
  const [fatto, setFatto] = useState<RisultatoApplica | null>(null);
  const [pending, start] = useTransition();
  const [impostazioniAperte, setImpostazioniAperte] = useState(false);
  const [azzeraAperto, setAzzeraAperto] = useState(false);

  function apri(m: Modo) {
    setModo(m);
    setFile(null);
    setRighe(null);
    setRiepilogo(null);
    setManuali({});
    setErrore(null);
    setFatto(null);
    setScartate(0);
  }

  function chiudi() {
    const eraFatto = fatto !== null;
    setModo(null);
    if (eraFatto) router.refresh();
  }

  function leggi() {
    if (!file) {
      setErrore("Scegli un file.");
      return;
    }
    setErrore(null);
    const fd = new FormData();
    fd.set("file", file);
    fd.set("situazione", modo === "situazione" ? "1" : "0");
    start(async () => {
      const r = await leggiEsitiAction(fd);
      if (!r.ok) {
        setErrore(r.errore);
        return;
      }
      setRighe(r.righe);
      setRiepilogo(r.riepilogo);
      setScartate(r.scartate);
    });
  }

  function ricalcola() {
    if (!righe) return;
    start(async () => {
      setRiepilogo(await ricalcolaEsitiAction(righe, manuali, modo === "situazione"));
    });
  }

  function conferma() {
    if (!righe) return;
    setErrore(null);
    start(async () => {
      const r = await applicaEsitiAction(righe, manuali, modo === "situazione");
      if (!r.ok) {
        setErrore(r.errore);
        return;
      }
      setFatto(r.risultato);
    });
  }

  const titolo = modo === "situazione" ? "Carica situazione attuale" : "Importa esiti";
  const spiega =
    modo === "situazione"
      ? "Dice a BATCH cosa c'e' in asta su Catawiki e cosa e' successo ai lotti di recente (venduti, non venduti). I lotti che non compaiono piu' nel file e non risultano venduti tornano liberi. Scegli il file che ti ha preparato Claude."
      : "Aggiorna i lotti con quello che e' successo su Catawiki. Scegli il file degli esiti oppure l'export Ordini di Catawiki.";

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="icon" aria-label="Altre azioni Catawiki" title="Altre azioni">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onSelect={() => apri("esiti")}>
            <FileDown /> Importa esiti…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => apri("situazione")}>
            <ListChecks /> Carica situazione attuale…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setImpostazioniAperte(true)}>
            <SlidersHorizontal /> Impostazioni strategia…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setAzzeraAperto(true)}>
            <RotateCcw /> Azzera stato lotti…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ImpostazioniStrategiaCatawiki aperto={impostazioniAperte} onChiudi={() => setImpostazioniAperte(false)} />
      <AzzeraStatoCatawiki aperto={azzeraAperto} onChiudi={() => setAzzeraAperto(false)} />

      <Dialog open={modo !== null} onOpenChange={(o) => (!o ? chiudi() : undefined)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{titolo}</DialogTitle>
            <DialogDescription>{spiega}</DialogDescription>
          </DialogHeader>

          {fatto ? (
            <div className="space-y-2 text-sm">
              <p className="font-medium">Fatto.</p>
              <p>
                {plurale(fatto.aggiornati, "lotto aggiornato", "lotti aggiornati")}
                {fatto.aggiunti > 0 && <>, {plurale(fatto.aggiunti, "lotto registrato", "lotti registrati")} nel batch &ldquo;Importati dal portale&rdquo;</>}
                {fatto.liberati > 0 && <>, {plurale(fatto.liberati, "sku tornato libero", "sku tornati liberi")}</>}
                {fatto.nonAbbinati > 0 && <>, {plurale(fatto.nonAbbinati, "riga lasciata", "righe lasciate")} fuori</>}.
              </p>
            </div>
          ) : !riepilogo ? (
            <div className="space-y-3">
              <Input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setErrore(null);
                }}
              />
              {errore && <p className="text-sm text-destructive">{errore}</p>}
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <p className="font-medium">Cosa succede se confermi</p>
              <ul className="space-y-1.5">
                {riepilogo.effetti.inAsta > 0 && (
                  <li>
                    <span className="font-medium">{plurale(riepilogo.effetti.inAsta, "sku risulta", "sku risultano")} in asta su Catawiki.</span>{" "}
                    BATCH non {riepilogo.effetti.inAsta === 1 ? "te lo propone" : "te li propone"} più nei nuovi batch.
                  </li>
                )}
                {riepilogo.effetti.liberati > 0 && (
                  <li>
                    <span className="font-medium">{plurale(riepilogo.effetti.liberati, "sku torna libero", "sku tornano liberi")}.</span>{" "}
                    Non {riepilogo.effetti.liberati === 1 ? "è stato venduto" : "sono stati venduti"}, quindi{" "}
                    {riepilogo.effetti.liberati === 1 ? "lo puoi rimettere" : "li puoi rimettere"} in un batch.
                  </li>
                )}
                {riepilogo.effetti.venduti > 0 && (
                  <li>
                    <span className="font-medium">{plurale(riepilogo.effetti.venduti, "sku risulta venduto", "sku risultano venduti")}.</span>{" "}
                    Lo segno e lo tengo occupato finché a Magazzino risulta ancora in giacenza.
                  </li>
                )}
                {riepilogo.invenduti.daLiberare > 0 && (
                  <li>
                    <span className="font-medium">
                      {plurale(riepilogo.invenduti.daLiberare, "sku torna libero", "sku tornano liberi")}.
                    </span>{" "}
                    {riepilogo.invenduti.daLiberare === 1 ? "Non è più in asta e non risulta venduto" : "Non sono più in asta e non risultano venduti"}.{" "}
                    {riepilogo.invenduti.bloccato ? (
                      <span className="text-warning">Per ora non li libero: scegli prima lo sku dei lotti con più possibilità, qui sotto.</span>
                    ) : (
                      <span className="text-muted-foreground">Controlla che il file copra le ultime settimane: i lotti più vecchi non compaiono e verrebbero liberati.</span>
                    )}
                    {!riepilogo.invenduti.bloccato && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-muted-foreground">Quali sono</summary>
                        <p className="mt-1 max-h-32 overflow-y-auto text-xs">
                          {riepilogo.invenduti.elenco.map((l) => (l.maiVisto ? `${l.codice}*` : l.codice)).join(", ")}
                        </p>
                        {riepilogo.invenduti.elenco.some((l) => l.maiVisto) && (
                          <p className="mt-1 text-xs text-warning">
                            * mai visto su Catawiki. Se è di un batch che non hai ancora caricato, premi Annulla.
                          </p>
                        )}
                      </details>
                    )}
                  </li>
                )}
                {riepilogo.effetti.inAsta + riepilogo.effetti.liberati + riepilogo.effetti.venduti + riepilogo.invenduti.daLiberare === 0 &&
                  riepilogo.nonAbbinate.length === 0 && <li>Nel file non c&apos;è niente che cambi i tuoi sku.</li>}
                {riepilogo.nonAbbinate.length > 0 && (
                  <li>
                    <span className="font-medium">
                      {plurale(riepilogo.nonAbbinate.length, "lotto di cui non so lo sku", "lotti di cui non so lo sku")}.
                    </span>{" "}
                    Scrivilo qui sotto, oppure {riepilogo.nonAbbinate.length === 1 ? "lo lascio" : "li lascio"} fuori.
                  </li>
                )}
              </ul>
              <p className="text-xs text-muted-foreground">
                Il Magazzino non viene toccato.
                {riepilogo.dalTitolo > 0 && <> {plurale(riepilogo.dalTitolo, "riga abbinata", "righe abbinate")} dal titolo (artista e opera).</>}
                {riepilogo.nulla > 0 && <> {plurale(riepilogo.nulla, "riga già conclusa e sconosciuta", "righe già concluse e sconosciute")} a BATCH: ignorate.</>}
                {scartate > 0 && <> {plurale(scartate, "riga del file non leggibile", "righe del file non leggibili")}: ignorate.</>}
              </p>

              {riepilogo.nonAbbinate.length > 0 && (
                <div className="space-y-2">
                  <p className="text-muted-foreground">
                    Scrivi lo sku giusto, poi premi &ldquo;Ricalcola&rdquo;. Le righe lasciate vuote restano fuori.
                  </p>
                  <div className="max-h-56 space-y-2 overflow-y-auto rounded-md border p-2">
                    {riepilogo.nonAbbinate.slice(0, 60).map((n) => (
                      <div key={n.chiave} className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate">{n.titolo ?? "Senza titolo"}</p>
                          <p className="text-xs text-muted-foreground">
                            {n.numeroLotto ? `Lotto ${n.numeroLotto} · ` : ""}
                            {n.motivo}
                          </p>
                          {n.dettaglioCandidati.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {n.dettaglioCandidati.map((c) => (
                                <button
                                  key={c.codice}
                                  type="button"
                                  className="rounded border px-1.5 py-0.5 text-xs hover:bg-muted"
                                  onClick={() => setManuali((m) => ({ ...m, [n.chiave]: c.codice }))}
                                >
                                  {c.codice}
                                  {c.misura && ` · ${c.misura}`}
                                  {c.supporto && ` · ${c.supporto === "F" ? "foglio" : c.supporto === "T" ? "telato" : c.supporto}`}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <Input
                          className="h-8 w-36"
                          placeholder="Sku"
                          value={manuali[n.chiave] ?? ""}
                          onChange={(e) => setManuali((m) => ({ ...m, [n.chiave]: e.target.value }))}
                        />
                      </div>
                    ))}
                  </div>
                  {riepilogo.nonAbbinate.length > 60 && (
                    <p className="text-xs text-muted-foreground">
                      Mostro le prime 60; le altre {riepilogo.nonAbbinate.length - 60} restano fuori.
                    </p>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={ricalcola} disabled={pending}>
                    Ricalcola
                  </Button>
                </div>
              )}
              {errore && <p className="text-destructive">{errore}</p>}
            </div>
          )}

          <DialogFooter>
            {fatto ? (
              <Button type="button" onClick={chiudi}>
                Chiudi
              </Button>
            ) : !riepilogo ? (
              <Button type="button" onClick={leggi} disabled={pending || !file}>
                Leggi il file
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={chiudi} disabled={pending}>
                  Annulla
                </Button>
                <Button type="button" onClick={conferma} disabled={pending}>
                  Conferma
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
