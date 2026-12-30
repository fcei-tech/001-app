// Tipo di supporto, per il filtro (2026-12-30). Il campo e' testo libero: qui si raggruppano le grafie note.
// Supporto vuoto = carta (deciso 2026-11-10). Un valore nuovo compare da solo nel filtro.
// Deve dare lo stesso risultato di supportoSql() in db/queries.ts.
export function codiceSupporto(supporto: string | null | undefined): string {
  const t = (supporto ?? "").trim().toUpperCase();
  if (t === "" || t === "CARTA") return "F";
  if (t === "TELATO") return "T";
  if (t === "CORNICE") return "C";
  return t;
}

const NOMI: Record<string, string> = { F: "carta", T: "telato", C: "cornice" };

export function etichettaSupporto(codice: string): string {
  return NOMI[codice] ? `${codice} — ${NOMI[codice]}` : codice;
}

// Parametro URL ?supporto=F,T
export function leggiSupportoParam(v: string | undefined): string[] {
  return [...new Set((v ?? "").split(",").map((x) => x.trim()).filter(Boolean))];
}
