// Scrive i codici nella colonna SKU del file Excel del cliente (2026-12-29).
// Modifica SOLO quelle celle dentro lo zip: stili, formule, larghezze e tutto il
// resto restano byte per byte come erano. Solo lato server (usa node:zlib).
import { deflateRawSync, inflateRawSync } from "node:zlib";

export type CodiceDaScrivere = { foglio: string; riga: number; skuCode: string };

type Voce = { nome: string; metodo: number; crc: number; dimNon: number; dati: Buffer; data: number };

const TABELLA = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(dati: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < dati.length; i++) c = TABELLA[(c ^ dati[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function leggiVoci(b: Buffer): Voce[] {
  let fine = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      fine = i;
      break;
    }
  }
  if (fine < 0) throw new Error("Il file Excel non e' leggibile.");
  let p = b.readUInt32LE(fine + 16);
  const voci: Voce[] = [];
  for (let n = 0; n < b.readUInt16LE(fine + 10); n++) {
    const lenNome = b.readUInt16LE(p + 28);
    const locale = b.readUInt32LE(p + 42);
    const inizio = locale + 30 + b.readUInt16LE(locale + 26) + b.readUInt16LE(locale + 28);
    voci.push({
      nome: b.toString("utf-8", p + 46, p + 46 + lenNome),
      metodo: b.readUInt16LE(p + 10),
      data: b.readUInt32LE(p + 12),
      crc: b.readUInt32LE(p + 16),
      dimNon: b.readUInt32LE(p + 24),
      dati: b.subarray(inizio, inizio + b.readUInt32LE(p + 20)),
    });
    p += 46 + lenNome + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return voci;
}

function scriviZip(voci: Voce[]): Buffer {
  const parti: Buffer[] = [];
  const indice: Buffer[] = [];
  let posizione = 0;
  for (const v of voci) {
    const nome = Buffer.from(v.nome, "utf-8");
    const locale = Buffer.alloc(30);
    locale.writeUInt32LE(0x04034b50, 0);
    locale.writeUInt16LE(20, 4);
    locale.writeUInt16LE(0x0800, 6);
    locale.writeUInt16LE(v.metodo, 8);
    locale.writeUInt32LE(v.data, 10);
    locale.writeUInt32LE(v.crc, 14);
    locale.writeUInt32LE(v.dati.length, 18);
    locale.writeUInt32LE(v.dimNon, 22);
    locale.writeUInt16LE(nome.length, 26);
    const centrale = Buffer.alloc(46);
    centrale.writeUInt32LE(0x02014b50, 0);
    centrale.writeUInt16LE(20, 4);
    centrale.writeUInt16LE(20, 6);
    centrale.writeUInt16LE(0x0800, 8);
    centrale.writeUInt16LE(v.metodo, 10);
    centrale.writeUInt32LE(v.data, 12);
    centrale.writeUInt32LE(v.crc, 16);
    centrale.writeUInt32LE(v.dati.length, 20);
    centrale.writeUInt32LE(v.dimNon, 24);
    centrale.writeUInt16LE(nome.length, 28);
    centrale.writeUInt32LE(posizione, 42);
    parti.push(locale, nome, v.dati);
    indice.push(centrale, nome);
    posizione += 30 + nome.length + v.dati.length;
  }
  const dir = Buffer.concat(indice);
  const fine = Buffer.alloc(22);
  fine.writeUInt32LE(0x06054b50, 0);
  fine.writeUInt16LE(voci.length, 8);
  fine.writeUInt16LE(voci.length, 10);
  fine.writeUInt32LE(dir.length, 12);
  fine.writeUInt32LE(posizione, 16);
  return Buffer.concat([...parti, dir, fine]);
}

function apri(v: Voce): string {
  return (v.metodo === 8 ? inflateRawSync(v.dati) : v.dati).toString("utf-8");
}

const xml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const testoXml = (t: string) => t.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attributo = (tag: string, nome: string) => new RegExp(`\\s${nome}="([^"]*)"`).exec(tag)?.[1] ?? null;

function numeroColonna(lettere: string): number {
  return [...lettere].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
}
function lettereColonna(n: number): string {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// Percorso dentro lo zip di ogni foglio, per nome.
function percorsiFogli(voci: Voce[]): Map<string, Voce> {
  const trova = (n: string) => {
    const v = voci.find((x) => x.nome === n);
    if (!v) throw new Error(`Il file Excel non ha la parte ${n}.`);
    return v;
  };
  const rel = new Map<string, string>();
  for (const m of apri(trova("xl/_rels/workbook.xml.rels")).matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attributo(m[0], "Id");
    const t = attributo(m[0], "Target");
    if (id && t) rel.set(id, t.startsWith("/") ? t.slice(1) : `xl/${t}`);
  }
  const out = new Map<string, Voce>();
  for (const m of apri(trova("xl/workbook.xml")).matchAll(/<sheet\b[^>]*>/g)) {
    const nome = attributo(m[0], "name");
    const percorso = rel.get(attributo(m[0], "r:id") ?? "");
    if (nome && percorso) out.set(testoXml(nome).trim().toUpperCase(), trova(percorso));
  }
  return out;
}

// Colonna con intestazione "SKU" nella prima riga del foglio.
function colonnaSku(foglio: string, condivise: string[]): number {
  const prima = /<row\b[^>]*>([\s\S]*?)<\/row>/.exec(foglio)?.[1] ?? "";
  for (const m of prima.matchAll(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)) {
    const tag = m[0].slice(0, m[0].indexOf(">") + 1);
    let valore = "";
    if (attributo(tag, "t") === "s") valore = condivise[Number(/<v>(\d+)<\/v>/.exec(m[0])?.[1])] ?? "";
    else valore = testoXml([...m[0].matchAll(/<(?:t|v)\b[^>]*>([\s\S]*?)<\/(?:t|v)>/g)].map((x) => x[1]).join(""));
    if (valore.trim().toUpperCase() === "SKU") return numeroColonna(/^[A-Z]+/.exec(attributo(tag, "r") ?? "")?.[0] ?? "");
  }
  throw new Error("Colonna SKU non trovata nel file Excel.");
}

function scriviCella(foglio: string, colonna: number, riga: number, codice: string): string {
  const rif = `${lettereColonna(colonna)}${riga}`;
  const reRiga = new RegExp(`<row\\b[^>]*\\sr="${riga}"[^>]*?(?:/>|>[\\s\\S]*?</row>)`);
  const trovata = reRiga.exec(foglio);
  if (!trovata) throw new Error(`Riga ${riga} non trovata nel file Excel.`);
  let blocco = trovata[0];
  if (blocco.endsWith("/>") && !blocco.includes("</row>")) blocco = `${blocco.slice(0, -2)}></row>`;
  const celle = [...blocco.matchAll(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)];
  const rifDi = (c: string) => attributo(c.slice(0, c.indexOf(">") + 1), "r") ?? "";
  const esistente = celle.find((c) => rifDi(c[0]) === rif);
  const stile = esistente ? attributo(esistente[0].slice(0, esistente[0].indexOf(">") + 1).replace(/\/>$/, ">"), "s") : null;
  const nuova = `<c r="${rif}"${stile ? ` s="${stile}"` : ""} t="inlineStr"><is><t>${xml(codice)}</t></is></c>`;
  if (esistente) {
    if (esistente[0].includes("<f")) throw new Error(`La cella ${rif} contiene una formula: codice non scritto.`);
    blocco = blocco.slice(0, esistente.index) + nuova + blocco.slice(esistente.index! + esistente[0].length);
  } else {
    const dopo = celle.find((c) => numeroColonna(/^[A-Z]+/.exec(rifDi(c[0]))?.[0] ?? "") > colonna);
    const punto = dopo ? dopo.index! : blocco.lastIndexOf("</row>");
    blocco = blocco.slice(0, punto) + nuova + blocco.slice(punto);
  }
  return foglio.slice(0, trovata.index) + blocco + foglio.slice(trovata.index + trovata[0].length);
}

export function scriviCodiciInExcel(file: Buffer, codici: CodiceDaScrivere[]): Buffer {
  const voci = leggiVoci(file);
  const fogli = percorsiFogli(voci);
  const sst = voci.find((v) => v.nome === "xl/sharedStrings.xml");
  const condivise = sst
    ? [...apri(sst).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => testoXml([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join("")))
    : [];
  for (const nomeFoglio of new Set(codici.map((c) => c.foglio))) {
    const voce = fogli.get(nomeFoglio.toUpperCase());
    if (!voce) throw new Error(`Foglio "${nomeFoglio}" non trovato nel file Excel.`);
    let testo = apri(voce);
    const colonna = colonnaSku(testo, condivise);
    for (const c of codici.filter((x) => x.foglio === nomeFoglio)) testo = scriviCella(testo, colonna, c.riga, c.skuCode);
    const dati = Buffer.from(testo, "utf-8");
    voce.crc = crc32(dati);
    voce.dimNon = dati.length;
    voce.metodo = 8;
    voce.dati = deflateRawSync(dati);
  }
  return scriviZip(voci);
}
