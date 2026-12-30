import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronUp, ChevronDown, CopyPlus } from "lucide-react";
import { Header } from "@/components/header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableEmpty } from "@/components/ui/table-empty";
import { getSkuById, getTipiOggetto, getUbicazioniAttive, getProprietariAttivi, getMovimentiSku, getSaldiSkuPerUbicazione, getDisponibileSku, getImpegnatoPerSku, getFotoSku } from "@/db/queries";
import { eliminaFotoSku, spostaFotoSku } from "@/app/magazzino/actions";
import { MovimentoForm } from "./movimento-form";
import { GiacenzaSku } from "./giacenza-sku";
import { etichettaCausale } from "@/lib/giacenza";
import { FotoForm } from "./foto-form";
import { fotoRidotta } from "@/lib/foto-url";
import { SchedaSkuForm } from "./scheda-form";
import { ValoriExcel } from "./valori-excel";
import { PortaliSku } from "./portali-sku";
import { Consolida } from "@/components/sistema/consolida";
import { getStatoPortaliSku } from "@/db/esposizione-queries";
import { getTagBrevi, getTagIdsDiSku } from "@/db/tag-queries";
import { getRegolePrezzi } from "@/db/impostazioni-app-queries";
import { getCampiPersonalizzati } from "@/db/campi-personalizzati-queries";
import { leggiValori } from "@/lib/campi-personalizzati";

function formatData(d: Date) {
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}

export const dynamic = "force-dynamic";

