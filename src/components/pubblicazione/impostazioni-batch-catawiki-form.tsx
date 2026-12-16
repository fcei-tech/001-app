"use client";

// Form "Impostazioni batch" (livello 2 del modello a 3 livelli, SOLO
// Catawiki - vedi ImpostazioniBatchCatawiki in src/lib/catawiki-resolver.ts):
// codice di spedizione, riserva attiva si/no per tutto il batch, i due
// modificatori (%prezzo/€riserva) e il messaggio esperto. Un solo bottone
// Salva per l'intero form (a differenza delle celle Prezzo/Riserva/
// Condizione per lotto, che salvano da sole) - queste impostazioni si
// applicano insieme a TUTTO il batch, ha senso rivederle come blocco prima
// di salvare, non campo per campo.
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { aggiornaImpostazioniBatchCatawikiAction } from "@/app/pubblicazione/actions";
import type { ImpostazioniBatchCatawiki } from "@/lib/catawiki-resolver";

export function ImpostazioniBatchCatawikiForm({
  batchId,
  canaleId,
  valoreIniziale,
  disabilitato,
  variante = "catawiki",
}: {
  batchId: number;
  canaleId: number;
  valoreIniziale: ImpostazioniBatchCatawiki;
  disabilitato: boolean;
  // Bidspirit: niente codice di spedizione, riserva sempre attiva, niente messaggio a Expert.
  variante?: "catawiki" | "bidspirit";
}) {
  const bidspirit = variante === "bidspirit";
  const [profiloSpedizione, setProfiloSpedizione] = useState(valoreIniziale.profiloSpedizione);
  const [riservaAttiva, setRiservaAttiva] = useState(valoreIniziale.riservaAttiva);
  const [modPrezzo, setModPrezzo] = useState(String(valoreIniziale.modificatorePrezzoPercentuale));
  const [modRiserva, setModRiserva] = useState(String(valoreIniziale.modificatoreRiservaEur));
  const [modRiservaPerc, setModRiservaPerc] = useState(String(valoreIniziale.modificatoreRiservaPercentuale ?? 0));
  const [unita, setUnita] = useState<"eur" | "percento">(valoreIniziale.modificatoreRiservaUnita ?? "eur");
  const [messaggio, setMessaggio] = useState(valoreIniziale.messaggioEsperto);
  const [riservaMinimaAttiva, setRiservaMinimaAttiva] = useState(valoreIniziale.riservaMinimaAttiva === true);
  const [riservaMinimaValore, setRiservaMinimaValore] = useState(String(valoreIniziale.riservaMinimaValore ?? 100));
  const [pending, startTransition] = useTransition();
  const [salvato, setSalvato] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);

  function salva() {
    setErrore(null);
    const fd = new FormData();
    fd.set("batchId", String(batchId));
    fd.set("canaleId", String(canaleId));
    fd.set("profiloSpedizione", profiloSpedizione);
    if (riservaAttiva) fd.set("riservaAttiva", "on");
    fd.set("modificatorePrezzoPercentuale", modPrezzo);
    fd.set("modificatoreRiservaEur", modRiserva);
    fd.set("modificatoreRiservaPercentuale", modRiservaPerc);
    fd.set("modificatoreRiservaUnita", unita);
    fd.set("messaggioEsperto", messaggio);
    if (riservaMinimaAttiva) fd.set("riservaMinimaAttiva", "on");
    fd.set("riservaMinimaValore", riservaMinimaValore);
    startTransition(async () => {
      try {
        await aggiornaImpostazioniBatchCatawikiAction(fd);
        setSalvato(true);
        setTimeout(() => setSalvato(false), 1500);
      } catch (e) {
        setErrore(e instanceof Error ? e.message : "Errore sconosciuto");
      }
    });
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {!bidspirit && (
      <div className="space-y-1.5">
        <Label htmlFor="codice-spedizione">Codice di spedizione (obbligatorio)</Label>
        <Input
          id="codice-spedizione"
          value={profiloSpedizione}
          onChange={(e) => setProfiloSpedizione(e.target.value)}
          disabled={disabilitato}
          inputMode="numeric"
          required
          aria-invalid={!profiloSpedizione.trim()}
          className={!profiloSpedizione.trim() && !disabilitato ? "border-destructive" : undefined}
        />
        {!profiloSpedizione.trim() && !disabilitato && (
          <p className="text-xs text-destructive">Scrivilo e salva: senza il codice il file non si genera.</p>
        )}
      </div>
      )}

      {!bidspirit && (
      <div className="flex items-end pb-1.5">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={riservaAttiva} onCheckedChange={(v) => setRiservaAttiva(v === true)} disabled={disabilitato} />
          Riserva attiva su tutto il batch
        </label>
      </div>
      )}

      {!bidspirit && (
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={riservaMinimaAttiva} onCheckedChange={(v) => setRiservaMinimaAttiva(v === true)} disabled={disabilitato} />
          Riserva minima
        </label>
        <Input
          value={riservaMinimaValore}
          onChange={(e) => setRiservaMinimaValore(e.target.value.replace(/\D/g, ""))}
          inputMode="numeric"
          disabled={disabilitato || !riservaMinimaAttiva}
          aria-label="Riserva minima in euro"
          className="h-8 w-24"
        />
        <span className="text-xs text-muted-foreground">€. Le riserve più basse nel file salgono a questo valore; una riserva vuota resta vuota.</span>
      </div>
      )}

      <div className="space-y-1.5">
        <Label>Modificatore prezzo (%)</Label>
        <Input
          value={modPrezzo}
          onChange={(e) => setModPrezzo(e.target.value)}
          inputMode="decimal"
          disabled={disabilitato}
          placeholder="0"
        />
      </div>

      <div className="space-y-1.5">
        <Label>Modificatore riserva ({unita === "percento" ? "%" : "€"})</Label>
        <div className="flex gap-2">
          <Input
            value={unita === "percento" ? modRiservaPerc : modRiserva}
            onChange={(e) => (unita === "percento" ? setModRiservaPerc(e.target.value) : setModRiserva(e.target.value))}
            inputMode="decimal"
            disabled={disabilitato}
            placeholder="0"
          />
          {/* Selettore € | % (Release 12): la percentuale e' sulla riserva finale, arrotondata all'euro intero. */}
          <div className="flex shrink-0 overflow-hidden rounded-md border text-sm" role="group" aria-label="Unita del modificatore riserva">
            {(["eur", "percento"] as const).map((u) => (
              <button
                key={u}
                type="button"
                disabled={disabilitato}
                onClick={() => setUnita(u)}
                className={`px-3 ${unita === u ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"}`}
              >
                {u === "eur" ? "€" : "%"}
              </button>
            ))}
          </div>
        </div>
        {unita === "percento" && (
          <p className="text-xs text-muted-foreground">Sulla riserva finale (lotto, sku o automatica), arrotondata all&apos;euro intero.</p>
        )}
      </div>

      {!bidspirit && (
      <div className="space-y-1.5 sm:col-span-2">
        <Label>Messaggio a Expert (opzionale)</Label>
        <Input
          value={messaggio}
          onChange={(e) => setMessaggio(e.target.value)}
          disabled={disabilitato}
          placeholder="facoltativo"
        />
      </div>
      )}

      {!disabilitato && (
        <div className="sticky bottom-0 z-20 -mx-6 -mb-6 flex items-center gap-3 border-t bg-card/95 px-6 py-3 backdrop-blur sm:col-span-2">
          <Button type="button" onClick={salva} disabled={pending}>
            {pending ? "Salvo…" : "Salva impostazioni"}
          </Button>
          {salvato && <span className="text-xs text-success">Salvato</span>}
          {errore && <span className="text-xs text-destructive">{errore}</span>}
        </div>
      )}
    </div>
  );
}
