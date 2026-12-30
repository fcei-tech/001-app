import { percorsoFoto } from "@/lib/foto-url";

// Quali foto salvate non sono piu' tra i file di Shopify. null = risultato non credibile
// (elenco vuoto, o piu' di meta' delle foto "perse"): meglio non segnalare niente.
export function trovaFotoPerse(foto: { id: number; url: string }[], suShopify: string[]): number[] | null {
  const presenti = new Set(suShopify.map(percorsoFoto));
  const daControllare = foto.filter((f) => f.url.startsWith("https://cdn.shopify.com/s/files/"));
  if (daControllare.length === 0) return [];
  if (presenti.size === 0) return null;
  const perse = daControllare.filter((f) => !presenti.has(percorsoFoto(f.url))).map((f) => f.id);
  if (perse.length > 20 && perse.length > daControllare.length / 2) return null;
  return perse;
}
