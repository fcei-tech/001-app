// Esaurimenti (2026-12-23): lotti in batch che impegnano piu' pezzi di quelli che ci sono a Magazzino.
// Si calcola sul momento (nessun dato salvato): dopo ogni aggiornamento FP/CV il risultato e' gia' aggiornato.
// Vale per tutti i canali esclusivi, con la stessa regola di "Impegnato" (vedi impegnatoSql in queries.ts).
// Per ogni sku con piu' lotti impegnati che pezzi in giacenza, si segnano i lotti CARICATI PER ULTIMI
// (id piu' alto), tanti quanti sono quelli in eccesso.
import { sql } from "drizzle-orm";
import { db } from "./index";
import { vendutoApertoSql } from "./queries";
import { batchLotti, batchPubblicazione, canali, movimentiMagazzino, sku } from "./schema";

export type EsaurimentiLotti = {
  // id dei batch_lotti da segnare
  lottiIds: Set<number>;
  // batchId -> quanti lotti da segnare dentro quel batch
  perBatch: Map<number, number>;
};

export async function getEsaurimenti(): Promise<EsaurimentiLotti> {
  const risultato = await db.execute(sql`
    select id, batch_id from (
      select
        bl.id as id,
        bl.batch_id as batch_id,
        row_number() over (partition by bl.sku_id order by bl.id desc) as posizione,
        count(*) over (partition by bl.sku_id) as impegnati,
        coalesce((select sum(ms.quantita_delta) from ${movimentiMagazzino} ms where ms.sku_id = bl.sku_id), 0) as giacenza
      from ${batchLotti} bl
      inner join ${batchPubblicazione} bp on bp.id = bl.batch_id
      inner join ${canali} c on c.id = bp.canale_id
      where bp.stato in ('confermato', 'pubblicato')
        and not exists (select 1 from ${sku} sd where sd.id = bl.sku_id and sd.sempre_disponibile)
        and c.esclusivo = true
        and (bl.esito is null or bl.esito = 'in_asta' or ${vendutoApertoSql()})
        and (
          (c.tipo = 'asta_fisica' and bl.stato_riga = 'accettato')
          or (c.tipo != 'asta_fisica' and bl.stato_riga = 'attivo')
        )
    ) t
    where impegnati > giacenza and posizione <= impegnati - giacenza
  `);
  const righe = (Array.isArray(risultato) ? risultato : (risultato as { rows: unknown[] }).rows) as { id: number | string; batch_id: number | string }[];
  const lottiIds = new Set<number>();
  const perBatch = new Map<number, number>();
  for (const r of righe) {
    lottiIds.add(Number(r.id));
    const b = Number(r.batch_id);
    perBatch.set(b, (perBatch.get(b) ?? 0) + 1);
  }
  return { lottiIds, perBatch };
}
