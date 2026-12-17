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
import { MenuEsitiCatawiki } from "@/components/pubblicazione/menu-esiti-catawiki";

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

  const colore = colorePrincipale(canale);
  const fasce = fasceDelCanale(canale);
  const righe: RigaBatch[] = batch.map((b) => ({
    nome: b.nome,
    id: b.id,
    creatoIlFormattato: formatData(b.createdAt),
    stato: b.stato,
    numeroLotti: b.lotti.length,
    numeroLottiConPrenotazione: contaLottiConPrenotazione(b, canale),
    numeroLottiConsegnati: b.lotti.filter((l) => l.consegnatoAt !== null).length,
    avvisoRegistroPortale: canale.tipo === "statico" && b.stato !== "bozza",
  }));

  // Riquadro "prossimo passo" (solo Catawiki): una frase, un solo pulsante, nessun allarme.
  let prossimoPasso: { testo: string; href?: string; azione?: string } | null = null;
  if (canale.nome === "Catawiki") {
    const pronto = batch.find((b) => b.stato === "confermato");
    const bozza = batch.find((b) => b.stato === "bozza");
    const nomeB = (b: { nome: string | null; id: number }) => b.nome ?? `Batch #${b.id}`;
    if (pronto) {
      prossimoPasso = {
        testo: `${nomeB(pronto)} è pronto: scarica il file e caricalo su Catawiki.`,
        href: `/pubblicazione/${canale.id}/${pronto.id}`,
        azione: "Apri il batch",
      };
    } else if (bozza) {
      prossimoPasso = {
        testo: `${nomeB(bozza)} è in bozza: completalo e confermalo.`,
        href: `/pubblicazione/${canale.id}/${bozza.id}`,
        azione: "Apri il batch",
      };
    } else if (batch.length === 0) {
      prossimoPasso = { testo: "Nessun batch ancora: crea il primo con \"Nuovo batch\"." };
    } else if (new Date().getDay() === 1) {
      prossimoPasso = { testo: "È lunedì: puoi creare un nuovo batch." };
    } else {
      prossimoPasso = { testo: "Quando i lotti si chiudono, carica il file degli esiti dal menu ⋯." };
    }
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

        {prossimoPasso && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-4 py-3 text-sm">
            <span>{prossimoPasso.testo}</span>
            {prossimoPasso.href && (
              <Button asChild size="sm" variant="outline">
                <Link href={prossimoPasso.href}>{prossimoPasso.azione}</Link>
              </Button>
            )}
          </div>
        )}

        {canale.tipo === "statico" && (
          <TabellaPortale
            canaleId={canale.id}
            nomePortale={canale.nome}
            righe={tabella}
            tagDisponibili={tagDisponibili}
            tagPerSku={tagPerSku}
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
