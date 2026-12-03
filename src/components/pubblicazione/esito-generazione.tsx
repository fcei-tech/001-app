"use client";

// Riquadro con l'esito di "Genera file" (e gli avvisi collegati). Sta SOTTO il
// bottone ma fuori dal flusso della pagina (posizione assoluta): comparendo non
// sposta piu' i bottoni ne' il "..." dell'intestazione. Altezza massima con
// scorrimento interno e chiudibile con la X. Il contenitore del bottone deve
// avere "relative".
import type { ReactNode } from "react";
import { X } from "lucide-react";

export function EsitoGenerazione({
  children,
  onChiudi,
  tono = "avviso",
}: {
  children: ReactNode;
  onChiudi: () => void;
  tono?: "avviso" | "errore";
}) {
  return (
    <div
      role="status"
      className={`absolute right-0 top-full z-40 mt-2 w-[28rem] max-w-[90vw] rounded-md border px-3 py-2 text-sm shadow-lg ${
        tono === "errore" ? "border-destructive/40 bg-background text-destructive" : "border-warning/30 bg-background"
      }`}
    >
      <button
        type="button"
        onClick={onChiudi}
        aria-label="Chiudi"
        className="absolute right-1.5 top-1.5 inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
      <div className="max-h-64 overflow-y-auto pr-6">{children}</div>
    </div>
  );
}
