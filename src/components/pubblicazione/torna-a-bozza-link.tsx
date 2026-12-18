"use client";

// "Torna a bozza" dentro la pagina del batch (2026-12-17): prima stava nel menu ⋯.
// Un piccolo link accanto alla data di conferma.
import { useTransition } from "react";
import { cambiaStatoBatchAction } from "@/app/pubblicazione/actions";

export function TornaABozzaLink({
  batchId,
  canaleId,
  numeroLottiConsegnati,
}: {
  batchId: number;
  canaleId: number;
  numeroLottiConsegnati: number;
}) {
  const [pending, start] = useTransition();
  function vai() {
    if (numeroLottiConsegnati > 0) {
      const ok = window.confirm(
        `${numeroLottiConsegnati} ${numeroLottiConsegnati === 1 ? "lotto consegnato resta consegnato" : "lotti consegnati restano consegnati"}. Tornare a bozza?`
      );
      if (!ok) return;
    }
    const fd = new FormData();
    fd.set("batchId", String(batchId));
    fd.set("canaleId", String(canaleId));
    fd.set("nuovoStato", "bozza");
    start(async () => {
      await cambiaStatoBatchAction(fd);
    });
  }
  return (
    <button type="button" onClick={vai} disabled={pending} className="underline underline-offset-2 hover:text-foreground disabled:opacity-60">
      {pending ? "Torno a bozza…" : "Torna a bozza"}
    </button>
  );
}
