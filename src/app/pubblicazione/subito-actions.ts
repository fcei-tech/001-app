"use server";

import { revalidatePath } from "next/cache";
import { anteprimaElenco, applicaElenco, collegaAnnuncio, scollegaSku, type AnteprimaElenco } from "@/db/subito-queries";
import type { AnnuncioLetto } from "@/lib/subito-allinea";
import { applicaEsiti, generaPacchetto, riepilogoEsiti, type Pacchetto, type RiepilogoEsiti } from "@/db/subito-pacchetto-queries";
import type { Esito as EsitoSubito } from "@/lib/subito-pacchetto";

// Esito restituito, mai eccezioni (in produzione Next maschera il testo).
type Esito = { ok: boolean; errore?: string; riepilogo?: AnteprimaElenco };

function spiega(cosa: string, e: unknown): string {
  console.error(e);
  const x = e as { code?: string; cause?: { code?: string } };
  const codice = x?.cause?.code ?? x?.code;
  return `${cosa}. Controlla la connessione internet, aspetta un minuto e riprova.${codice ? ` (codice ${codice})` : ""}`;
}

async function prova(fn: () => Promise<Esito>): Promise<Esito> {
  try {
    return await fn();
  } catch (e) {
    return { ok: false, errore: spiega("Operazione non riuscita", e) };
  }
}

function aggiorna(canaleId: number) {
  revalidatePath(`/pubblicazione/${canaleId}`);
  revalidatePath("/pubblicazione");
  revalidatePath("/");
}

export async function anteprimaElencoAction(canaleId: number, annunci: AnnuncioLetto[]) {
  return prova(async () => ({ ok: true, riepilogo: await anteprimaElenco(canaleId, annunci) }));
}

export async function applicaElencoAction(canaleId: number, annunci: AnnuncioLetto[]) {
  return prova(async () => {
    const riepilogo = await applicaElenco(canaleId, annunci);
    aggiorna(canaleId);
    return { ok: true, riepilogo };
  });
}

export async function collegaAnnuncioAction(canaleId: number, idAnnuncio: string, codice: string | null) {
  return prova(async () => {
    const r = await collegaAnnuncio(canaleId, idAnnuncio, codice);
    if (r.ok) aggiorna(canaleId);
    return r;
  });
}

export async function scollegaSkuAction(canaleId: number, skuId: number) {
  return prova(async () => {
    const r = await scollegaSku(canaleId, skuId);
    if (r.ok) aggiorna(canaleId);
    return r;
  });
}

export async function generaPacchettoAction(canaleId: number, skuIds: number[]): Promise<{ ok: boolean; errore?: string; pacchetto?: Pacchetto }> {
  try {
    const pacchetto = await generaPacchetto(canaleId, skuIds);
    return pacchetto ? { ok: true, pacchetto } : { ok: false, errore: "Non c'è niente da fare tra le righe scelte." };
  } catch (e) {
    return { ok: false, errore: spiega("File per Claude non creato", e) };
  }
}

export async function riepilogoEsitiAction(esiti: EsitoSubito[]): Promise<{ ok: boolean; errore?: string; riepilogo?: RiepilogoEsiti }> {
  try {
    return { ok: true, riepilogo: await riepilogoEsiti(esiti) };
  } catch (e) {
    return { ok: false, errore: spiega("Risultato di Claude non letto", e) };
  }
}

export async function applicaEsitiAction(canaleId: number, esiti: EsitoSubito[]): Promise<{ ok: boolean; errore?: string }> {
  try {
    await applicaEsiti(canaleId, esiti);
    aggiorna(canaleId);
    return { ok: true };
  } catch (e) {
    return { ok: false, errore: spiega("Risultato non registrato", e) };
  }
}
