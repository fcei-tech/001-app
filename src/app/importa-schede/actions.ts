"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { impostazioniApp, movimentiMagazzino, sku, skuTag, tag } from "@/db/schema";
import { prossimoSkuLibero } from "@/db/codici-sku-queries";
import { leggiFileSchede, type SchedaTelefono } from "@/lib/schede-telefono";
import { somiglianzaTesti } from "@/lib/excel-import-plan";

export type StatoScheda = "nuova" | "gia_presente";
export type VoceAnteprimaScheda = { codice: string; stato: StatoScheda; skuEsistente?: string };

// Articoli gia' entrati: impronta (foto e testi) -> sku creato. Serve a non
// creare doppioni se lo stesso zip viene caricato due volte.
const CHIAVE_IMPORTATE = "schede_importate";

async function getImportate(): Promise<Record<string, string>> {
  const riga = await db.query.impostazioniApp.findFirst({ where: eq(impostazioniApp.chiave, CHIAVE_IMPORTATE) });
  return (riga?.valore as Record<string, string> | undefined) ?? {};
}

async function skuGiaImportato(importate: Record<string, string>, impronta: string | undefined): Promise<string | null> {
  const codice = impronta ? importate[impronta] : undefined;
  if (!codice) return null;
  // Se lo sku e' stato poi cancellato, l'articolo si puo' reimportare.
  return (await db.query.sku.findFirst({ where: eq(sku.skuCode, codice) })) ? codice : null;
}

// Passo 1: nessuna scrittura. impronte = codice scheda -> impronta.
export async function anteprimaSchede(
  json: string,
  impronte: Record<string, string>
): Promise<{ ok: true; voci: VoceAnteprimaScheda[] } | { ok: false; errore: string }> {
  try {
    const file = leggiFileSchede(JSON.parse(json));
    const importate = await getImportate();
    const voci: VoceAnteprimaScheda[] = [];
    for (const s of file.schede) {
      let gia = await skuGiaImportato(importate, impronte[s.codice]);
      // Zip vecchi, importati quando il codice del telefono era lo sku.
      if (!gia) {
        const e = await db.query.sku.findFirst({ where: eq(sku.skuCode, s.codice) });
        if (e && somiglianzaTesti(s.artista, e.artista) >= 0.5 && somiglianzaTesti(s.opera, e.opera) >= 0.5) gia = e.skuCode;
      }
      voci.push(gia ? { codice: s.codice, stato: "gia_presente", skuEsistente: gia } : { codice: s.codice, stato: "nuova" });
    }
    return { ok: true, voci };
  } catch (err) {
    return { ok: false, errore: err instanceof Error ? err.message : "Errore nella lettura delle schede." };
  }
}

function dec(v: string, decimali: number): string | null {
  const n = Number(v.replace(",", "."));
  return v.trim() !== "" && Number.isFinite(n) ? n.toFixed(decimali) : null;
}

// Passo 2, una scheda per volta: assegna il primo sku libero, crea lo sku e il
// carico. Lo sku resta "da riportare" nelle Righe per Excel.
export async function creaSkuDaScheda(
  json: string,
  codice: string,
  depositoId: number,
  tipoId: number,
  impronta: string,
  proprietarioId: number | null = null
): Promise<{ ok: boolean; errore?: string; skuId?: number; codice?: string; tagNonTrovati?: string[] }> {
  try {
    const file = leggiFileSchede(JSON.parse(json));
    const s: SchedaTelefono | undefined = file.schede.find((x) => x.codice === codice);
    if (!s) return { ok: false, errore: "Scheda non trovata." };

    // Proprietario scelto in anteprima; se manca, regola di sempre: FP = primo attivo azienda, CV = primo attivo soci.
    const proprietario = proprietarioId
      ? await db.query.proprietari.findFirst({ where: (p, { and, eq: e }) => and(e(p.id, proprietarioId), e(p.attivo, true)) })
      : await db.query.proprietari.findFirst({
          where: (p, { and, eq: e }) => and(e(p.tipo, s.proprieta === "FP" ? "azienda" : "soci"), e(p.attivo, true)),
          orderBy: (p, { asc }) => asc(p.id),
        });
    if (!proprietario) return { ok: false, errore: `Manca un proprietario attivo di tipo ${s.proprieta === "FP" ? "azienda" : "soci"}.` };

    const importate = await getImportate();
    const gia = await skuGiaImportato(importate, impronta);
    if (gia) return { ok: false, errore: `Gia' importato come ${gia}.` };
    const codiceFinale = await prossimoSkuLibero();

    const valori = {
      larghezza: dec(s.larghezza, 1),
      altezza: dec(s.altezza, 1),
      valoreCarico: s.proprieta === "FP" ? dec(s.costo, 2) : null,
      prezzoEbay: dec(s.prezzoEbay, 2),
      prezzoCatawiki: dec(s.prezzoCatawiki, 2),
      riservaCatawiki: dec(s.riservaCatawiki, 2),
      prezzoShopify: dec(s.prezzoShopify, 2),
      prezzoSubito: dec(s.prezzoSubito, 2),
      prezzoBidspirit: dec(s.prezzoBidspirit, 2),
      riservaBidspirit: dec(s.riservaBidspirit, 2),
    };
    const nomiTag = s.tag.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
    const tuttiITag = nomiTag.length ? await db.select({ id: tag.id, nome: tag.nome }).from(tag) : [];
    const tagNonTrovati: string[] = [];
    const skuId = await db.transaction(async (tx) => {
      const [n] = await tx
        .insert(sku)
        .values({
          skuCode: codiceFinale,
          artista: s.artista,
          opera: s.opera,
          ...valori,
          supporto: s.supporto || null,
          anno: s.anno || null,
          note: s.note || null,
          condizione: s.condizione as "A" | "A-" | "B+" | "B" | "B-" | "C",
          tipoId,
        })
        .returning();
      // Tag scritti sul telefono (separati da virgola): quelli che esistono già in BATCH vengono assegnati.
      for (const nome of nomiTag) {
        const trovato = tuttiITag.find((x) => x.nome.trim().toLowerCase() === nome.toLowerCase());
        if (trovato) await tx.insert(skuTag).values({ skuId: n.id, tagId: trovato.id }).onConflictDoNothing();
        else tagNonTrovati.push(nome);
      }
      await tx.insert(movimentiMagazzino).values({
        skuId: n.id,
        proprietarioId: proprietario.id,
        ubicazioneId: depositoId,
        causale: "carico",
        quantitaDelta: s.quantita,
        note: "Da BATCH Web",
      });
      const valore = { ...importate, [impronta]: codiceFinale };
      await tx
        .insert(impostazioniApp)
        .values({ chiave: CHIAVE_IMPORTATE, valore })
        .onConflictDoUpdate({ target: impostazioniApp.chiave, set: { valore, updatedAt: new Date() } });
      return n.id;
    });
    revalidatePath("/");
    return { ok: true, skuId, codice: codiceFinale, tagNonTrovati };
  } catch (err) {
    return { ok: false, errore: err instanceof Error ? err.message : "Errore nella creazione dello sku." };
  }
}
