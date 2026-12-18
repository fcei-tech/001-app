"use client";

// Venduti da chiudere (Catawiki, 2026-12-18): lotti venduti il cui pezzo non e' ancora uscito dal Magazzino.
// Si chiudono da soli quando registri l'uscita a Magazzino; qui li puoi chiudere a mano ("gia' scaricato").
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { chiudiVendutiAction } from "@/app/pubblicazione/esiti-actions";

export type RigaVenduto = { id: number; codice: string; titolo: string; dataTesto: string; prezzoTesto: string };

export function VendutiDaChiudere({ righe }: { righe: RigaVenduto[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [conferma, setConferma] = useState(false);
  if (righe.length === 0) return null;

  function chiudi(ids: number[] | "tutti") {
    start(async () => {
      await chiudiVendutiAction(ids);
      setConferma(false);
      router.refresh();
    });
  }

  return (
    <details className="mb-4 rounded-lg border bg-muted/30 px-4 py-2 text-sm">
      <summary className="cursor-pointer">
        {righe.length} {righe.length === 1 ? "venduto da scaricare" : "venduti da scaricare"} dal Magazzino
      </summary>
      <p className="mt-2 text-xs text-muted-foreground">
        Restano occupati e non vengono riproposti. Si liberano da soli quando registri l&apos;uscita a Magazzino.
      </p>
      <ul className="mt-2 max-h-64 divide-y overflow-y-auto">
        {righe.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 py-1.5">
            <span className="min-w-0 flex-1 truncate" title={`${r.codice} · ${r.titolo}`}>
              <span className="font-medium">{r.codice}</span> <span className="text-muted-foreground">{r.titolo}</span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {r.dataTesto}
              {r.prezzoTesto && ` · ${r.prezzoTesto}`}
            </span>
            <Button type="button" variant="outline" size="icon" className="h-8 w-8" title="Già scaricato" aria-label={`Già scaricato: ${r.codice}`} disabled={pending} onClick={() => chiudi([r.id])}>
              <Check />
            </Button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex justify-end gap-2">
        {conferma ? (
          <>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConferma(false)} disabled={pending}>
              Annulla
            </Button>
            <Button type="button" size="sm" onClick={() => chiudi("tutti")} disabled={pending}>
              {pending ? "Chiudo…" : `Sì, chiudi tutti (${righe.length})`}
            </Button>
          </>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={() => setConferma(true)}>
            Già scaricati tutti
          </Button>
        )}
      </div>
    </details>
  );
}
