"use client";

// Menu ⋯ della pagina Catawiki (2026-12-16): "Importa esiti" e "Carica situazione attuale".
// Si sceglie un file, si vede il riepilogo (nulla e' ancora scritto) e solo con "Conferma"
// si applica. Il Magazzino non viene mai toccato.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, FileDown, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { applicaEsitiAction, leggiEsitiAction, ricalcolaEsitiAction } from "@/app/pubblicazione/esiti-actions";
import type { RigaEsito } from "@/lib/esiti-import";
import { ETICHETTE_ESITO } from "@/lib/esiti-import";
import type { RiepilogoEsiti, RisultatoApplica } from "@/db/esiti-queries";

type Modo = "esiti" | "situazione";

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
      setRiepilogo(await ricalcolaEsitiAction(righe, manuali));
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
      ? "Si fa una volta sola: dice a BATCH quali lotti sono gia' in asta su Catawiki. Scegli il file che ti ha preparato Claude."
      : "Aggiorna i lotti con quello che e' successo su Catawiki. Scegli il file degli esiti oppure l'export Ordini di Catawiki.";
  const ignorate = modo === "situazione" && riepilogo ? riepilogo.totale - riepilogo.perStato.in_asta : 0;
  const nulla = riepilogo?.nulla ?? 0;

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
        </DropdownMenuContent>
      </DropdownMenu>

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
                {fatto.aggiornati} lotti aggiornati
                {fatto.aggiunti > 0 && <>, {fatto.aggiunti} aggiunti al batch &ldquo;Importati dal portale&rdquo;</>}
                {fatto.nonAbbinati > 0 && <>, {fatto.nonAbbinati} righe lasciate da parte</>}.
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
              <p>
                <span className="font-medium">{riepilogo.totale} righe lette.</span>{" "}
                {(["in_asta", "venduto", "non_venduto", "scaduto", "annullato"] as const)
                  .filter((s) => riepilogo.perStato[s] > 0)
                  .map((s) => `${riepilogo.perStato[s]} ${ETICHETTE_ESITO[s].toLowerCase()}`)
                  .join(", ")}
                .
              </p>
              <ul className="space-y-1">
                <li>{riepilogo.daAggiornare} lotti gia&apos; in BATCH verranno aggiornati.</li>
                {riepilogo.daAggiungere > 0 && (
                  <li>
                    {riepilogo.daAggiungere} lotti in asta sconosciuti a BATCH verranno registrati nel batch &ldquo;Importati
                    dal portale&rdquo;.
                  </li>
                )}
                {nulla > 0 && <li>{nulla} righe concluse senza lotto in BATCH: non c&apos;e&apos; niente da liberare.</li>}
                {ignorate > 0 && <li>{ignorate} righe non in asta: ignorate.</li>}
                {scartate > 0 && <li>{scartate} righe del file non leggibili: ignorate.</li>}
              </ul>

              {riepilogo.nonAbbinate.length > 0 && (
                <div className="space-y-2">
                  <p className="font-medium">{riepilogo.nonAbbinate.length} righe da risolvere</p>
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
                            {ETICHETTE_ESITO[n.stato]} · {n.motivo}
                          </p>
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
