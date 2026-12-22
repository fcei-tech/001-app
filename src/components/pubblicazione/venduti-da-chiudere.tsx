"use client";

// Venduti ancora in giacenza (Catawiki, 2026-12-18): lotti venduti il cui pezzo a Magazzino risulta ancora disponibile.
// Non e' un lavoro da fare in BATCH: si liberano da soli al primo aggiornamento di FP/CV dopo la vendita.
// La spunta per riga serve solo nei casi eccezionali ("ignora").
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { chiudiVendutiAction } from "@/app/pubblicazione/esiti-actions";

export type RigaVenduto = { id: number; codice: string; titolo: string; dataTesto: string; prezzoTesto: string };

export function VendutiDaChiudere({ righe }: { righe: RigaVenduto[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (righe.length === 0) return null;

  function chiudi(ids: number[] | "tutti") {
    start(async () => {
      await chiudiVendutiAction(ids);
      router.refresh();
    });
  }

  return (
    <details className="mb-4 rounded-lg border bg-muted/30 px-4 py-2 text-sm">
      <summary className="cursor-pointer">
        {righe.length} {righe.length === 1 ? "venduto ancora in giacenza" : "venduti ancora in giacenza"} a Magazzino
      </summary>
      <p className="mt-2 text-xs text-muted-foreground">
        Venduti su Catawiki ma ancora in giacenza a Magazzino. Ognuno occupa un pezzo dello sku (gli altri pezzi restano proponibili) e si libera da solo al prossimo aggiornamento di FP/CV.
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
            <Button type="button" variant="outline" size="icon" className="h-8 w-8" title="Ignora: non occupa più un pezzo" aria-label={`Ignora ${r.codice}`} disabled={pending} onClick={() => chiudi([r.id])}>
              <Check />
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}
