"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { eliminaBatchAction } from "@/app/pubblicazione/actions";

// Componente dedicato solo per il dialog di conferma (2026-09-23 sera,
// richiesta esplicita utente: "manca... non posso mai cancellarli"). Azione
// distruttiva e irreversibile (batch_lotti viene cancellato insieme al
// batch, vedi eliminaBatch in pubblicazione-queries.ts) - stesso pattern di
// conferma gia' in uso per la modifica in blocco di VistaMagazzino, non un
// window.confirm nativo.
// CAMBIO DI ROTTA 2026-09-25 (vedi backlog_ux_FINALIZZATO_2026_09_25_sessione_3
// in claude/09c_python_pubblicazione.yaml, punto 2): la cancellazione non e'
// PIU' MAI bloccata, nemmeno con lotti "accettato" - il bottone e' sempre
// disponibile su qualsiasi stato. Al posto del vecchio blocco duro: un
// AVVISO NON BLOCCANTE (stesso pattern gia' in uso in
// avviso_gia_pubblicato_non_blocco) quando il batch tiene ancora una
// prenotazione reale - numeroLottiConPrenotazione (vedi
// contaLottiConPrenotazione in src/lib/prenotazione-batch.ts) arriva gia'
// calcolato dal chiamante, che ha gia' in mano batch+canale.
type PropsDialog = {
  batchId: number;
  canaleId: number;
  numeroLottiConPrenotazione?: number;
  numeroLottiConsegnati?: number;
  codiciConsegnati?: string[];
  avvisoRegistroPortale?: boolean;
  aperto: boolean;
  onAperto: (v: boolean) => void;
};

// Solo la finestra di conferma: serve sia al bottone "Elimina batch" sia alla voce
// "Elimina batch" del menu ⋯ della pagina batch.
export function EliminaBatchDialog({
  batchId,
  canaleId,
  numeroLottiConPrenotazione = 0,
  numeroLottiConsegnati = 0,
  codiciConsegnati = [],
  avvisoRegistroPortale = false,
  aperto,
  onAperto,
}: PropsDialog) {
  const [pending, startTransition] = useTransition();
  const setAperto = onAperto;

  return (
    <>
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eliminare questo batch?</DialogTitle>
            <DialogDescription>
              Il batch e tutti i suoi lotti verranno eliminati definitivamente.{" "}
              {numeroLottiConPrenotazione > 0 ? (
                <>
                  <strong>
                    {numeroLottiConPrenotazione} lott{numeroLottiConPrenotazione === 1 ? "o" : "i"}
                  </strong>{" "}
                  in questo batch tengono ancora una prenotazione reale — verranno liberati per altri
                  batch.
                </>
              ) : (
                "Se il batch era gia' confermato, la disponibilita' dei lotti torna libera per altri batch."
              )}
            </DialogDescription>
          </DialogHeader>
          {numeroLottiConsegnati > 0 && (
            <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
              {numeroLottiConsegnati === 1 ? "1 pezzo consegnato torna" : `${numeroLottiConsegnati} pezzi consegnati tornano`} al deposito di
              partenza{codiciConsegnati.length > 0 ? `: ${codiciConsegnati.join(", ")}` : ""}. I venduti li scarica poi l&apos;import FP/CV.
            </p>
          )}
          {avvisoRegistroPortale && (
            <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
              Attenzione: eliminare il batch non cambia il registro di cosa è caricato sul portale. Se i pezzi erano già online restano segnati
              come caricati.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAperto(false)} disabled={pending}>
              Annulla
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() => {
                const fd = new FormData();
                fd.set("batchId", String(batchId));
                fd.set("canaleId", String(canaleId));
                startTransition(() => {
                  eliminaBatchAction(fd);
                });
              }}
            >
              {pending ? "Elimino..." : "Elimina definitivamente"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EliminaBatchButton({ soloIcona = false, ...props }: Omit<PropsDialog, "aperto" | "onAperto"> & { soloIcona?: boolean }) {
  const [aperto, setAperto] = useState(false);
  return (
    <>
      {soloIcona ? (
        <Button type="button" variant="outline" size="icon" className="h-8 w-8" title="Elimina batch" aria-label="Elimina batch" onClick={() => setAperto(true)}>
          <Trash2 />
        </Button>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => setAperto(true)}>
          <Trash2 /> Elimina batch
        </Button>
      )}
      <EliminaBatchDialog {...props} aperto={aperto} onAperto={setAperto} />
    </>
  );
}
