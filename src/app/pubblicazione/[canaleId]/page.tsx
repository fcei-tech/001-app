import { notFound } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Header } from "@/components/header";
import { Button } from "@/components/ui/button";
import { TableEmpty } from "@/components/ui/table-empty";
import { getCanaleById, getBatchPerCanale } from "@/db/pubblicazione-queries";
import { getRitiratiCanale, getStoricoCanale } from "@/db/esposizione-queries";
import { getFilePortale, getTabellaCanale } from "@/db/portale-queries";
import { TabellaPortale } from "@/components/pubblicazione/tabella-portale";
import { getTagBrevi, getTagIdsPerSku } from "@/db/tag-queries";
import { AllineaPortale } from "@/components/pubblicazione/allinea-portale";
import { RitiratiPortale } from "@/components/pubblicazione/ritirati-portale";
import { StoricoPortale } from "@/components/pubblicazione/storico-portale";
import { creaBatch } from "../actions";
import { colorePrincipale, fasceDelCanale, sfondoPaginaCanale } from "@/lib/colori-canali";
import { contaLottiConPrenotazione } from "@/lib/prenotazione-batch";
import { ListaBatchCanale, type RigaBatch } from "@/components/pubblicazione/lista-batch-canale";
import { BarraCanale } from "@/components/pubblicazione/barra-canale";
import { NuovoBatchAutomatico } from "@/components/pubblicazione/nuovo-batch-automatico";
import { getCicloCatawiki } from "@/db/catawiki-strategia-queries";
import { getEsaurimenti } from "@/db/esaurimenti-queries";
import { getVendutiDaChiudere } from "@/db/esiti-queries";
import { VendutiDaChiudere } from "@/components/pubblicazione/venduti-da-chiudere";
import { MenuEsitiCatawiki } from "@/components/pubblicazione/menu-esiti-catawiki";
import { AllineaSubito } from "@/components/pubblicazione/allinea-subito";
import { getDaCollegare, getElencoSubito } from "@/db/subito-queries";

function formatData(d: Date) {
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}

export const dynamic = "force-dynamic";

