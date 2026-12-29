"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChevronDown } from "lucide-react";
import { descriviLavoro, salvaInAttesa, scaricaZip, useInAttesa } from "@/lib/subito-passo";
import { SkuAnteprima } from "@/components/sku-anteprima";
import {
  anteprimaElencoAction,
  applicaElencoAction,
  applicaEsitiAction,
  collegaAnnuncioAction,
  generaPacchettoAction,
  riepilogoEsitiAction,
} from "@/app/pubblicazione/subito-actions";
import { leggiElencoSubito, type AnnuncioLetto } from "@/lib/subito-allinea";
import type { AnnuncioDaCollegare, AnteprimaElenco } from "@/db/subito-queries";
import type { RiepilogoEsiti } from "@/db/subito-pacchetto-queries";
import { apriLink } from "@/lib/apri-link";
import { leggiEsiti, type Esito } from "@/lib/subito-pacchetto";

// Soglie gratuite Subito (assistenza.subito.it, lette il 2026-12-28).
const SOGLIE = [
  { nome: "Collezionismo", prova: /collezion/i, soglia: 250 },
  { nome: "Arredamento", prova: /arredamento/i, soglia: 30 },
];

const euro = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("it-IT")} €`);

export function AllineaSubito({
  canaleId,
  elenco,
  daCollegare,
}: {
  canaleId: number;
  elenco: { lettoIlTesto: string; categorie: string[] } | null;
  daCollegare: AnnuncioDaCollegare[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const [annunci, setAnnunci] = useState<AnnuncioLetto[] | null>(null);
  const [anteprima, setAnteprima] = useState<AnteprimaElenco | null>(null);
  const [messaggio, setMessaggio] = useState<{ ok: boolean; testo: string } | null>(null);
  const [codici, setCodici] = useState<Record<string, string>>({});
  const [quanti, setQuanti] = useState(10);
  const inputEsiti = useRef<HTMLInputElement>(null);
  const [esiti, setEsiti] = useState<{ righe: Esito[]; riepilogo: RiepilogoEsiti } | null>(null);

  const attesa = useInAttesa(canaleId);
  const passo = esiti ? 3 : attesa ? 2 : 1;

  function scaricaDiNuovo() {
    if (!attesa) return;
    start(async () => {
      const r = await generaPacchettoAction(canaleId, attesa.ids);
      if (r.ok && r.pacchetto?.zipBase64) scaricaZip(attesa.nome, r.pacchetto.zipBase64);
      else setMessaggio({ ok: false, testo: r.errore ?? "Non c'è più niente da mettere nel file: premi Annulla." });
    });
  }

  async function scegliEsiti(f: File | undefined) {
    setMessaggio(null);
    setEsiti(null);
    if (!f) return;
    const letto = leggiEsiti(await f.text());
    if (inputEsiti.current) inputEsiti.current.value = "";
    if (letto.errore) {
      setMessaggio({ ok: false, testo: letto.errore });
      return;
    }
    start(async () => {
      const r = await riepilogoEsitiAction(letto.esiti);
      if (r.ok && r.riepilogo) setEsiti({ righe: letto.esiti, riepilogo: r.riepilogo });
      else setMessaggio({ ok: false, testo: r.errore ?? "Errore." });
    });
  }

  function confermaEsiti() {
    if (!esiti) return;
    start(async () => {
      const r = await applicaEsitiAction(canaleId, esiti.righe);
      setMessaggio({ ok: r.ok, testo: r.ok ? "Registrato. BATCH è aggiornato." : (r.errore ?? "Errore.") });
      if (r.ok) {
        setEsiti(null);
        salvaInAttesa(canaleId, null);
      }
      router.refresh();
    });
  }

  function annulla() {
    setAnnunci(null);
    setAnteprima(null);
    if (input.current) input.current.value = "";
  }

  async function scegliFile(f: File | undefined) {
    setMessaggio(null);
    setAnteprima(null);
    if (!f) return;
    const letto = leggiElencoSubito(await f.text());
    if (letto.errore) {
      setMessaggio({ ok: false, testo: letto.errore });
      annulla();
      return;
    }
    setAnnunci(letto.annunci);
    start(async () => {
      const r = await anteprimaElencoAction(canaleId, letto.annunci);
      if (r.ok && r.riepilogo) setAnteprima(r.riepilogo);
      else setMessaggio({ ok: false, testo: r.errore ?? "Errore." });
    });
  }

  function conferma() {
    if (!annunci) return;
    start(async () => {
      const r = await applicaElencoAction(canaleId, annunci);
      setMessaggio({ ok: r.ok, testo: r.ok ? "Elenco caricato. Sotto vedi cosa c'è da fare." : (r.errore ?? "Errore.") });
      if (r.ok) annulla();
      router.refresh();
    });
  }

  function collega(id: string, codice: string | null) {
    start(async () => {
      const r = await collegaAnnuncioAction(canaleId, id, codice);
      setMessaggio(r.ok ? null : { ok: false, testo: r.errore ?? "Errore." });
      router.refresh();
    });
  }

  return (
    <section className="mb-4 rounded-xl border" aria-label="Annunci online su Subito">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
          {elenco ? (
            <>
              <span className="font-semibold">{elenco.categorie.length} annunci online</span>
              {SOGLIE.map((s) => (
                <span key={s.nome} className="text-muted-foreground">
                  {s.nome} {elenco.categorie.filter((c) => s.prova.test(c)).length} / {s.soglia}
                </span>
              ))}
              <span className="text-xs text-muted-foreground">Elenco del {elenco.lettoIlTesto}</span>
            </>
          ) : (
            <span className="text-muted-foreground">Per iniziare: Altro → Carica elenco annunci.</span>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" disabled={pending}>
              Altro <ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-80">
            <DropdownMenuItem className="flex-col items-start gap-0.5" onSelect={() => input.current?.click()}>
              <span className="font-medium">Carica elenco annunci</span>
              <span className="text-xs text-muted-foreground">Il file elenco_subito.csv che ti prepara Claude. Serve all&apos;inizio o se cambi qualcosa a mano su Subito.</span>
            </DropdownMenuItem>
            <DropdownMenuItem className="flex-col items-start gap-0.5" onSelect={() => inputEsiti.current?.click()}>
              <span className="font-medium">Carica il risultato di Claude</span>
              <span className="text-xs text-muted-foreground">Il file esiti_subito.csv che ti manda Claude nella chat.</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <input ref={inputEsiti} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => scegliEsiti(e.target.files?.[0])} />
        <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => scegliFile(e.target.files?.[0])} />
      </div>

      <div className="border-t px-4 py-3">
        <ol className="flex flex-wrap gap-2 text-sm" aria-label="A che punto sei">
          {["Scegli", "Claude lavora", "Registra"].map((nome, n) => (
            <li
              key={nome}
              aria-current={passo === n + 1 ? "step" : undefined}
              className={`rounded-md px-3 py-1 ${passo === n + 1 ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground"}`}
            >
              {n + 1 < passo ? "✓" : n + 1} {nome}
            </li>
          ))}
        </ol>
        {passo === 1 && <p className="mt-2 text-sm text-muted-foreground">Spunta gli annunci qui sotto e premi il pulsante in fondo.</p>}
        {passo === 2 && attesa && (
          <div className="mt-3 text-sm">
            <p className="font-semibold">Ora passa il file a Claude</p>
            <p className="mt-2 rounded-md bg-muted px-3 py-2">
              <span className="font-mono">{attesa.nome}</span> · in Download · {descriviLavoro(attesa)}
            </p>
            <p className="mt-2 text-muted-foreground">
              Trascinalo nella chat con Claude e scrivi &quot;vai&quot;. Quando ti manda esiti_subito.csv, caricalo qui.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button type="button" disabled={pending} onClick={() => inputEsiti.current?.click()}>
                Carica il risultato di Claude
              </Button>
              <Button type="button" variant="secondary" disabled={pending} onClick={scaricaDiNuovo}>
                Scarica di nuovo
              </Button>
              <Button type="button" variant="ghost" disabled={pending} onClick={() => salvaInAttesa(canaleId, null)}>
                Annulla
              </Button>
            </div>
          </div>
        )}
      </div>

      {anteprima && (
        <div className="border-t px-4 py-3 text-sm">
          <p>
            Annunci letti: <b>{anteprima.letti}</b> · collegati a uno sku: <b>{anteprima.collegati}</b> · da collegare a mano:{" "}
            <b>{anteprima.daCollegare}</b>
          </p>
          {anteprima.nonPiuOnline > 0 && (
            <p className="mt-1">
              {anteprima.nonPiuOnline} sku risultano online in BATCH ma non hanno un annuncio collegato: verranno segnati come non online.
            </p>
          )}
          {anteprima.letti < anteprima.primaOnline / 2 && (
            <p className="mt-1 text-destructive">Attenzione: l&apos;elenco è molto più corto del previsto. Controlla che sia completo.</p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">Su Subito non cambia nulla.</p>
          <div className="mt-2 flex gap-2">
            <Button type="button" disabled={pending} onClick={conferma}>
              {pending ? "…" : "Conferma"}
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={annulla}>
              Annulla
            </Button>
          </div>
        </div>
      )}

      {esiti && (
        <div className="border-t px-4 py-3 text-sm">
          <p className="font-semibold">Controlla e conferma</p>
          <p>
            Pubblicati: <b>{esiti.riepilogo.pubblica}</b> · corretti: <b>{esiti.riepilogo.modifica}</b> · tolti: <b>{esiti.riepilogo.togli}</b>
          </p>
          {[...esiti.riepilogo.nonFatti, ...esiti.riepilogo.sconosciuti.map((s) => `${s}: sku sconosciuto`)].map((t) => (
            <p key={t} className="text-xs text-muted-foreground">
              {t}
            </p>
          ))}
          <div className="mt-2 flex gap-2">
            <Button type="button" disabled={pending} onClick={confermaEsiti}>
              {pending ? "…" : "Conferma"}
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setEsiti(null)}>
              Annulla
            </Button>
          </div>
        </div>
      )}

      {messaggio && (
        <p role="status" className={`border-t px-4 py-2 text-sm ${messaggio.ok ? "" : "text-destructive"}`}>
          {messaggio.testo}
        </p>
      )}

      {daCollegare.length > 0 && (
        <div className="border-t px-4 py-3">
          <h2 className="text-sm font-semibold">Annunci da collegare ({daCollegare.length})</h2>
          <p className="mb-2 text-xs text-muted-foreground">
            Scegli lo sku giusto (passa sul codice per vedere la foto). Finché ne restano, controlla prima questi e poi pubblica.
          </p>
          <ul className="flex flex-col gap-3">
            {daCollegare.slice(0, quanti).map((a) => (
              <li key={a.id} className="text-sm">
                <div className="font-medium">
                  {a.titolo} · {euro(a.prezzo)}
                  {a.link && (
                    <button type="button" className="ml-3 text-xs font-normal underline underline-offset-4" onClick={() => apriLink(a.link!)}>
                      Vedi annuncio
                    </button>
                  )}
                </div>
                <ul className="mt-1 flex flex-col gap-1">
                  {a.candidati.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-x-2 text-xs">
                      <span className="font-mono">
                        <SkuAnteprima skuId={c.id}>{c.skuCode}</SkuAnteprima>
                      </span>
                      <span className="text-muted-foreground">
                        {c.artista} — {c.opera} {c.misure} · {euro(c.prezzo)}
                      </span>
                      <button type="button" disabled={pending} className="underline underline-offset-4" onClick={() => collega(a.id, c.skuCode)}>
                        è questo
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <input
                    aria-label={`Altro sku per ${a.titolo}`}
                    placeholder="Altro sku…"
                    value={codici[a.id] ?? ""}
                    onChange={(e) => setCodici({ ...codici, [a.id]: e.target.value })}
                    className="h-7 w-32 rounded-md border bg-background px-2 font-mono"
                  />
                  <button
                    type="button"
                    disabled={pending || !(codici[a.id] ?? "").trim()}
                    className="underline underline-offset-4 disabled:opacity-50"
                    onClick={() => collega(a.id, codici[a.id])}
                  >
                    Collega
                  </button>
                  <button type="button" disabled={pending} className="text-muted-foreground underline underline-offset-4" onClick={() => collega(a.id, null)}>
                    Non è in BATCH
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {daCollegare.length > quanti && (
            <Button type="button" size="sm" variant="secondary" className="mt-3" onClick={() => setQuanti(quanti + 20)}>
              Mostra altri
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
