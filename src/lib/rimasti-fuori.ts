// Logica pura: quali consegne sono rimaste senza lotto. Mai piu' dei pezzi che risultano
// davvero in quel deposito (uno "Sposta" fatto a mano li toglie dall'elenco), meno quelli
// consegnati con lotti ancora esistenti.
type Movimento = {
  skuId: number;
  proprietarioId: number;
  ubicazioneId: number;
  quantitaDelta: number;
  note: string | null;
  consegna: boolean;
};
type Lotto = { id: number; skuId: number; dettagli: unknown };
type Dettagli = { proprietarioId: number; ubicazioneDestinazioneId: number; quantita: number };

export type PezzoRimasto = {
  lottoId: number;
  skuId: number;
  proprietarioId: number;
  origineId: number;
  destinazioneId: number;
  quantita: number;
};

const chiave = (skuId: number, proprietarioId: number, ubicazioneId: number) => `${skuId}:${proprietarioId}:${ubicazioneId}`;

export function pezziRimasti(movimenti: Movimento[], lotti: Lotto[]): PezzoRimasto[] {
  const esistenti = new Set(lotti.map((l) => l.id));
  const disponibile = new Map<string, number>();
  const somma = (k: string, n: number) => disponibile.set(k, (disponibile.get(k) ?? 0) + n);
  for (const m of movimenti) somma(chiave(m.skuId, m.proprietarioId, m.ubicazioneId), m.quantitaDelta);
  for (const l of lotti) {
    const d = l.dettagli as Dettagli | null;
    if (d) somma(chiave(l.skuId, d.proprietarioId, d.ubicazioneDestinazioneId), -d.quantita);
  }

  // Saldo dei movimenti di consegna per ogni lotto sparito: positivo = dove sta, negativo = da dove veniva.
  const perLotto = new Map<string, { lottoId: number; skuId: number; proprietarioId: number; saldi: Map<number, number> }>();
  for (const m of movimenti) {
    const trovato = m.consegna ? /lotto batch #(\d+)$/.exec(m.note ?? "") : null;
    if (!trovato) continue;
    const lottoId = Number(trovato[1]);
    if (esistenti.has(lottoId)) continue;
    const k = `${lottoId}:${m.skuId}:${m.proprietarioId}`;
    const g = perLotto.get(k) ?? { lottoId, skuId: m.skuId, proprietarioId: m.proprietarioId, saldi: new Map<number, number>() };
    g.saldi.set(m.ubicazioneId, (g.saldi.get(m.ubicazioneId) ?? 0) + m.quantitaDelta);
    perLotto.set(k, g);
  }

  const out: PezzoRimasto[] = [];
  for (const g of [...perLotto.values()].sort((a, b) => b.lottoId - a.lottoId)) {
    const origine = [...g.saldi].find(([, n]) => n < 0)?.[0];
    for (const [destinazioneId, n] of g.saldi) {
      if (n <= 0 || origine === undefined) continue;
      const k = chiave(g.skuId, g.proprietarioId, destinazioneId);
      const quantita = Math.min(n, disponibile.get(k) ?? 0);
      if (quantita <= 0) continue;
      somma(k, -quantita);
      out.push({ lottoId: g.lottoId, skuId: g.skuId, proprietarioId: g.proprietarioId, origineId: origine, destinazioneId, quantita });
    }
  }
  return out;
}
