// Ricorda l'ultima vista del Magazzino (ricerca, filtri, ordine) per tornarci dalla scheda sku (2026-12-23).
// Solo per questa sessione dell'app (sessionStorage): niente dati salvati sul disco.
const CHIAVE = "magazzino_ultima_vista";

export function salvaUltimaVistaMagazzino(ricerca: string) {
  try {
    sessionStorage.setItem(CHIAVE, ricerca);
  } catch {
    // niente: si torna al Magazzino senza filtri
  }
}

export function ultimaVistaMagazzino(): string {
  try {
    const v = sessionStorage.getItem(CHIAVE) ?? "";
    return v.startsWith("?") ? `/${v}` : "/";
  } catch {
    return "/";
  }
}
