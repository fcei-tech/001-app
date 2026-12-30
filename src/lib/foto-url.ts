// Copia ridotta di una foto dal CDN Shopify (2026-12-30): per vederla in BATCH non serve
// l'originale (anche 4000x5400). Solo visualizzazione: gli indirizzi salvati e i file per i
// portali restano quelli originali.
export function fotoRidotta(url: string, larghezza: number): string {
  try {
    const u = new URL(url);
    if (u.hostname !== "cdn.shopify.com") return url;
    u.searchParams.set("width", String(larghezza));
    return u.toString();
  } catch {
    return url;
  }
}

// Percorso del file senza parametri (?v=, ?width=): serve per confrontare due indirizzi.
export function percorsoFoto(url: string): string {
  return url.split("?")[0];
}
