// "Foto perse" (2026-12-30): foto registrate su uno sku il cui file non esiste piu' su Shopify.
// Il risultato dell'ultimo controllo sta in impostazioni_app (nessuna modifica al database).
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { fotoSku, impostazioniApp } from "@/db/schema";

const CHIAVE = "foto_perse";

export type ControlloFoto = { at: string; ids: number[] };

export async function getUltimoControlloFoto(): Promise<ControlloFoto | null> {
  const riga = await db.query.impostazioniApp.findFirst({ where: eq(impostazioniApp.chiave, CHIAVE) });
  return (riga?.valore as ControlloFoto | undefined) ?? null;
}

export async function salvaControlloFoto(valore: ControlloFoto) {
  await db
    .insert(impostazioniApp)
    .values({ chiave: CHIAVE, valore })
    .onConflictDoUpdate({ target: impostazioniApp.chiave, set: { valore, updatedAt: new Date() } });
}

// Sku con almeno una foto persa. Le foto tolte dalla scheda spariscono da sole dall'elenco.
export async function getSkuConFotoPerse(controllo: ControlloFoto | null): Promise<Set<number>> {
  if (!controllo?.ids.length) return new Set();
  const righe = await db.select({ skuId: fotoSku.skuId }).from(fotoSku).where(inArray(fotoSku.id, controllo.ids));
  return new Set(righe.map((r) => r.skuId));
}
