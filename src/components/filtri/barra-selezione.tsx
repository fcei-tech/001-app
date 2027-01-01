"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

// Barra che compare quando si selezionano delle righe: "N selezionati", poche
// azioni con un verbo chiaro, ✕ per deselezionare. Resta agganciata in alto
// mentre si scorre l'elenco, cosi' le azioni sono sempre a portata di clic.
export function BarraSelezione({
  n,
  totale,
  onDeseleziona,
  children,
  nonVisibili = 0,
  className = "mb-4 rounded-lg border border-primary/30",
}: {
  n: number;
  totale: number;
  onDeseleziona: () => void;
  children: ReactNode;
  // Selezionati che ricerca o filtri stanno nascondendo: restano selezionati.
  nonVisibili?: number;
  className?: string;
}) {
  const tutti = nonVisibili === 0 && totale > 1 && n === totale;
  return (
    <div className={`sticky top-16 z-30 flex flex-wrap items-center gap-2 bg-primary/10 px-3 py-2 shadow-sm backdrop-blur ${className}`}>
      <span className="text-sm font-medium">
        {n} {n === 1 ? "selezionato" : "selezionati"}
        {nonVisibili > 0 && <span className="ml-1 font-normal text-muted-foreground">({nonVisibili} non visibili con questa ricerca)</span>}
        {tutti && <span className="ml-1 font-normal text-muted-foreground">(tutto l&apos;elenco)</span>}
      </span>
      <span className="flex-1" />
      {children}
      <Button type="button" variant="ghost" size="icon" onClick={onDeseleziona} aria-label="Deseleziona tutto" title="Deseleziona tutto">
        <X />
      </Button>
    </div>
  );
}
