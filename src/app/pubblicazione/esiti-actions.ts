"use server";

import { revalidatePath } from "next/cache";
import { leggiFileEsiti, type RigaEsito } from "@/lib/esiti-import";
import { anteprimaEsiti, applicaEsiti, chiudiVenduti, type RiepilogoEsiti, type RisultatoApplica } from "@/db/esiti-queries";

// Passo 1: legge il file e mostra il riepilogo. NON scrive nulla.
export async function leggiEsitiAction(
  formData: FormData
): Promise<
  | { ok: true; formato: "esiti" | "ordini"; righe: RigaEsito[]; scartate: number; riepilogo: RiepilogoEsiti }
  | { ok: false; errore: string }
> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, errore: "Scegli un file." };
  if (file.size > 20 * 1024 * 1024) return { ok: false, errore: "Il file e' troppo grande." };
  const lettura = leggiFileEsiti(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!lettura.ok) return lettura;
  if (lettura.righe.length === 0) return { ok: false, errore: "Nel file non c'e' nessuna riga utilizzabile." };
  // La "situazione attuale" libera cio' che non trova: accetta solo un file completo e leggibile.
  if (formData.get("situazione") === "1") {
    if (lettura.formato !== "esiti")
      return { ok: false, errore: "Questo e' l'export Ordini: usalo con \"Importa esiti\". Qui serve il file della coda." };
    if (lettura.scartate > 0)
      return { ok: false, errore: `Il file ha ${lettura.scartate} righe non leggibili: rifai il file della coda.` };
  }
  const riepilogo = await anteprimaEsiti(lettura.righe, {}, formData.get("situazione") === "1");
  return { ok: true, formato: lettura.formato, righe: lettura.righe, scartate: lettura.scartate, riepilogo };
}

// Ricalcola il riepilogo dopo che l'utente ha indicato qualche sku a mano.
export async function ricalcolaEsitiAction(righe: RigaEsito[], manuali: Record<string, string>, soloInAsta = false): Promise<RiepilogoEsiti> {
  return anteprimaEsiti(righe, manuali, soloInAsta);
}

// Passo 2: scrive. Solo le colonne esito dei lotti (e il batch "Importati dal portale"):
// il Magazzino non viene toccato.
export async function applicaEsitiAction(
  righe: RigaEsito[],
  manuali: Record<string, string>,
  soloInAsta: boolean
): Promise<{ ok: true; risultato: RisultatoApplica } | { ok: false; errore: string }> {
  try {
    const risultato = await applicaEsiti(righe, manuali, soloInAsta);
    revalidatePath("/pubblicazione");
    revalidatePath("/");
    return { ok: true, risultato };
  } catch (e) {
    return { ok: false, errore: e instanceof Error ? e.message : "Errore durante l'importazione." };
  }
}

// Chiude a mano uno o tutti i venduti ancora "da scaricare" dal Magazzino. Non tocca il Magazzino.
export async function chiudiVendutiAction(ids: number[] | "tutti"): Promise<{ chiusi: number }> {
  const chiusi = await chiudiVenduti(ids);
  revalidatePath("/pubblicazione");
  revalidatePath("/");
  return { chiusi };
}
