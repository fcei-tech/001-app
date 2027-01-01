"use server";

import { revalidatePath } from "next/cache";
import {
  assegnaTag,
  creaTag,
  eliminaTag,
  impostaTagDiSku,
  getTagBrevi,
  getTagIdsDiSku,
  suggerisciTagIdsPerArtista,
  impostaTipoTag,
  impostaVaiSuShopify,
  rinominaTag,
  togliTag,
} from "@/db/tag-queries";
import { suggerisciDaTesto } from "@/lib/famiglie-suggerimenti";

type Esito = { ok: boolean; errore?: string; messaggio?: string };

function ricarica() {
  revalidatePath("/archivi/tag");
  revalidatePath("/");
  revalidatePath("/pubblicazione", "layout");
}

function errore(e: unknown): Esito {
  return { ok: false, errore: `Non riuscito: ${e instanceof Error ? e.message : "errore"}` };
}

export async function creaTagAction(nome: string, tipo: string): Promise<Esito> {
  try {
    const r = await creaTag(nome, tipo);
    if (!r.ok) return { ok: false, errore: r.errore };
    ricarica();
    return { ok: true };
  } catch (e) {
    return errore(e);
  }
}

export async function rinominaTagAction(id: number, nome: string): Promise<Esito> {
  try {
    const r = await rinominaTag(id, nome);
    if (!r.ok) return { ok: false, errore: r.errore };
    ricarica();
    return { ok: true };
  } catch (e) {
    return errore(e);
  }
}

export async function impostaTipoTagAction(id: number, tipo: string): Promise<Esito> {
  try {
    await impostaTipoTag(id, tipo);
    ricarica();
    return { ok: true };
  } catch (e) {
    return errore(e);
  }
}

export async function impostaVaiSuShopifyAction(id: number, valore: boolean): Promise<Esito> {
  try {
    await impostaVaiSuShopify(id, valore);
    ricarica();
    return { ok: true };
  } catch (e) {
    return errore(e);
  }
}

export async function eliminaTagAction(id: number): Promise<Esito> {
  try {
    const n = await eliminaTag(id);
    ricarica();
    return { ok: true, messaggio: n ? `Tag eliminato e tolto da ${n} sku.` : "Tag eliminato." };
  } catch (e) {
    return errore(e);
  }
}

// Assegnazione in blocco (Magazzino): aggiunge i tag a tutti gli sku scelti.
export async function assegnaTagAction(skuIds: number[], tagIds: number[]): Promise<Esito> {
  try {
    if (!skuIds.length) return { ok: false, errore: "Nessuno sku selezionato." };
    if (!tagIds.length) return { ok: false, errore: "Scegli almeno un tag." };
    const r = await assegnaTag(skuIds, tagIds);
    ricarica();
    return {
      ok: true,
      messaggio: r.nuoveAssegnazioni
        ? `Tag aggiunti: ${r.nuoveAssegnazioni} assegnazioni su ${r.sku} sku.`
        : "Gli sku scelti avevano gia' questi tag.",
    };
  } catch (e) {
    return errore(e);
  }
}

export async function togliTagAction(skuIds: number[], tagIds: number[]): Promise<Esito> {
  try {
    if (!skuIds.length) return { ok: false, errore: "Nessuno sku selezionato." };
    if (!tagIds.length) return { ok: false, errore: "Scegli almeno un tag." };
    const r = await togliTag(skuIds, tagIds);
    ricarica();
    return { ok: true, messaggio: r.tolte ? `Tag tolti: ${r.tolte} assegnazioni.` : "Gli sku scelti non avevano questi tag." };
  } catch (e) {
    return errore(e);
  }
}

// Scheda sku: salva l'elenco completo dei tag dello sku.
export async function impostaTagSkuAction(skuId: number, tagIds: number[]): Promise<Esito> {
  try {
    await impostaTagDiSku(skuId, tagIds);
    ricarica();
    revalidatePath(`/magazzino/${skuId}`);
    return { ok: true };
  } catch (e) {
    return errore(e);
  }
}

// Cella Tag del Magazzino: tag gia' assegnati allo sku e tag suggeriti (dalle parole di artista e
// titolo, poi dagli altri sku dello stesso artista). I suggeriti non si applicano mai da soli.
export async function leggiTagCellaAction(skuId: number, artista: string, opera: string): Promise<{ scelti: number[]; suggeriti: number[] }> {
  const [scelti, tutti, perArtista] = await Promise.all([getTagIdsDiSku(skuId), getTagBrevi(), suggerisciTagIdsPerArtista(artista)]);
  const daTesto = suggerisciDaTesto(artista, opera)
    .map((nome) => tutti.find((t) => t.tipo === "soggetto" && t.nome.toLowerCase() === nome.toLowerCase())?.id)
    .filter((id): id is number => id !== undefined);
  return { scelti, suggeriti: [...new Set([...daTesto, ...perArtista])] };
}
