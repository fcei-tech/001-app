// Regole degli sku "Sempre disponibile" (2026-12-30), es. i telati fatti su richiesta. Nessun database.
// Stesse logiche degli altri sku, ma la quantita' a Magazzino non si guarda.

// Pezzi pubblicati sui portali non d'asta (Subito resta 1: ha la quantita' fissa del canale).
export const PEZZI_SEMPRE_DISPONIBILE = 3;

// Libero nelle aste: un lotto alla volta. Finche' sta in un batch e' occupato, poi torna selezionabile.
export function liberoPerLotti(r: { quantitaDisponibile: number; impegnato: number; sempreDisponibile: boolean }): number {
  if (r.sempreDisponibile) return r.impegnato > 0 ? 0 : 1;
  return r.quantitaDisponibile - r.impegnato;
}