export default async function CanalePubblicazionePage({
  params,
  searchParams,
}: {
  params: Promise<{ canaleId: string }>;
  searchParams: Promise<{ eliminato?: string; eliminati?: string }>;
}) {
  const { canaleId } = await params;
  const sp = await searchParams;
  const id = Number(canaleId);
  const [canale, batch] = await Promise.all([getCanaleById(id), getBatchPerCanale(id)]);

  if (!canale) notFound();

  // Portali statici: cosa e' da aggiungere / togliere / abbassare (registro
  // "esposto", 2026-10-07). Per le aste non esiste questo registro.
  const tabella = canale.tipo === "statico" ? await getTabellaCanale(canale.id) : [];
  const fileUltimo = canale.tipo === "statico" ? await getFilePortale(canale.id) : null;
  const ritirati = canale.tipo === "statico" ? await getRitiratiCanale(canale.id) : [];
  const storico = canale.tipo === "statico" ? await getStoricoCanale(canale.id) : [];
  const tagDisponibili = canale.tipo === "statico" ? await getTagBrevi() : [];
  const tagPerSku = canale.tipo === "statico" ? await getTagIdsPerSku() : {};

  const eSubito = canale.nome === "Subito";
  const elencoSubito = eSubito ? await getElencoSubito() : null;
  const daCollegare = eSubito ? await getDaCollegare() : [];
  // Sku che potrebbero corrispondere a un annuncio non ancora collegato: non
  // vanno proposti come "da pubblicare" (si creerebbe un doppione).
  const skuDaCollegare = daCollegare.flatMap((a) => a.candidati.map((c) => c.id));

  // Link degli annunci: serve solo alla tabella di Subito.
  const linkAnnunci: Record<string, string> = {};
  for (const a of elencoSubito?.annunci ?? []) if (a.link) linkAnnunci[a.id] = a.link;

  const colore = colorePrincipale(canale);
  const fasce = fasceDelCanale(canale);
  const esaurimenti = await getEsaurimenti();
  const righe: RigaBatch[] = batch.map((b) => ({
    nome: b.nome,
    id: b.id,
    creatoIlFormattato: formatData(b.createdAt),
    stato: b.stato,
    numeroLotti: b.lotti.length,
    numeroLottiConPrenotazione: contaLottiConPrenotazione(b, canale),
    numeroLottiConsegnati: b.lotti.filter((l) => l.consegnatoAt !== null).length,
    codiciConsegnati: b.lotti.filter((l) => l.consegnatoAt !== null).map((l) => l.sku.skuCode),
    lottiEsauriti: esaurimenti.perBatch.get(b.id) ?? 0,
    avvisoRegistroPortale: canale.tipo === "statico" && b.stato !== "bozza",
  }));

  // Riga "ciclo" (solo Catawiki): solo informazioni, nessun pulsante. Dice cosa e' in asta, quando
  // tocca al prossimo carico e quanti batch aspettano.
  const ciclo = canale.nome === "Catawiki" ? await getCicloCatawiki(canale.id) : null;
  const venduti = canale.nome === "Catawiki" ? await getVendutiDaChiudere() : [];
  const dataBreve = (d: Date) => new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit" }).format(d);
  const partiCiclo: string[] = [];
  if (ciclo) {
    partiCiclo.push(ciclo.inAsta > 0 ? `In asta: ${ciclo.inAsta} lotti${ciclo.ultimoEsiti ? ` (aggiornato il ${dataBreve(ciclo.ultimoEsiti)})` : ""}` : "Nessun lotto in asta noto a BATCH");
    if (ciclo.prossimoCarico) {
      const oggi = new Date();
      oggi.setHours(0, 0, 0, 0);
      partiCiclo.push(ciclo.prossimoCarico <= oggi ? "Prossimo carico: ora" : `Prossimo carico: lunedì ${dataBreve(ciclo.prossimoCarico)}`);
    } else {
      partiCiclo.push("Nessun carico ancora fatto");
    }
    if (ciclo.pronti > 0) partiCiclo.push(`${ciclo.pronti} ${ciclo.pronti === 1 ? "batch pronto" : "batch pronti"} da caricare`);
    if (ciclo.inBozza > 0) partiCiclo.push(`${ciclo.inBozza} in bozza`);
  }

  return (
    <div className="min-h-full flex flex-col" style={{ backgroundColor: sfondoPaginaCanale(canale) }}>
      <Header />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">
        <Link
          href="/pubblicazione"
          className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" /> Tutti i canali
        </Link>

        {sp.eliminato && (
          <div className="mb-4 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
            Batch eliminato.
          </div>
        )}
        {sp.eliminati && (
          <div className="mb-4 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
            {sp.eliminati} batch eliminati.
          </div>
        )}

        {/* 2026-09-29: bordo 20px (SPESSORE_BORDO_CANALE_PX, "opzione C") -
            eBay/eBay Asta usano BarraCanale (4 fasce) invece del bordo
            singolo, vedi barra-canale.tsx. "pl-9" (36px = 20px fascia + 16px
            respiro, come il border-l-[20px]+pl-4 del caso a colore singolo)
            mantiene il testo alla stessa distanza in entrambi i casi -
            "relative overflow-hidden" evita qualsiasi sconfinamento. */}
        <div
          className={`relative mb-6 flex items-center justify-between gap-4 overflow-hidden ${fasce ? "pl-9" : "border-l-[20px] pl-4"}`}
          style={!fasce && colore ? { borderLeftColor: colore } : undefined}
        >
          {fasce && <BarraCanale fasce={fasce} />}
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold tracking-tight">{canale.nome}</h1>
            <p className="text-sm text-muted-foreground">
              {canale.esclusivo
                ? "Canale esclusivo — un pezzo alla volta, consuma disponibilita' alla conferma/accettazione"
                : "Canale parallelo — nessun consumo di disponibilita' condivisa"}
            </p>
          </div>
          {canale.tipo !== "statico" && (
            // Sui portali statici (Shopify, eBay, Subito) non si usano i batch:
            // si lavora dalla tabella qui sotto.
            <div className="flex items-center gap-2">
              <form action={creaBatch}>
                <input type="hidden" name="canaleId" value={canale.id} />
                <Button type="submit">Nuovo batch</Button>
              </form>
              {canale.nome === "Catawiki" && <NuovoBatchAutomatico />}
              {canale.nome === "Catawiki" && <MenuEsitiCatawiki />}
            </div>
          )}
        </div>

        {ciclo && <p className="mb-4 text-sm text-muted-foreground">{partiCiclo.join(" · ")}</p>}
        {venduti.length > 0 && (
          <VendutiDaChiudere
            righe={venduti.map((v) => ({
              id: v.id,
              codice: v.codice,
              titolo: v.titolo,
              dataTesto: v.data ? dataBreve(v.data) : "",
              prezzoTesto: v.prezzo !== null ? `${v.prezzo} €` : "",
            }))}
          />
        )}

        {eSubito && (
          <AllineaSubito
            canaleId={canale.id}
            elenco={
              elencoSubito
                ? { lettoIlTesto: formatData(new Date(elencoSubito.lettoIl)), categorie: elencoSubito.annunci.map((a) => a.categoria) }
                : null
            }
            daCollegare={daCollegare}
          />
        )}
        {canale.tipo === "statico" && (
          <TabellaPortale
            canaleId={canale.id}
            nomePortale={canale.nome}
            righe={tabella}
            tagDisponibili={tagDisponibili}
            tagPerSku={tagPerSku}
            skuDaCollegare={skuDaCollegare}
            linkAnnunci={linkAnnunci}
            file={fileUltimo ? { nomi: fileUltimo.nomeFile.split("|"), creatoAtTesto: formatData(fileUltimo.creatoAt), righe: fileUltimo.righe } : null}
          />
        )}
        {(canale.nome === "Shopify" || canale.nome === "eBay") && <AllineaPortale canaleId={canale.id} nomePortale={canale.nome} />}
        {canale.tipo === "statico" && <RitiratiPortale canaleId={canale.id} nomePortale={canale.nome} righe={ritirati} />}
        {canale.tipo === "statico" && <StoricoPortale nomePortale={canale.nome} righe={storico} />}

        {righe.length === 0 ? (
          canale.tipo === "statico" ? null : <div className="rounded-lg border">
            <TableEmpty>Nessun batch per questo canale. Creane uno per iniziare.</TableEmpty>
          </div>
        ) : (
          <ListaBatchCanale canaleId={canale.id} righe={righe} />
        )}
      </main>
    </div>
  );
}
