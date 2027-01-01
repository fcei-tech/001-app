import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Header } from "@/components/header";
import { getCanaliConConteggio } from "@/db/pubblicazione-queries";
import { calcolaDaFare } from "@/db/portale-queries";
import { getNumeriPubblicazione, type NumeriCanale } from "@/db/pubblicazione-numeri";
import { colorePrincipale, fasceDelCanale } from "@/lib/colori-canali";
import { BarraCanale } from "@/components/pubblicazione/barra-canale";

// Portali: un riquadro per portale, affiancati, con l'anello degli esposti sui disponibili.
// Aste: una riga per casa con barra costo/riserva e contatori. Un canale nuovo compare da solo.
const GRUPPI = [
  { titolo: "Portali", tipi: ["statico"] },
  { titolo: "Aste", tipi: ["asta_online", "asta_fisica"] },
];

export const dynamic = "force-dynamic";

const euro = (n: number) => `€ ${Math.round(n).toLocaleString("it-IT")}`;

// Testo nero su colori chiari, bianco su colori scuri.
function testoSu(hex: string | undefined): string {
  if (!hex) return "#fff";
  const v = parseInt(hex.slice(1), 16);
  const l = 0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255);
  return l > 150 ? "#111" : "#fff";
}

function Contatore({ valore, etichetta, cifre: nCifre = 4 }: { valore: number; etichetta: string; cifre?: number }) {
  const max = 10 ** nCifre - 1;
  const cifre = String(Math.min(valore, max)).padStart(nCifre, "0");
  const zeri = cifre.length - String(Math.min(valore, max)).length;
  return (
    <div className={`flex h-[60px] shrink-0 flex-col items-center justify-center rounded-lg border bg-muted/40 ${nCifre <= 2 ? "w-[72px]" : "w-[104px]"}`}>
      <span className="font-mono text-2xl font-semibold tabular-nums leading-none">
        <span className="opacity-25">{cifre.slice(0, zeri)}</span>
        {cifre.slice(zeri)}
      </span>
      <span className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">{etichetta}</span>
    </div>
  );
}

function Striscia({ n, colore, maxRiserva }: { n: NumeriCanale | undefined; colore: string; maxRiserva: number }) {
  const testo = testoSu(colore);
  if (!n) return null;
  if (n.tipo === "vetrina") return null;
  const larghezza = maxRiserva > 0 ? Math.max(35, Math.round((n.riserva / maxRiserva) * 100)) : 35;
  const scuro = n.riserva > 0 ? Math.min(100, (n.costo / n.riserva) * 100) : 0;
  return (
    <>
      <div className="flex min-w-0 flex-1 items-center">
        <div className="relative flex h-[60px] overflow-hidden rounded-lg" style={{ width: `${larghezza}%`, minWidth: 250, backgroundColor: `${colore}33` }}>
          {n.lotti > 0 && (
            <div
              className="flex h-full items-center px-3"
              style={{ width: `${scuro}%`, minWidth: n.costoMancanti > 0 ? 124 : 96, backgroundColor: colore, color: testo }}
              title={n.costoMancanti > 0 ? `${n.costoMancanti} ${n.costoMancanti === 1 ? "lotto senza costo" : "lotti senza costo"}` : undefined}
            >
              <span className="whitespace-nowrap text-lg font-semibold tabular-nums">
                {n.costo > 0 ? `${euro(n.costo)}${n.costoMancanti > 0 ? " +" : ""}` : "—"}
              </span>
            </div>
          )}
          <div className="flex flex-1 items-center justify-end px-3" style={{ minWidth: 112 }}>
            <span className="whitespace-nowrap text-lg font-semibold tabular-nums">{n.lotti > 0 ? euro(n.riserva) : "—"}</span>
          </div>
        </div>
      </div>
      <Contatore valore={n.batch} etichetta="batch" cifre={2} />
      <Contatore valore={n.lotti} etichetta="lotti" />
    </>
  );
}

