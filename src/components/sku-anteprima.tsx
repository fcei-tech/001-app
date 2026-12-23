"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ImageOff } from "lucide-react";
import { primaFotoSkuAction } from "@/app/magazzino/anteprima-actions";

// Anteprima della prima foto di uno sku al passaggio del mouse sul codice (2026-12-23).
// Solo la foto, niente scritte. Mentre la foto arriva si vede un riquadro grigio che pulsa;
// se lo sku non ha foto, o la foto non si riesce a caricare, si vede "Foto mancante".
// Il caricamento parte subito all'ingresso del mouse (non dopo l'attesa) e il risultato resta
// in memoria finche' l'app e' aperta.
const memoria = new Map<number, Promise<string | null>>();
const LARGHEZZA = 240;
const ALTEZZA_MAX = 330;
const ATTESA_MS = 250;

function caricaFoto(skuId: number): Promise<string | null> {
  let p = memoria.get(skuId);
  if (!p) {
    p = (async () => {
      let url: string | null;
      try {
        url = await primaFotoSkuAction(skuId);
      } catch {
        memoria.delete(skuId); // errore di rete: la prossima volta riprova
        return null;
      }
      if (!url) return null;
      // Scarica davvero l'immagine prima di mostrarla: se non e' raggiungibile diventa "Foto mancante".
      return new Promise<string | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(url);
        img.onerror = () => {
          memoria.delete(skuId);
          resolve(null);
        };
        img.src = url;
      });
    })();
    memoria.set(skuId, p);
  }
  return p;
}

export function SkuAnteprima({ skuId, children }: { skuId: number; children: ReactNode }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // undefined = in arrivo, null = foto mancante, stringa = foto pronta
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const attivo = useRef(false);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  function entra() {
    attivo.current = true;
    if (timer.current) clearTimeout(timer.current);
    setUrl(undefined);
    const promessa = caricaFoto(skuId); // parte subito
    timer.current = setTimeout(() => {
      const el = ref.current;
      if (!el || !attivo.current) return;
      const r = el.getBoundingClientRect();
      let left = Math.min(r.left, window.innerWidth - LARGHEZZA - 16);
      left = Math.max(8, left);
      let top = r.bottom + 6;
      if (top + ALTEZZA_MAX > window.innerHeight) top = Math.max(8, r.top - ALTEZZA_MAX - 6);
      setPos({ left, top });
    }, ATTESA_MS);
    promessa.then((foto) => {
      if (attivo.current) setUrl(foto);
    });
  }

  function esce() {
    attivo.current = false;
    if (timer.current) clearTimeout(timer.current);
    setPos(null);
  }

  return (
    <span ref={ref} onMouseEnter={entra} onMouseLeave={esce}>
      {children}
      {pos &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[100] rounded-xl border bg-popover p-1.5 shadow-lg"
            style={{ left: pos.left, top: pos.top, width: LARGHEZZA }}
          >
            {url === undefined ? (
              <div className="h-40 animate-pulse rounded-lg bg-muted" />
            ) : url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt="" className="block max-h-[318px] w-full rounded-lg object-contain" />
            ) : (
              <div className="flex h-28 items-center justify-center gap-2 rounded-lg bg-muted text-sm text-muted-foreground">
                <ImageOff className="size-4" /> Foto mancante
              </div>
            )}
          </div>,
          document.body
        )}
    </span>
  );
}
