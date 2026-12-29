// Passo in corso su Subito (2026-12-29): il file per Claude e' stato preparato e
// manca il risultato. Resta su questo Mac finche' non si registra o si annulla.
import { useMemo, useSyncExternalStore } from "react";

export type InAttesa = { nome: string; ids: number[]; togli: number; modifica: number; pubblica: number };

const EVENTO = "subito-passo";
const chiave = (canaleId: number) => `batch.subito.attesa.${canaleId}`;
const memoria = new Map<string, string>();

function leggi(k: string): string {
  try {
    return window.localStorage.getItem(k) ?? "";
  } catch {
    return memoria.get(k) ?? "";
  }
}

export function salvaInAttesa(canaleId: number, v: InAttesa | null) {
  const k = chiave(canaleId);
  const testo = v ? JSON.stringify(v) : "";
  memoria.set(k, testo);
  try {
    window.localStorage.setItem(k, testo);
  } catch {
    // resta in memoria
  }
  window.dispatchEvent(new Event(EVENTO));
}

function ascolta(f: () => void) {
  window.addEventListener(EVENTO, f);
  return () => window.removeEventListener(EVENTO, f);
}

export function useInAttesa(canaleId: number): InAttesa | null {
  const testo = useSyncExternalStore(ascolta, () => leggi(chiave(canaleId)), () => "");
  return useMemo(() => {
    try {
      return testo ? (JSON.parse(testo) as InAttesa) : null;
    } catch {
      return null;
    }
  }, [testo]);
}

export function scaricaZip(nome: string, base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

export function descriviLavoro(q: { togli: number; modifica: number; pubblica: number }): string {
  const parti = [
    q.togli && `${q.togli} ${q.togli === 1 ? "rimozione" : "rimozioni"}`,
    q.modifica && `${q.modifica} ${q.modifica === 1 ? "correzione" : "correzioni"}`,
    q.pubblica && `${q.pubblica} ${q.pubblica === 1 ? "pubblicazione" : "pubblicazioni"}`,
  ].filter(Boolean);
  return parti.join(" · ");
}
