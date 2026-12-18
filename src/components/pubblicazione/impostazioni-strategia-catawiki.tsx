"use client";

// Impostazioni della strategia Catawiki (2026-12-17): tutti i numeri che guidano "Nuovo batch automatico".
// Cambiano solo le proposte future; i batch gia' fatti non si toccano.
import { useEffect, useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { anteprimaAutomaticoAction, leggiStrategiaAction, salvaStrategiaAction } from "@/app/pubblicazione/catawiki-auto-actions";
import { normalizzaStrategia, riepilogoStrategia, STRATEGIA_STANDARD, type StrategiaCatawiki } from "@/lib/catawiki-strategia";

const CAMPI: { chiave: keyof StrategiaCatawiki; etichetta: string; aiuto: string; testo?: boolean }[] = [
  { chiave: "frequenzaSettimane", etichetta: "Carico ogni (settimane)", aiuto: "Da 1 a 4." },
  { chiave: "tettoSkuSettimana", etichetta: "Massimo sku a settimana", aiuto: "Tetto: il carico non lo supera mai." },
  { chiave: "finestraSettimane", etichetta: "Durata finestra di vendita (settimane)", aiuto: "Trascorsa, lo sku invenduto torna libero." },
  { chiave: "sogliaRiserva", etichetta: "Riserva minima (€)", aiuto: "Sotto questa riserva: riserva portata qui + spedizione gratuita." },
  { chiave: "spedizioneGratuita", etichetta: "Codice spedizione gratuita", aiuto: "", testo: true },
  { chiave: "spedizioneStandard", etichetta: "Codice spedizione standard", aiuto: "", testo: true },
];

export function ImpostazioniStrategiaCatawiki({ aperto, onChiudi }: { aperto: boolean; onChiudi: () => void }) {
  const [valori, setValori] = useState<Record<string, string>>({});
  const [errore, setErrore] = useState<string | null>(null);
  const [liberi, setLiberi] = useState<number | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!aperto) return;
    leggiStrategiaAction().then((s) => setValori(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, String(v)]))));
    anteprimaAutomaticoAction().then((a) => setLiberi(a.liberi));
  }, [aperto]);

  // Riepilogo che si aggiorna mentre scrivi, sugli sku liberi e completi di oggi.
  const riepilogo = useMemo(() => {
    if (liberi === null || Object.keys(valori).length === 0) return null;
    return riepilogoStrategia(liberi, normalizzaStrategia(valori));
  }, [liberi, valori]);

  function salva() {
    setErrore(null);
    const s = { ...STRATEGIA_STANDARD } as Record<string, string | number>;
    for (const c of CAMPI) {
      const v = (valori[c.chiave] ?? "").trim();
      if (v === "") {
        setErrore(`Manca: ${c.etichetta}`);
        return;
      }
      if (c.testo) s[c.chiave] = v;
      else {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0) {
          setErrore(`Numero non valido: ${c.etichetta}`);
          return;
        }
        s[c.chiave] = n;
      }
    }
    start(async () => {
      await salvaStrategiaAction(s as unknown as StrategiaCatawiki);
      onChiudi();
    });
  }

  return (
    <Dialog open={aperto} onOpenChange={(o) => (!o ? onChiudi() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Impostazioni strategia Catawiki</DialogTitle>
          <DialogDescription>Valgono dalla prossima proposta. I batch già fatti non cambiano.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {CAMPI.map((c) => (
            <div key={c.chiave} className="space-y-1">
              <label htmlFor={`str-${c.chiave}`} className="text-sm font-medium">
                {c.etichetta}
              </label>
              <Input
                id={`str-${c.chiave}`}
                type={c.testo ? "text" : "number"}
                value={valori[c.chiave] ?? ""}
                onChange={(e) => setValori((p) => ({ ...p, [c.chiave]: e.target.value }))}
              />
              {c.aiuto && <p className="text-xs text-muted-foreground">{c.aiuto}</p>}
            </div>
          ))}
        </div>
        {riepilogo && liberi !== null && (
          <div className="space-y-1 rounded-md border bg-muted/30 px-3 py-2 text-sm">
            {riepilogo.carico === 0 ? (
              <p>Oggi non ci sono sku liberi e completi.</p>
            ) : (
              <>
                <p>
                  Con i tuoi {liberi} sku liberi, ogni carico è di <span className="font-medium">{riepilogo.carico}</span> sku.
                </p>
                <p className="text-muted-foreground">
                  Uno sku ricompare dopo circa {riepilogo.settimaneRitorno} settimane.
                </p>
                {riepilogo.consigli.map((c) => (
                  <p key={c} className="text-muted-foreground">
                    {c}
                  </p>
                ))}
              </>
            )}
          </div>
        )}
        {errore && <p className="text-sm text-destructive">{errore}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onChiudi} disabled={pending}>
            Annulla
          </Button>
          <Button type="button" onClick={salva} disabled={pending}>
            {pending ? "Salvo…" : "Salva"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
