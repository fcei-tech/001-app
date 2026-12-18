"use client";

// "Nuovo batch automatico" (Catawiki, 2026-12-17): propone gli sku per rotazione (prima i mai inviati,
// poi i fermi da piu' tempo) e crea fino a DUE batch in bozza: spedizione gratuita (riserva portata a
// 100) e spedizione standard. Poi si lavora come su un batch normale: togli o aggiungi sku a mano.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { anteprimaAutomaticoAction, creaBatchAutomaticiAction } from "@/app/pubblicazione/catawiki-auto-actions";

type Escluso = { codice: string; mancano: ("prezzo" | "anno" | "foto")[] };
type Anteprima = { liberi: number; proposti: number; gratuita: number; standard: number; esclusi: Escluso[] };

const MANCA: Record<Escluso["mancano"][number], string> = { prezzo: "prezzo", anno: "anno", foto: "foto" };

export function NuovoBatchAutomatico() {
  const router = useRouter();
  const [aperto, setAperto] = useState(false);
  const [anteprima, setAnteprima] = useState<Anteprima | null>(null);
  const [quanti, setQuanti] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function carica(q?: number) {
    start(async () => {
      setAnteprima(await anteprimaAutomaticoAction(q));
    });
  }

  function apri() {
    setAperto(true);
    setErrore(null);
    setQuanti("");
    setAnteprima(null);
    carica();
  }

  function aggiorna(v: string) {
    setQuanti(v);
    const n = Number(v);
    if (v.trim() !== "" && Number.isFinite(n) && n >= 0) carica(Math.floor(n));
    else if (v.trim() === "") carica();
  }

  function conferma() {
    const n = quanti.trim() === "" ? undefined : Math.floor(Number(quanti));
    start(async () => {
      const r = await creaBatchAutomaticiAction(n);
      if (!r.ok) {
        setErrore(r.errore);
        return;
      }
      setAperto(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={apri}>
        Nuovo batch automatico
      </Button>
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nuovo batch automatico</DialogTitle>
            <DialogDescription>Scelgo gli sku fermi da più tempo. I batch restano in bozza: puoi togliere o aggiungere sku prima di confermare.</DialogDescription>
          </DialogHeader>
          {anteprima ? (
            anteprima.liberi === 0 ? (
              <div className="space-y-3 text-sm">
                <p>Non ci sono sku liberi e completi da proporre.</p>
                <Esclusi esclusi={anteprima.esclusi} />
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <p>
                  Sku liberi e completi: <span className="font-medium">{anteprima.liberi}</span>. Ne propongo{" "}
                  <span className="font-medium">{anteprima.proposti}</span>.
                </p>
                <ul className="space-y-1">
                  <li>
                    <span className="font-medium">{anteprima.gratuita}</span> con spedizione gratuita (riserva 100)
                  </li>
                  <li>
                    <span className="font-medium">{anteprima.standard}</span> con spedizione standard
                  </li>
                </ul>
                <div className="flex items-center gap-2">
                  <label htmlFor="quanti-auto" className="text-muted-foreground">
                    Vuoi un altro numero?
                  </label>
                  <Input
                    id="quanti-auto"
                    type="number"
                    min={1}
                    className="h-8 w-24"
                    value={quanti}
                    placeholder={String(anteprima.proposti)}
                    onChange={(e) => aggiorna(e.target.value)}
                  />
                </div>
                <Esclusi esclusi={anteprima.esclusi} />
              </div>
            )
          ) : (
            <p className="text-sm text-muted-foreground">Calcolo…</p>
          )}
          {errore && <p className="text-sm text-destructive">{errore}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAperto(false)} disabled={pending}>
              Annulla
            </Button>
            <Button type="button" onClick={conferma} disabled={pending || !anteprima || anteprima.proposti === 0}>
              {pending ? "Un attimo…" : "Crea i batch"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// Sku liberi ma incompleti: restano fuori dalla proposta. Elenco a scomparsa, una riga per sku.
function Esclusi({ esclusi }: { esclusi: Escluso[] }) {
  if (esclusi.length === 0) return null;
  return (
    <details className="rounded-md border px-3 py-2 text-sm">
      <summary className="cursor-pointer">
        {esclusi.length} {esclusi.length === 1 ? "sku escluso" : "sku esclusi"} perché incompleti
      </summary>
      <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-xs text-muted-foreground">
        {esclusi.map((e) => (
          <li key={e.codice}>
            <span className="font-medium text-foreground">{e.codice}</span> · manca {e.mancano.map((m) => MANCA[m]).join(", ")}
          </li>
        ))}
      </ul>
    </details>
  );
}
