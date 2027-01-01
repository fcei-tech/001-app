"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { impostaTagSkuAction, leggiTagCellaAction } from "@/app/archivi/tag/actions";
import { MASSIMO_FAMIGLIE } from "@/lib/famiglie-suggerimenti";
import type { TagBreve } from "@/db/tag-queries";

// Cella "Tag" del Magazzino: un clic apre l'elenco dei tag ESISTENTI (non se ne creano di nuovi
// da qui, per non sbagliare), con i suggeriti in cima e il completamento mentre si scrive
// (Invio mette o toglie il primo trovato). Ogni scelta si salva subito.
export function CellaTag({
  skuId,
  sku,
  artista,
  opera,
  testo,
  tag,
}: {
  skuId: number;
  sku: string;
  artista: string;
  opera: string;
  testo: string | null;
  tag: TagBreve[];
}) {
  const router = useRouter();
  const [aperto, setAperto] = useState(false);
  const [scelti, setScelti] = useState<number[] | null>(null); // null = in lettura
  const [suggeriti, setSuggeriti] = useState<number[]>([]);
  const [cerca, setCerca] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function apri() {
    setAperto(true);
    setScelti(null);
    setSuggeriti([]);
    setCerca("");
    setErrore(null);
    start(async () => {
      try {
        const r = await leggiTagCellaAction(skuId, artista, opera);
        setScelti(r.scelti);
        setSuggeriti(r.suggeriti);
      } catch {
        setErrore("Non riesco a leggere i tag: chiudi e riprova.");
      }
    });
  }

  function commuta(id: number) {
    if (scelti === null || pending) return;
    const prima = scelti;
    const dopo = prima.includes(id) ? prima.filter((x) => x !== id) : [...prima, id];
    setScelti(dopo);
    setCerca("");
    setErrore(null);
    start(async () => {
      const r = await impostaTagSkuAction(skuId, dopo);
      if (!r.ok) {
        setScelti(prima);
        setErrore(r.errore ?? "Non salvato.");
        return;
      }
      router.refresh();
    });
  }

  const q = cerca.trim().toLowerCase();
  // Prima i tag che INIZIANO con quello che scrivi, poi quelli che lo contengono.
  const trovati = q
    ? tag
        .filter((t) => t.nome.toLowerCase().includes(q))
        .sort((a, b) => Number(!a.nome.toLowerCase().startsWith(q)) - Number(!b.nome.toLowerCase().startsWith(q)))
    : tag;
  const inCima = q ? [] : trovati.filter((t) => suggeriti.includes(t.id));
  const soggetti = tag.filter((t) => t.tipo === "soggetto" && scelti?.includes(t.id)).length;

  const pulsante = (t: TagBreve) => {
    const on = scelti?.includes(t.id) ?? false;
    return (
      <button
        key={t.id}
        type="button"
        aria-pressed={on}
        disabled={scelti === null || pending}
        onClick={() => commuta(t.id)}
        className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs transition-colors ${on ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted"}`}
      >
        {on && <Check className="size-3" />}
        {t.nome}
      </button>
    );
  };

  const gruppo = (titolo: string, voci: TagBreve[]) =>
    voci.length ? (
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{titolo}</span>
        <div className="flex flex-wrap gap-1.5">{voci.map(pulsante)}</div>
      </div>
    ) : null;

  return (
    <>
      <button type="button" onClick={apri} title="Cambia i tag" className="-mx-1 min-w-16 rounded px-1 text-left text-sm hover:bg-muted">
        {testo || <span className="text-muted-foreground">—</span>}
      </button>
      {aperto && (
        <Dialog open onOpenChange={setAperto}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Tag di {sku}</DialogTitle>
              <DialogDescription>{artista} — {opera}</DialogDescription>
            </DialogHeader>
            <Input
              autoFocus
              value={cerca}
              onChange={(e) => setCerca(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && q && trovati.length > 0) {
                  e.preventDefault();
                  commuta(trovati[0].id);
                }
              }}
              placeholder="Scrivi le prime lettere, poi Invio"
              aria-label="Cerca un tag"
            />
            <div className="flex max-h-72 flex-col gap-3 overflow-y-auto">
              {gruppo("Suggeriti", inCima)}
              {gruppo("Soggetto", trovati.filter((t) => t.tipo === "soggetto" && !inCima.includes(t)))}
              {gruppo("Di lavoro", trovati.filter((t) => t.tipo === "interno" && !inCima.includes(t)))}
              {trovati.length === 0 && <p className="text-sm text-muted-foreground">Nessun tag con questo nome.</p>}
            </div>
            {soggetti > MASSIMO_FAMIGLIE && (
              <p className="text-sm text-muted-foreground">Hai {soggetti} tag soggetto: la regola è al massimo {MASSIMO_FAMIGLIE}.</p>
            )}
            {errore && <p className="text-sm text-destructive">{errore}</p>}
            <DialogFooter>
              <Button type="button" onClick={() => setAperto(false)}>Chiudi</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
