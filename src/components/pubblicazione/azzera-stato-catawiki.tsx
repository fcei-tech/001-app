"use client";

// Punto zero (2026-12-17): i lotti Catawiki "in asta" o senza esito diventano "non venduto"
// e gli sku tornano liberi. Batch, storico, venduti e Magazzino non si toccano.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { azzeraStatoLottiAction } from "@/app/pubblicazione/catawiki-auto-actions";

export function AzzeraStatoCatawiki({ aperto, onChiudi }: { aperto: boolean; onChiudi: () => void }) {
  const router = useRouter();
  const [fatto, setFatto] = useState<number | null>(null);
  const [pending, start] = useTransition();

  function chiudi() {
    const eraFatto = fatto !== null;
    setFatto(null);
    onChiudi();
    if (eraFatto) router.refresh();
  }

  function conferma() {
    start(async () => {
      const r = await azzeraStatoLottiAction();
      setFatto(r.aggiornati);
    });
  }

  return (
    <Dialog open={aperto} onOpenChange={(o) => (!o ? chiudi() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Azzera lo stato dei lotti</DialogTitle>
          <DialogDescription>
            I lotti Catawiki ancora in asta (o senza esito) diventano &ldquo;non venduti&rdquo; e i loro sku tornano liberi.
          </DialogDescription>
        </DialogHeader>
        {fatto === null ? (
          <p className="text-sm text-muted-foreground">
            I batch, i venduti e il Magazzino non vengono toccati. Dopo puoi caricare la situazione attuale per segnare ciò che è davvero online.
          </p>
        ) : (
          <p className="text-sm font-medium">
            Fatto: {fatto} {fatto === 1 ? "lotto azzerato" : "lotti azzerati"}.
          </p>
        )}
        <DialogFooter>
          {fatto === null ? (
            <>
              <Button type="button" variant="outline" onClick={chiudi} disabled={pending}>
                Annulla
              </Button>
              <Button type="button" variant="destructive" onClick={conferma} disabled={pending}>
                {pending ? "Un attimo…" : "Azzera"}
              </Button>
            </>
          ) : (
            <Button type="button" onClick={chiudi}>
              Chiudi
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
