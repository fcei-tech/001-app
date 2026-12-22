"use client";

// "Nuovo batch automatico" (Catawiki). Le modalita' sono tre: la manuale e' il pulsante "Nuovo batch" accanto;
// qui ci sono le altre due.
//  - Massiva: tutto il magazzino disponibile in una volta (un lotto per sku). Di solito una volta al mese, dopo
//    aver caricato il file coda ("Carica situazione attuale" nel menu ⋯).
//  - Adattiva: riempie i posti che restano rispetto alla coda, ogni due settimane circa.
// I batch restano in bozza: si puo' togliere o aggiungere sku prima di confermare.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { anteprimaAutomaticoAction, creaBatchAutomaticiAction } from "@/app/pubblicazione/catawiki-auto-actions";
import { ETICHETTE_FASCIA, type Fascia } from "@/lib/catawiki-strategia";

type Modo = "massiva" | "adattiva";
type Escluso = { codice: string; mancano: ("prezzo" | "anno" | "foto")[] };
type Anteprima = {
  modo: Modo;
  liberi: number;
  proposti: number;
  gratuita: number;
  standard: number;
  senzaRiserva: number;
  perFascia: Record<Fascia, number>;
  posti: number;
  coda: number;
  codaAggiornataIl: string | null;
  esclusi: Escluso[];
};

const MANCA: Record<Escluso["mancano"][number], string> = { prezzo: "prezzo", anno: "anno", foto: "foto" };
const ORDINE_FASCE: Fascia[] = ["senzaRiserva", "alto", "campione", "media", "prova", "resto"];

function dataBreve(iso: string): string {
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit" }).format(new Date(iso));
}

export function NuovoBatchAutomatico() {
  const router = useRouter();
  const [aperto, setAperto] = useState(false);
  const [modo, setModo] = useState<Modo>("adattiva");
  const [anteprima, setAnteprima] = useState<Anteprima | null>(null);
  const [quanti, setQuanti] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function carica(m: Modo, q?: number) {
    start(async () => {
      setAnteprima(await anteprimaAutomaticoAction(m, q));
    });
  }

  function apri() {
    setAperto(true);
    setErrore(null);
    setQuanti("");
    setAnteprima(null);
    carica(modo);
  }

  function scegliModo(m: Modo) {
    setModo(m);
    setQuanti("");
    setErrore(null);
    setAnteprima(null);
    carica(m);
  }

  function aggiorna(v: string) {
    setQuanti(v);
    const n = Number(v);
    if (v.trim() !== "" && Number.isFinite(n) && n >= 0) carica(modo, Math.floor(n));
    else if (v.trim() === "") carica(modo);
  }

  function conferma() {
    const n = modo === "adattiva" && quanti.trim() !== "" ? Math.floor(Number(quanti)) : undefined;
    start(async () => {
      const r = await creaBatchAutomaticiAction(modo, n);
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
            <DialogDescription>I batch restano in bozza: puoi togliere o aggiungere sku prima di confermare.</DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant={modo === "adattiva" ? "default" : "outline"} onClick={() => scegliModo("adattiva")} disabled={pending}>
              Adattiva
            </Button>
            <Button type="button" size="sm" variant={modo === "massiva" ? "default" : "outline"} onClick={() => scegliModo("massiva")} disabled={pending}>
              Massiva
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {modo === "adattiva"
              ? "Riempie i posti che restano rispetto alla coda, senza ripetere sku già in coda."
              : "Tutto il magazzino disponibile, un lotto per sku. Prima carica il file coda."}
          </p>
          {anteprima && anteprima.modo === modo ? (
            anteprima.proposti === 0 ? (
              <div className="space-y-3 text-sm">
                <p>
                  {modo === "adattiva" && anteprima.posti === 0
                    ? "La coda è già piena: non ci sono posti da riempire."
                    : "Non ci sono sku da proporre."}
                </p>
                <Esclusi esclusi={anteprima.esclusi} />
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                {modo === "adattiva" ? (
                  <p>
                    In coda o in bozza: <span className="font-medium">{anteprima.coda}</span> lotti. Posti da riempire:{" "}
                    <span className="font-medium">{anteprima.posti}</span>. Ne propongo <span className="font-medium">{anteprima.proposti}</span>.
                  </p>
                ) : (
                  <p>
                    Sku con pezzi liberi a sufficienza: <span className="font-medium">{anteprima.proposti}</span>.
                  </p>
                )}
                <ul className="space-y-1">
                  <li>
                    <span className="font-medium">{anteprima.gratuita}</span> in &quot;res 100 ship 0&quot; (riserva forzata a 100, spedizione gratuita)
                  </li>
                  <li>
                    <span className="font-medium">{anteprima.standard}</span> in &quot;res standard ship standard&quot; (riserva del Magazzino, spedizione standard)
                  </li>
                  {anteprima.senzaRiserva > 0 && (
                    <li>
                      <span className="font-medium">{anteprima.senzaRiserva}</span> in &quot;no res ship standard&quot; (senza riserva, spedizione standard)
                    </li>
                  )}
                </ul>
                {modo === "adattiva" && (
                  <p className="text-xs text-muted-foreground">
                    {ORDINE_FASCE.filter((f) => anteprima.perFascia[f] > 0)
                      .map((f) => `${anteprima.perFascia[f]} ${ETICHETTE_FASCIA[f]}`)
                      .join(" · ")}
                  </p>
                )}
                {modo === "adattiva" && (
                  <div className="flex items-center gap-2">
                    <label htmlFor="quanti-auto" className="text-muted-foreground">
                      Vuoi un altro numero di posti?
                    </label>
                    <Input
                      id="quanti-auto"
                      type="number"
                      min={1}
                      className="h-8 w-24"
                      value={quanti}
                      placeholder={String(anteprima.posti)}
                      onChange={(e) => aggiorna(e.target.value)}
                    />
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  {anteprima.codaAggiornataIl
                    ? `Coda letta dal portale il ${dataBreve(anteprima.codaAggiornataIl)}.`
                    : "Nessun file coda ancora caricato: BATCH non sa cosa è in asta."}
                </p>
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
            <Button type="button" onClick={conferma} disabled={pending || !anteprima || anteprima.modo !== modo || anteprima.proposti === 0}>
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
