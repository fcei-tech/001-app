"use server";

import { revalidatePath } from "next/cache";
import {
  anteprimaAutomatico,
  azzeraStatoLottiCatawiki,
  creaBatchAutomatici,
  getStrategiaCatawiki,
  salvaStrategiaCatawiki,
  type ModoAutomatico,
} from "@/db/catawiki-strategia-queries";
import { normalizzaStrategia, type StrategiaCatawiki } from "@/lib/catawiki-strategia";

export async function leggiStrategiaAction(): Promise<StrategiaCatawiki> {
  return getStrategiaCatawiki();
}

export async function salvaStrategiaAction(valori: StrategiaCatawiki) {
  await salvaStrategiaCatawiki(normalizzaStrategia(valori));
  return normalizzaStrategia(valori);
}

export async function anteprimaAutomaticoAction(modo: ModoAutomatico, quanti?: number) {
  return anteprimaAutomatico(modo, quanti);
}

export async function creaBatchAutomaticiAction(modo: ModoAutomatico, quanti?: number) {
  try {
    const r = await creaBatchAutomatici(modo, quanti);
    revalidatePath(`/pubblicazione/${r.canaleId}`);
    return { ok: true as const, creati: r.creati, canaleId: r.canaleId };
  } catch (e) {
    return { ok: false as const, errore: e instanceof Error ? e.message : "Errore" };
  }
}

export async function azzeraStatoLottiAction() {
  const n = await azzeraStatoLottiCatawiki();
  revalidatePath("/pubblicazione");
  revalidatePath("/");
  return { aggiornati: n };
}
