"use server";

import { revalidatePath } from "next/cache";
import { riportaInDeposito } from "@/db/rimasti-fuori-queries";

export async function riportaInDepositoAction(formData: FormData) {
  const valore = formData.get("lottoId");
  const lottoId = valore === null ? null : Number(valore);
  if (lottoId !== null && !(lottoId > 0)) throw new Error("Riferimento non valido");
  await riportaInDeposito(lottoId);
  revalidatePath("/sistema/controllo-dati");
  revalidatePath("/");
}
