// Blocchi su un singolo portale ("Ritira da qui" o esclusioni importate).
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { bloccoSkuCanale, canali, sku, storicoPortale } from "@/db/schema";

export type SkuBloccatoPortali = { skuId: number; skuCode: string; opera: string; lucchetto: boolean; portali: string[] };

export async function getBlocchiPortale(): Promise<SkuBloccatoPortali[]> {
  const righe = await db
    .select({ skuId: sku.id, skuCode: sku.skuCode, opera: sku.opera, lucchetto: sku.bloccatoVendita, portale: canali.nome, motivo: bloccoSkuCanale.motivo })
    .from(bloccoSkuCanale)
    .innerJoin(sku, eq(sku.id, bloccoSkuCanale.skuId))
    .innerJoin(canali, eq(canali.id, bloccoSkuCanale.canaleId));
  const perSku = new Map<number, SkuBloccatoPortali>();
  for (const r of righe) {
    const x = perSku.get(r.skuId) ?? { skuId: r.skuId, skuCode: r.skuCode, opera: r.opera, lucchetto: r.lucchetto, portali: [] };
    x.portali.push(`${r.portale} (${r.motivo === "ritiro" ? "ritirato" : "escluso"})`);
    perSku.set(r.skuId, x);
  }
  return [...perSku.values()].map((x) => ({ ...x, portali: x.portali.sort() })).sort((a, b) => a.skuCode.localeCompare(b.skuCode));
}

// Toglie tutti i blocchi per portale di uno sku (si usa quando si apre il lucchetto).
export async function togliBlocchiPortale(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], skuId: number) {
  const tolti = await tx.delete(bloccoSkuCanale).where(eq(bloccoSkuCanale.skuId, skuId)).returning();
  if (tolti.length === 0) return;
  await tx.insert(storicoPortale).values(tolti.map((t) => ({ canaleId: t.canaleId, skuId, azione: "sbloccato", dettaglio: "lucchetto aperto" })));
}
