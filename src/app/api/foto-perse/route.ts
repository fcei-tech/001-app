import { db } from "@/db";
import { fotoSku } from "@/db/schema";
import { getUltimoControlloFoto, salvaControlloFoto } from "@/db/foto-perse-queries";
import { elencoFotoShopify } from "@/lib/shopify";
import { trovaFotoPerse } from "@/lib/foto-perse";

const giorno = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });

// Indirizzo interno e non un'azione server: le azioni si eseguono una alla volta, e il
// controllo (che puo' durare un po') bloccherebbe anteprime e salvataggi.
// Controllo automatico, al massimo una volta al giorno. Se Shopify non risponde non salva
// niente (nessun falso allarme) e si riprova alla prossima apertura.
async function controlla(): Promise<"fatto" | "gia_fatto" | "non_riuscito"> {
  try {
    const ultimo = await getUltimoControlloFoto();
    if (ultimo && giorno(new Date(ultimo.at)) === giorno(new Date())) return "gia_fatto";
    // Prima il database, poi Shopify: una foto caricata nel frattempo non risulta persa.
    const foto = await db.select({ id: fotoSku.id, url: fotoSku.url }).from(fotoSku);
    const ids = trovaFotoPerse(foto, await elencoFotoShopify());
    if (ids === null) return "non_riuscito";
    await salvaControlloFoto({ at: new Date().toISOString(), ids });
    return "fatto";
  } catch (e) {
    console.error("Controllo foto perse non riuscito:", e);
    return "non_riuscito";
  }
}

export async function POST() {
  return Response.json({ esito: await controlla() });
}
