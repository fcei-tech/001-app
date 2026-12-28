import { and, eq, inArray } from "drizzle-orm";
import { db } from "./index";
import { esposizioneCanale, impostazioniApp, overridePortale, sku, storicoPortale } from "./schema";
import { getTabellaCanale } from "./portale-queries";
import { getFotoPerSkuIds } from "./queries";
import { CHIAVE_ELENCO, getDaCollegare, getElencoSubito } from "./subito-queries";
import { creaZip } from "@/lib/zip-scrivi";
import {
  BLOCCO_MASSIMO,
  csvAnnunci,
  descrizioneSubito,
  FOTO_MASSIME,
  FOTO_MINIME,
  titoloSubito,
  type AzioneSubito,
  type Esito,
  type RigaPacchetto,
} from "@/lib/subito-pacchetto";

const PRIORITA: Record<AzioneSubito, number> = { togli: 0, modifica: 1, pubblica: 2 };

async function scaricaFoto(url: string): Promise<Uint8Array | null> {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("cdn.shopify.com")) u.searchParams.set("width", "1200");
    const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

export type Pacchetto = { zipBase64: string; quanti: { togli: number; modifica: number; pubblica: number }; rimasti: number; scartati: string[] };

// skuIds vuoto = le prime righe da fare (prima togliere, poi correggere, poi pubblicare).
export async function generaPacchetto(canaleId: number, skuIds: number[]): Promise<Pacchetto | null> {
  const [tabella, daCollegare] = await Promise.all([getTabellaCanale(canaleId), getDaCollegare()]);
  const incerti = new Set(daCollegare.flatMap((a) => a.candidati.map((c) => c.id)));
  const scelti = new Set(skuIds);
  const candidate = tabella
    .filter((r) => r.stato !== "online" && (scelti.size === 0 || scelti.has(r.skuId)))
    .filter((r) => !(r.stato === "nuovo" && incerti.has(r.skuId)))
    .map((r) => ({
      r,
      azione: (r.stato === "nuovo" ? "pubblica" : r.stato === "modificato" ? "modifica" : "togli") as AzioneSubito,
    }))
    .sort((a, b) => PRIORITA[a.azione] - PRIORITA[b.azione] || a.r.skuCode.localeCompare(b.r.skuCode));
  if (candidate.length === 0) return null;

  const ids = candidate.map((c) => c.r.skuId);
  const [anagrafica, foto] = await Promise.all([db.select().from(sku).where(inArray(sku.id, ids)), getFotoPerSkuIds(ids)]);
  const perId = new Map(anagrafica.map((s) => [s.id, s]));

  const righe: RigaPacchetto[] = [];
  const file: { nome: string; dati: Uint8Array }[] = [];
  const scartati: string[] = [];
  let usate = 0;
  for (const { r, azione } of candidate) {
    if (righe.length >= BLOCCO_MASSIMO) break;
    usate++;
    // Senza righe scelte, chi non ha foto o prezzo ("da completare") si salta in silenzio.
    if (scelti.size === 0 && azione === "pubblica" && (r.mancaPrezzo || !foto.get(r.skuId)?.length)) continue;
    const s = perId.get(r.skuId)!;
    const dati = { ...s, condizione: r.condizioneOverride, descrizione: r.descrizioneOverride };
    const riga: RigaPacchetto = {
      azione,
      sku: r.skuCode,
      titolo: azione === "togli" ? (r.titoloPortale ?? titoloSubito(s)) : titoloSubito(s),
      descrizione: azione === "togli" ? "" : descrizioneSubito(dati),
      prezzo: azione === "togli" ? r.prezzoOnline : r.prezzoOggi,
      idSubito: r.idPortale ?? "",
      foto: [],
      campi: [],
    };
    if (azione !== "pubblica" && !riga.idSubito) {
      scartati.push(`${r.skuCode}: annuncio non collegato (carica l'elenco Subito)`);
      continue;
    }
    if (azione !== "togli" && riga.prezzo === null) {
      scartati.push(`${r.skuCode}: manca il prezzo`);
      continue;
    }
    if (azione === "modifica") {
      if (r.motivi.includes("prezzo")) riga.campi.push("prezzo");
      if (r.motivi.includes("testo")) riga.campi.push("descrizione");
      if (riga.campi.length === 0) {
        scartati.push(`${r.skuCode}: niente da cambiare su Subito`);
        continue;
      }
    }
    if (azione === "pubblica") {
      const scaricate: Uint8Array[] = [];
      for (const f of (foto.get(r.skuId) ?? []).slice(0, FOTO_MASSIME)) {
        const bytes = await scaricaFoto(f.url);
        if (bytes) scaricate.push(bytes);
      }
      if (scaricate.length === 0) {
        scartati.push(`${r.skuCode}: nessuna foto scaricabile`);
        continue;
      }
      while (scaricate.length < FOTO_MINIME) scaricate.push(scaricate[0]);
      scaricate.forEach((bytes, i) => {
        const nome = `foto/${r.skuCode}_${i + 1}.jpg`;
        file.push({ nome, dati: bytes });
        riga.foto.push(nome.slice(5));
      });
    }
    righe.push(riga);
  }
  const conta = (a: AzioneSubito) => righe.filter((x) => x.azione === a).length;
  const zip = righe.length ? creaZip([{ nome: "annunci.csv", dati: Buffer.from("\ufeff" + csvAnnunci(righe), "utf-8") }, ...file]) : null;
  return {
    zipBase64: zip ? zip.toString("base64") : "",
    quanti: { togli: conta("togli"), modifica: conta("modifica"), pubblica: conta("pubblica") },
    rimasti: candidate.length - usate,
    scartati,
  };
}

