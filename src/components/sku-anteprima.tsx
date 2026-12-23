"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ImageOff } from "lucide-react";
import { primaFotoSkuAction } from "@/app/magazzino/anteprima-actions";

// Anteprima della prima foto di uno sku al passaggio del mouse sul codice (2026-12-23).
// Si apre dopo mezzo secondo, solo la foto (niente scritte); senza foto: "Foto mancante".
// Le foto gia' lette restano in memoria finche' l'app e' aperta.
const memoria = new Map<number, string | null>();
const LARGHEZZA = 240;
const ALTEZZA_MAX = 330;

export function SkuAnteprima({ skuId, children }: { skuId: number; children: ReactNode }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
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
    timer.current = setTimeout(async () => {
      const el = ref.current;
      if (!el || !attivo.current) return;
      const r = el.getBoundingClientRect();
      let left = Math.min(r.left, window.innerWidth - LARGHEZZA - 16);
      left = Math.max(8, left);
      let top = r.bottom + 6;
      if (top + ALTEZZA_MAX > window.innerHeight) top = Math.max(8, r.top - ALTEZZA_MAX - 6);
      let foto = memoria.get(skuId);
      if (foto === undefined) {
        try {
          foto = await primaFotoSkuAction(skuId);
        } catch {
          foto = null;
        }
        memoria.set(skuId, foto);
      }
      if (!attivo.current) return;
      setUrl(foto);
      setPos({ left, top });
    }, 500);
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
        url !== undefined &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[100] rounded-xl border bg-popover p-1.5 shadow-lg"
            style={{ left: pos.left, top: pos.top, width: LARGHEZZA }}
          >
            {url ? (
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
