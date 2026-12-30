"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { aggiornaCampiSkuInline } from "@/app/magazzino/actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { impostaBloccoPortaleAction } from "@/app/pubblicazione/esposizione-actions";
import type { StatoPortaleSku } from "@/db/esposizione-queries";

// Situazione dello sku sui portali statici: quanti pezzi risultano caricati
// e l'azione "Ritira da qui" / "Rimetti in vendita".
export function PortaliSku({ skuId, stato, bloccatoGenerale }: { skuId: number; stato: StatoPortaleSku[]; bloccatoGenerale: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [errore, setErrore] = useState<string | null>(null);

  if (stato.length === 0) return <p className="text-sm text-muted-foreground">Nessun portale statico attivo.</p>;

  return (
    <div className="flex flex-col gap-2">
      {errore && <p className="text-sm text-destructive">{errore}</p>}
      {bloccatoGenerale && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2">
          <span className="flex items-center gap-2 text-sm font-medium">
            <Lock className="size-4" /> Bloccato su tutti i portali e nelle aste
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setErrore(null);
                try {
                  await aggiornaCampiSkuInline([{ id: skuId, campi: { bloccatoVendita: false } }]);
                } catch {
                  setErrore("Non riuscito");
                }
                router.refresh();
              })
            }
          >
            Sblocca
          </Button>
        </div>
      )}
      {stato.map((s) => (
        <div key={s.canaleId} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-medium">{s.portale}</span>
            {bloccatoGenerale ? (
              <Badge variant="destructive">{s.quantitaCaricata > 0 ? `Bloccato: online ancora ${s.quantitaCaricata}, da togliere` : "Bloccato"}</Badge>
            ) : s.ritirato ? (
              <Badge variant="warning">Ritirato</Badge>
            ) : s.bloccato ? (
              <Badge variant="destructive">Non pubblicare qui</Badge>
            ) : s.inVetrina ? (
              <Badge variant="success">{s.quantitaCaricata > 0 ? `Caricato: ${s.quantitaCaricata}` : "In vetrina (esaurito)"}</Badge>
            ) : (
              <Badge variant="secondary">Non caricato</Badge>
            )}
          </div>
          {!bloccatoGenerale && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setErrore(null);
                const r = await impostaBloccoPortaleAction([skuId], s.canaleId, !s.bloccato, "ritiro");
                if (!r.ok) setErrore(r.errore ?? "Non riuscito");
                router.refresh();
              })
            }
          >
            {s.bloccato ? "Rimetti in vendita" : "Ritira da qui"}
          </Button>
          )}
        </div>
      ))}
    </div>
  );
}