export default async function ModificaSkuPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | undefined }>;
}) {
  const { id } = await params;
  const skuId = Number(id);
  const sp = await searchParams;
  const regole = await getRegolePrezzi();
  const campiPersonalizzati = await getCampiPersonalizzati();
  const esito = sp.creato
    ? "creato"
    : sp.carico
      ? "carico"
      : sp.salvato
        ? "salvato"
        : sp.movimento
          ? "movimento"
          : sp.foto
            ? "foto"
            : sp.fotoeliminata
              ? "fotoeliminata"
              : undefined;

  const [item, tipi, ubicazioni, proprietari, movimenti, foto, giacenza, disponibile, impegnato, statoPortali, tagDisponibili, tagIdsSku] = await Promise.all([
    getSkuById(skuId),
    getTipiOggetto(),
    getUbicazioniAttive(),
    getProprietariAttivi(),
    getMovimentiSku(skuId),
    getFotoSku(skuId),
    getSaldiSkuPerUbicazione(skuId),
    getDisponibileSku(skuId),
    getImpegnatoPerSku(skuId),
    getStatoPortaliSku(skuId),
    getTagBrevi(),
    getTagIdsDiSku(skuId),
  ]);

  if (!item) notFound();


  return (
    <div className="min-h-full flex flex-col">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
        <div className="mb-4 flex justify-end">
          <Button asChild variant="outline" size="sm">
            <Link href={`/magazzino/nuovo?duplica=${item.id}`}>
              <CopyPlus /> Duplica
            </Link>
          </Button>
        </div>
        <SchedaSkuForm key={String(item.updatedAt)} item={item} tipi={tipi} disponibile={disponibile} esito={esito} tagDisponibili={tagDisponibili} tagIdsSku={tagIdsSku} regole={regole} campiPersonalizzati={campiPersonalizzati} valoriCampi={leggiValori(item.campiPersonalizzati)} />

        <ValoriExcel
          skuId={item.id}
          daExcel={(item.valoriExcel ?? {}) as Record<string, string>}
          attuali={{
            artista: item.artista, opera: item.opera, larghezza: item.larghezza, altezza: item.altezza,
            supporto: item.supporto, anno: item.anno, note: item.note, valoreCarico: item.valoreCarico,
            prezzoEbay: item.prezzoEbay, prezzoCatawiki: item.prezzoCatawiki, riservaCatawiki: item.riservaCatawiki,
          }}
        />

        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Giacenza</CardTitle>
            <CardDescription>Dove si trovano i pezzi adesso, per deposito e proprietario.</CardDescription>
          </CardHeader>
          <CardContent>
            <GiacenzaSku
              skuId={item.id}
              righe={giacenza}
              destinazioni={ubicazioni.filter((u) => u.tipo !== "asta_fisica").map((u) => ({ id: u.id, nome: u.nome }))}
              proprietari={proprietari.map((p) => ({ id: p.id, nome: p.nome }))}
              impegnato={impegnato}
            />
          </CardContent>
        </Card>

        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Portali</CardTitle>
            <CardDescription>Situazione sui portali statici. &quot;Ritira da qui&quot; toglie questo sku dal portale finché non lo rimetti in vendita.</CardDescription>
          </CardHeader>
          <CardContent>
            <PortaliSku skuId={item.id} stato={statoPortali} bloccatoGenerale={item.bloccatoVendita} />
          </CardContent>
        </Card>

        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Foto</CardTitle>
            <CardDescription>Galleria ordinata su Shopify CDN — la prima e&apos; la copertina.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {foto.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {foto.map((f, i) => (
                  <div key={f.id} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={fotoRidotta(f.url, 300)} alt="" className="size-24 rounded-md border object-cover" />
                    {i === 0 && (
                      <span className="absolute left-1 top-1 rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-medium">copertina</span>
                    )}
                    <form action={eliminaFotoSku} className="absolute -right-2 -top-2">
                      <input type="hidden" name="fotoId" value={f.id} />
                      <input type="hidden" name="skuId" value={item.id} />
                      <Button type="submit" variant="destructive" size="icon" className="size-5 rounded-full" title="Rimuovi foto">×</Button>
                    </form>
                    <div className="absolute -left-2 -bottom-2 flex flex-col gap-0.5">
                      <form action={spostaFotoSku}>
                        <input type="hidden" name="fotoId" value={f.id} />
                        <input type="hidden" name="skuId" value={item.id} />
                        <input type="hidden" name="direzione" value="su" />
                        <Button type="submit" variant="secondary" size="icon" className="size-5 rounded-full" title="Sposta su (copertina se in cima)" disabled={i === 0}>
                          <ChevronUp className="size-3" />
                        </Button>
                      </form>
                      <form action={spostaFotoSku}>
                        <input type="hidden" name="fotoId" value={f.id} />
                        <input type="hidden" name="skuId" value={item.id} />
                        <input type="hidden" name="direzione" value="giu" />
                        <Button type="submit" variant="secondary" size="icon" className="size-5 rounded-full" title="Sposta giu'" disabled={i === foto.length - 1}>
                          <ChevronDown className="size-3" />
                        </Button>
                      </form>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <FotoForm skuId={item.id} nFotoEsistenti={foto.length} />
          </CardContent>
        </Card>

        <Card className="mb-6">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden">
              <CardHeader className="flex-1">
                <CardTitle>Movimenti ({movimenti.length})</CardTitle>
                <CardDescription>La quantita&apos; disponibile e&apos; sempre calcolata dalla somma di questi movimenti.</CardDescription>
              </CardHeader>
              <ChevronDown className="mr-6 size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
          <CardContent className="flex flex-col gap-4">
            <div className="flex justify-end"><Consolida skuId={item.id} compatto /></div>
            <MovimentoForm skuId={item.id} ubicazioni={ubicazioni} proprietari={proprietari} />
            <div className="rounded-lg border">
              {movimenti.length === 0 ? (
                <TableEmpty>Nessun movimento registrato.</TableEmpty>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data</TableHead>
                      <TableHead>Causale</TableHead>
                      <TableHead>Proprieta&apos;</TableHead>
                      <TableHead>Ubicazione</TableHead>
                      <TableHead className="text-right">Quantita&apos;</TableHead>
                      <TableHead>Nota</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {movimenti.map((m) => (
                      <TableRow key={m.id}>
                        <TableCell className="text-muted-foreground">{formatData(m.createdAt)}</TableCell>
                        <TableCell>{etichettaCausale(m.causale)}</TableCell>
                        <TableCell>{m.proprieta}</TableCell>
                        <TableCell>{m.ubicazione}</TableCell>
                        <TableCell className={`text-right tabular-nums ${m.quantitaDelta < 0 ? "text-destructive" : ""}`}>
                          {m.quantitaDelta > 0 ? `+${m.quantitaDelta}` : m.quantitaDelta}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{m.note ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </CardContent>
          </details>
        </Card>
      </main>
    </div>
  );
}