// Anello: la parte colorata e' la quota esposta, quella chiara quanto manca.
function Anello({ esposti, disponibili, colore }: { esposti: number; disponibili: number; colore: string }) {
  // Per difetto: 100% solo quando sono davvero esposti tutti.
  const pct = disponibili > 0 ? Math.min(100, Math.floor((esposti / disponibili) * 100)) : 0;
  const raggio = 52;
  const giro = 2 * Math.PI * raggio;
  return (
    <div className="relative size-32">
      <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
        <circle cx="60" cy="60" r={raggio} fill="none" stroke={colore} strokeOpacity={0.15} strokeWidth={13} />
        <circle cx="60" cy="60" r={raggio} fill="none" stroke={colore} strokeWidth={13} strokeDasharray={`${(giro * pct) / 100} ${giro}`} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-2xl font-semibold tabular-nums">{pct}%</span>
    </div>
  );
}

export default async function PubblicazionePage() {
  const [canali, { righe: daFareMap }, numeri] = await Promise.all([getCanaliConConteggio(), calcolaDaFare(), getNumeriPubblicazione()]);
  const maxRiserva = Math.max(0, ...[...numeri.values()].map((n) => (n.tipo === "asta" ? n.riserva : 0)));

  return (
    <div className="min-h-full flex flex-col">
      <Header />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold tracking-tight">Pubblicazione</h1>
            <p className="text-sm text-muted-foreground">Scegli il portale su cui lavorare.</p>
          </div>
          <Link href="/pubblicazione/silenziamenti" className="shrink-0 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            Silenziamenti
          </Link>
        </div>

        {canali.filter((c) => c.attivo).length === 0 ? (
          <p className="text-sm text-muted-foreground">Nessun portale.</p>
        ) : (
          <div className="flex flex-col gap-8">
            {GRUPPI.map((gruppo) => {
              const elenco = canali.filter((c) => c.attivo && gruppo.tipi.includes(c.tipo));
              if (elenco.length === 0) return null;
              return (
                <section key={gruppo.titolo} aria-label={gruppo.titolo}>
                  <h2 className="mb-3 text-sm font-semibold">{gruppo.titolo}</h2>
                  <div className={gruppo.titolo === "Portali" ? "grid grid-cols-1 gap-3 sm:grid-cols-3" : "flex flex-col gap-3"}>
                    {elenco.map((c) => {
                      const colore = colorePrincipale(c) ?? "#6B7280";
                      const fasce = fasceDelCanale(c);
                      const daInviare = daFareMap.get(c.id)?.length ?? 0;
                      const n = numeri.get(c.id);
                      if (gruppo.titolo === "Portali") {
                        return (
                          <Link
                            key={c.id}
                            href={`/pubblicazione/${c.id}`}
                            className="relative flex flex-col items-center gap-3 overflow-hidden rounded-xl border bg-card px-4 pb-4 pt-6 transition-colors hover:border-primary/50 hover:bg-muted/30"
                          >
                            <span className="pointer-events-none absolute inset-x-0 top-0 h-2" style={{ backgroundColor: colore }} aria-hidden />
                            <span className="max-w-full truncate text-[22px] font-semibold tracking-tight">{c.nome}</span>
                            {n?.tipo === "vetrina" && (
                              <>
                                <Anello esposti={n.esposti} disponibili={n.disponibili} colore={colore} />
                                <span className="text-sm text-muted-foreground">
                                  <span className="font-semibold tabular-nums text-foreground">{n.esposti}</span> di{" "}
                                  <span className="tabular-nums">{n.disponibili}</span> esposti
                                </span>
                              </>
                            )}
                            <Contatore valore={daInviare} etichetta="da inviare" />
                          </Link>
                        );
                      }
                      return (
                        <Link
                          key={c.id}
                          href={`/pubblicazione/${c.id}`}
                          className="group relative flex h-[92px] items-center gap-4 overflow-hidden rounded-xl border bg-card pl-9 pr-4 transition-colors hover:border-primary/50 hover:bg-muted/30"
                        >
                          {fasce ? (
                            <BarraCanale fasce={fasce} />
                          ) : (
                            <span className="pointer-events-none absolute inset-y-0 left-0 w-5" style={{ backgroundColor: colore }} aria-hidden />
                          )}
                          <span className="w-[150px] shrink-0 truncate text-[22px] font-semibold tracking-tight">{c.nome}</span>
                          <Striscia n={n} colore={colore} maxRiserva={maxRiserva} />
                          <ChevronRight className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                        </Link>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
