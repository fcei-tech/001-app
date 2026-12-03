// Ricerca con un elenco di sku incollato (anche "sporco"). Funzioni pure, nessun DB.
// L'elenco puo' arrivare da un file Excel (una colonna), da un CSV Catawiki (nomi delle foto
// o link alle foto) o da un testo qualsiasi: i codici si riconoscono in mezzo al resto.
// Un testo e' un elenco solo se ha almeno 2 elementi e OGNI elemento sembra un codice sku
// (Z-NNNNN oppure 9-12 caratteri con lettere e cifre): "Campari 1950" o "70x100 100x140"
// restano ricerche normali.

const SEPARATORI = /[\s,;|"`“”‘’<>()\[\]{}]+/;
const ESTENSIONE_FOTO = /\.(jpe?g|png|webp|heic|gif)$/i;

// Un elemento ripulito: nome file senza percorso, senza estensione e senza il suffisso _uuid.
function ripulisci(elemento: string): string {
  let t = elemento.trim().replace(/^'+|'+$/g, "");
  t = t.split("?")[0];
  t = t.slice(t.lastIndexOf("/") + 1);
  t = t.replace(ESTENSIONE_FOTO, "");
  t = t.replace(/_[0-9a-f]{8}-.*$/i, "");
  return t.trim();
}

// Possibili codici sku di un elemento: Z-NNNNN, oppure il codice storico (con e senza la cifra
// finale della foto: PAAT72070F1 -> PAAT72070F).
function varianti(elemento: string): string[] {
  const t = ripulisci(elemento);
  const z = /^(Z-\d{5})(_[a-z])?$/i.exec(t);
  if (z) return [z[1].toUpperCase()];
  const v = new Set<string>();
  if (/^[A-Za-z0-9'\-]{9,12}$/.test(t) && /[A-Za-z]/.test(t) && /\d/.test(t)) {
    v.add(t.toUpperCase());
    if (/\d$/.test(t) && t.length >= 10) v.add(t.slice(0, -1).toUpperCase());
  }
  return [...v];
}

// Elenco di codici candidati se il testo e' un elenco di sku, altrimenti null.
export function leggiElencoSku(testo: string | undefined | null): string[] | null {
  if (!testo) return null;
  const elementi = testo.split(SEPARATORI).filter((x) => x.length > 0);
  if (elementi.length < 2) return null;
  const tutti = new Set<string>();
  for (const e of elementi) {
    const v = varianti(e);
    if (v.length === 0) return null;
    v.forEach((c) => tutti.add(c));
  }
  return [...tutti];
}

// Quanti sku distinti ci sono nell'elenco incollato (0 se il testo non e' un elenco).
export function contaElencoSku(testo: string | undefined | null): number {
  if (!testo) return 0;
  const elementi = testo.split(SEPARATORI).filter((x) => x.length > 0);
  if (leggiElencoSku(testo) === null) return 0;
  return new Set(elementi.map((e) => varianti(e).slice(-1)[0])).size;
}
