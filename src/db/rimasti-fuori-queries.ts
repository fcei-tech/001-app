// Pezzi consegnati a un'asta il cui lotto non esiste piu' (batch eliminato prima del
// 2026-12-30): risultano ancora nel deposito della casa d'aste. Si ricostruiscono dai
// movimenti di consegna e si riportano al deposito di partenza solo su richiesta.
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { batchLotti, movimentiMagazzino, sku, ubicazioni } from "@/db/schema";
import { pezziRimasti, type PezzoRimasto } from "@/lib/rimasti-fuori";

export type RigaRimasta = PezzoRimasto & { skuCode: string; opera: string; deposito: string };

const CAUSALI = ["consegna_asta_fisica", "annulla_consegna_asta_fisica", "rientro_asta_fisica"];

export async function getPezziRimastiFuori(): Promise<RigaRimasta[]> {
  const [movimenti, lotti] = await Promise.all([
    db.select().from(movimentiMagazzino),
    db.select({ id: batchLotti.id, skuId: batchLotti.skuId, dettagli: batchLotti.consegnaDettagli }).from(batchLotti),
  ]);
  const rimasti = pezziRimasti(
    movimenti.map((m) => ({ ...m, consegna: CAUSALI.includes(m.causale) })),
    lotti
  );
  if (rimasti.length === 0) return [];
  const [anagrafica, depositi] = await Promise.all([
    db.select({ id: sku.id, skuCode: sku.skuCode, opera: sku.opera }).from(sku).where(inArray(sku.id, rimasti.map((r) => r.skuId))),
    db.select({ id: ubicazioni.id, nome: ubicazioni.nome }).from(ubicazioni),
  ]);
  return rimasti
    .map((r) => {
      const s = anagrafica.find((a) => a.id === r.skuId);
      return { ...r, skuCode: s?.skuCode ?? "?", opera: s?.opera ?? "", deposito: depositi.find((d) => d.id === r.destinazioneId)?.nome ?? "?" };
    })
    .sort((a, b) => a.skuCode.localeCompare(b.skuCode));
}

export async function riportaInDeposito(lottoId: number | null) {
  const rimasti = (await getPezziRimastiFuori()).filter((r) => lottoId === null || r.lottoId === lottoId);
  if (rimasti.length === 0) return;
  await db.insert(movimentiMagazzino).values(
    rimasti.flatMap((r) => {
      const comune = { skuId: r.skuId, proprietarioId: r.proprietarioId, causale: "rientro_asta_fisica", note: `Rientro lotto batch #${r.lottoId}` };
      return [
        { ...comune, ubicazioneId: r.destinazioneId, quantitaDelta: -r.quantita },
        { ...comune, ubicazioneId: r.origineId, quantitaDelta: r.quantita },
      ];
    })
  );
}
