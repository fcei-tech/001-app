"use server";

import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { fotoSku } from "@/db/schema";

// Prima foto di uno sku (ordine piu' basso) per l'anteprima al passaggio del mouse. Solo lettura.
export async function primaFotoSkuAction(skuId: number): Promise<string | null> {
  if (!Number.isInteger(skuId)) return null;
  const [riga] = await db
    .select({ url: fotoSku.url })
    .from(fotoSku)
    .where(eq(fotoSku.skuId, skuId))
    .orderBy(asc(fotoSku.ordine), asc(fotoSku.id))
    .limit(1);
  return riga?.url ?? null;
}
