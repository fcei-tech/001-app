"use server";

import { estraiRigheGrezze } from "@/lib/excel-import";
import { calcolaAnteprima, eseguiImport, type AnteprimaImport, type DecisioniImport } from "@/lib/excel-import-plan";
import { db } from "@/db";
import { impostazioniApp } from "@/db/schema";
import { CHIAVE_ULTIMO_IMPORT_FPCV } from "@/db/queries";
import { getVendutiDaChiudere } from "@/db/esiti-queries";
import { scriviCodiciInExcel } from "@/lib/excel-scrivi-sku";

export type RisultatoAnteprima =
  | { ok: true; anteprima: AnteprimaImport; erroriRighe: string[] }
  | { ok: false; errore: string };

export type FileCodici = { nome: string; base64: string; righe: number };

async function leggiFileDaFormData(formData: FormData): Promise<Buffer> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    throw new Error("Nessun file selezionato.");
  }
  const arrayBuffer = await file.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

// Step 1: calcola l'anteprima (nessuna scrittura). Chiamata dalla pagina
// quando l'utente carica il file e prima di qualsiasi conferma.
export async function anteprimaImportExcel(formData: FormData): Promise<RisultatoAnteprima> {
  try {
    const buffer = await leggiFileDaFormData(formData);
    const { righe, errori, senzaCodice } = estraiRigheGrezze(buffer);
    if (righe.length === 0 && errori.length === 0 && senzaCodice.length === 0) {
      return { ok: false, errore: "Nessuna riga valida trovata nei fogli STOCK FP / STOCK FOGLI CV." };
    }
    const anteprima = await calcolaAnteprima(righe, undefined, senzaCodice);
    const erroriRighe = errori.map(
      (e) => `Foglio ${e.foglio === "FP" ? "STOCK FP" : "STOCK FOGLI CV"}, riga ${e.numeroRiga}${e.skuCode ? ` (${e.skuCode})` : ""}: ${e.motivo}`
    );
    return { ok: true, anteprima, erroriRighe };
  } catch (err) {
    return { ok: false, errore: err instanceof Error ? err.message : "Errore imprevisto durante la lettura del file." };
  }
}

// Step 2: ricalcola l'anteprima a fresco dallo stesso file (evita di fidarsi
// di uno stato client stantio) e scrive in database. Chiamata SOLO dopo il
// click esplicito di conferma dell'utente sulla pagina di anteprima.
export async function confermaImportExcel(
  formData: FormData
): Promise<
  | { ok: true; skuCreati: number; movimentiCreati: number; skuAggiornati: number; rinominati: { vecchio: string; nuovo: string }[]; vendutiLiberati: number; fileCodici: FileCodici | null; erroreFile: string | null }
  | { ok: false; errore: string }
> {
  try {
    const buffer = await leggiFileDaFormData(formData);
    const { righe, senzaCodice } = estraiRigheGrezze(buffer);
    let decisioni: DecisioniImport = { codici: {}, campi: {} };
    const grezze = formData.get("decisioni");
    if (typeof grezze === "string" && grezze) {
      const p = JSON.parse(grezze) as Partial<DecisioniImport>;
      decisioni = { codici: p.codici ?? {}, campi: p.campi ?? {}, righe: p.righe ?? {} };
    }
    const anteprima = await calcolaAnteprima(righe, decisioni, senzaCodice);
    const apertiPrima = (await getVendutiDaChiudere()).length;
    const risultato = await eseguiImport(anteprima);
    // Un aggiornamento di FP/CV libera i venduti di Catawiki rimasti "occupati" (vedi vendutoApertoSql).
    const ora = new Date();
    await db
      .insert(impostazioniApp)
      .values({ chiave: CHIAVE_ULTIMO_IMPORT_FPCV, valore: { at: ora.toISOString() } })
      .onConflictDoUpdate({ target: impostazioniApp.chiave, set: { valore: { at: ora.toISOString() }, updatedAt: ora } });
    const apertiDopo = (await getVendutiDaChiudere()).length;
    // Il file con i codici si prepara DOPO la scrittura: se fallisce, l'import resta valido.
    let fileCodici: FileCodici | null = null;
    let erroreFile: string | null = null;
    const codici = anteprima.senzaCodice.flatMap((a) =>
      a.skuCode ? [{ foglio: a.foglio === "FP" ? "STOCK FP" : "STOCK FOGLI CV", riga: a.numeroRiga, skuCode: a.skuCode }] : []
    );
    if (codici.length > 0) {
      try {
        const nomeOrigine = (formData.get("file") as File).name.replace(/\.xlsx$/i, "");
        fileCodici = {
          nome: `${nomeOrigine} con codici.xlsx`,
          base64: scriviCodiciInExcel(buffer, codici).toString("base64"),
          righe: codici.length,
        };
      } catch (err) {
        erroreFile = err instanceof Error ? err.message : "File non preparato.";
      }
    }
    return { ok: true, ...risultato, vendutiLiberati: Math.max(0, apertiPrima - apertiDopo), fileCodici, erroreFile };
  } catch (err) {
    return { ok: false, errore: err instanceof Error ? err.message : "Errore imprevisto durante la scrittura in database." };
  }
}