export type RiepilogoEsiti = { togli: number; modifica: number; pubblica: number; nonFatti: string[]; sconosciuti: string[] };

async function leggiSku() {
  return new Map((await db.select().from(sku)).map((s) => [s.skuCode.toLowerCase(), s]));
}

export async function riepilogoEsiti(esiti: Esito[]): Promise<RiepilogoEsiti> {
  const skus = await leggiSku();
  const out: RiepilogoEsiti = { togli: 0, modifica: 0, pubblica: 0, nonFatti: [], sconosciuti: [] };
  for (const e of esiti) {
    if (!skus.has(e.sku.toLowerCase())) out.sconosciuti.push(e.sku);
    else if (!e.fatto) out.nonFatti.push(`${e.sku}: ${e.nota || "non fatto"}`);
    else out[e.azione]++;
  }
  return out;
}

export async function applicaEsiti(canaleId: number, esiti: Esito[]): Promise<RiepilogoEsiti> {
  const riepilogo = await riepilogoEsiti(esiti);
  const [skus, elenco, override] = await Promise.all([
    leggiSku(),
    getElencoSubito(),
    db.select().from(overridePortale).where(eq(overridePortale.canaleId, canaleId)),
  ]);
  let annunci = elenco?.annunci ?? [];
  const rimossi = new Set(elenco?.rimossi ?? []);
  const adesso = new Date();
  await db.transaction(async (tx) => {
    for (const e of esiti) {
      const s = skus.get(e.sku.toLowerCase());
      if (!s || !e.fatto) continue;
      const dove = and(eq(esposizioneCanale.skuId, s.id), eq(esposizioneCanale.canaleId, canaleId));
      const [reg] = await tx.select().from(esposizioneCanale).where(dove);
      if (e.azione === "togli") {
        const idAnnuncio = e.idSubito || reg?.idPortale;
        if (idAnnuncio) rimossi.add(idAnnuncio);
        annunci = annunci.filter((a) => a.id !== idAnnuncio && a.skuId !== s.id);
        await tx
          .update(esposizioneCanale)
          .set({ inVetrina: false, quantitaCaricata: 0, idPortale: null, titoloPortale: null, aggiornatoAt: adesso })
          .where(dove);
      } else {
        const idAnnuncio = e.idSubito || reg?.idPortale || null;
        const o = override.find((x) => x.skuId === s.id);
        const valori = {
          quantitaCaricata: 1,
          prezzoCaricato: e.prezzo === null ? (reg?.prezzoCaricato ?? null) : e.prezzo.toFixed(2),
          inVetrina: true,
          idPortale: idAnnuncio,
          titoloPortale: e.azione === "pubblica" ? titoloSubito(s) : (reg?.titoloPortale ?? titoloSubito(s)),
          testoInviato: !!(o?.condizione || o?.descrizione),
          aggiornatoAt: adesso,
        };
        await tx
          .insert(esposizioneCanale)
          .values({ skuId: s.id, canaleId, ...valori })
          .onConflictDoUpdate({ target: [esposizioneCanale.skuId, esposizioneCanale.canaleId], set: valori });
        if (idAnnuncio) {
          const prima = annunci.find((a) => a.id === idAnnuncio);
          annunci = [
            ...annunci.filter((a) => a.id !== idAnnuncio),
            {
              id: idAnnuncio,
              titolo: valori.titoloPortale,
              prezzo: e.prezzo ?? prima?.prezzo ?? null,
              categoria: e.categoria || prima?.categoria || "Collezionismo",
              data: e.data || prima?.data || "",
              skuId: s.id,
            },
          ];
        }
      }
      await tx.insert(storicoPortale).values({
        canaleId,
        skuId: s.id,
        azione: e.azione === "togli" ? "archiviato" : e.azione === "pubblica" ? "aggiunto" : "modificato",
        dettaglio: "Esiti Subito",
      });
    }
    const valore = { lettoIl: elenco?.lettoIl ?? adesso.toISOString(), annunci, rimossi: [...rimossi] };
    await tx
      .insert(impostazioniApp)
      .values({ chiave: CHIAVE_ELENCO, valore })
      .onConflictDoUpdate({ target: impostazioniApp.chiave, set: { valore, updatedAt: adesso } });
  });
  return riepilogo;
}
