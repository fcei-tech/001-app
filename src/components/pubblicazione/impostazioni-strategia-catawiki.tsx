"use client";

// Impostazioni della strategia Catawiki (2026-12-17): tutti i numeri che guidano "Nuovo batch automatico".
// Cambiano solo le proposte future; i batch gia' fatti non si toccano.
import { useEffect, useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { leggiStrategiaAction, salvaStrategiaAction } from "@/app/pubblicazione/catawiki-auto-actions";
import { normalizzaStrategia, riepilogoStrategia, STRATEGIA_STANDARD, type StrategiaCatawiki } from "@/lib/catawiki-strategia";

type Campo = { chiave: keyof StrategiaCatawiki; etichetta: string; aiuto?: string; testo?: boolean };
const GRUPPI: { titolo: string; campi: Campo[] }[] = [
  {
    titolo: "Ritmo (adattiva)",
    campi: [
      { chiave: "frequenzaSettimane", etichetta: "Carico ogni (settimane)", aiuto: "Da 1 a 4." },
      { chiave: "partenzaSettimana", etichetta: "Lotti a settimana di partenza", aiuto: "Obiettivo: ogni invio riempie fino a questo numero × settimane, meno la coda." },
      { chiave: "tettoSkuSettimana", etichetta: "Tetto lotti a settimana", aiuto: "Senza riserva compresi. Non si supera mai." },
    ],
  },
  {
    titolo: "Fasce (adattiva)",
    campi: [
      { chiave: "quotaAltoValore", etichetta: "Alto valore per invio", aiuto: "Quanti lotti alto valore al massimo in ogni invio." },
      { chiave: "sogliaAltoValore", etichetta: "Alto valore da riserva (€)" },
      { chiave: "sogliaRiservaMedia", etichetta: "Fascia media da riserva (€)" },
      { chiave: "senzaRiservaSettimana", etichetta: "Senza riserva a settimana", aiuto: "Solo sku col tag indicato sotto." },
      { chiave: "senzaRiservaMax", etichetta: "Senza riserva: massimo a settimana" },
      { chiave: "provaSettimana", etichetta: "Corsia di prova a settimana", aiuto: "Solo sku col tag indicato sotto." },
    ],
  },
  {
    titolo: "Riposo e campioni",
    campi: [
      { chiave: "riposoGiorni", etichetta: "Riposo minimo fra due chiusure (giorni)", aiuto: "Non vale per i campioni." },
      { chiave: "giorniAllaChiusura", etichetta: "Giorni dall'invio alla chiusura", aiuto: "Stima per il riposo: circa 19 giorni." },
      { chiave: "campioniMaxLotti", etichetta: "Campioni: lotti in parallelo" },
      { chiave: "campioneMinVendite", etichetta: "Campione: vendite pagate minime" },
      { chiave: "campioneMedianaMin", etichetta: "Campione: prezzo mediano minimo (€)" },
    ],
  },
  {
    titolo: "Pezzi liberi minimi",
    campi: [
      { chiave: "liberiMinimiMassiva", etichetta: "Massiva", aiuto: "3 = entra lo sku con più di 2 pezzi liberi, anche se ha già un lotto in coda." },
      { chiave: "liberiMinimiAdattiva", etichetta: "Adattiva" },
    ],
  },
  {
    titolo: "Riserva, spedizione e tag",
    campi: [
      { chiave: "sogliaRiserva", etichetta: "Riserva minima (€)", aiuto: "Sotto questa riserva: riserva portata qui + spedizione gratuita." },
      { chiave: "spedizioneGratuita", etichetta: "Codice spedizione gratuita", testo: true },
      { chiave: "spedizioneStandard", etichetta: "Codice spedizione standard", testo: true },
      { chiave: "tagSenzaRiserva", etichetta: "Tag degli sku senza riserva", testo: true },
      { chiave: "tagProva", etichetta: "Tag degli sku della corsia di prova", testo: true },
    ],
  },
];
const CAMPI: Campo[] = GRUPPI.flatMap((g) => g.campi);

export function ImpostazioniStrategiaCatawiki({ aperto, onChiudi }: { aperto: boolean; onChiudi: () => void }) {
  const [valori, setValori] = useState<Record<string, string>>({});
  const [errore, setErrore] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!aperto) return;
    leggiStrategiaAction().then((s) => setValori(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, String(v)]))));
  }, [aperto]);

  // Riepilogo che si aggiorna mentre scrivi: solo conti sui numeri inseriti.
  const riepilogo = useMemo(() => {
    if (Object.keys(valori).length === 0) return null;
    return riepilogoStrategia(normalizzaStrategia(valori));
  }, [valori]);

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
        <div className="max-h-[60vh] space-y-5 overflow-y-auto pr-1">
          {GRUPPI.map((g) => (
            <div key={g.titolo} className="space-y-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{g.titolo}</p>
              {g.campi.map((c) => (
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
          ))}
        </div>
        {riepilogo && (
          <div className="space-y-1 rounded-md border bg-muted/30 px-3 py-2 text-sm">
            {riepilogo.map((r) => (
              <p key={r}>{r}</p>
            ))}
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
