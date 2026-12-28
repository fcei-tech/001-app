// Scrittura di uno zip senza compressione (le foto sono gia' compresse).
const TABELLA = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(dati: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < dati.length; i++) c = TABELLA[(c ^ dati[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function creaZip(file: { nome: string; dati: Uint8Array }[]): Buffer {
  const parti: Buffer[] = [];
  const indice: Buffer[] = [];
  let posizione = 0;
  for (const f of file) {
    const nome = Buffer.from(f.nome, "utf-8");
    const crc = crc32(f.dati);
    const locale = Buffer.alloc(30);
    locale.writeUInt32LE(0x04034b50, 0);
    locale.writeUInt16LE(20, 4);
    locale.writeUInt16LE(0x0800, 6);
    locale.writeUInt16LE(0x21, 12);
    locale.writeUInt32LE(crc, 14);
    locale.writeUInt32LE(f.dati.length, 18);
    locale.writeUInt32LE(f.dati.length, 22);
    locale.writeUInt16LE(nome.length, 26);
    const centrale = Buffer.alloc(46);
    centrale.writeUInt32LE(0x02014b50, 0);
    centrale.writeUInt16LE(20, 4);
    centrale.writeUInt16LE(20, 6);
    centrale.writeUInt16LE(0x0800, 8);
    centrale.writeUInt16LE(0x21, 14);
    centrale.writeUInt32LE(crc, 16);
    centrale.writeUInt32LE(f.dati.length, 20);
    centrale.writeUInt32LE(f.dati.length, 24);
    centrale.writeUInt16LE(nome.length, 28);
    centrale.writeUInt32LE(posizione, 42);
    parti.push(locale, nome, Buffer.from(f.dati));
    indice.push(centrale, nome);
    posizione += 30 + nome.length + f.dati.length;
  }
  const dir = Buffer.concat(indice);
  const fine = Buffer.alloc(22);
  fine.writeUInt32LE(0x06054b50, 0);
  fine.writeUInt16LE(file.length, 8);
  fine.writeUInt16LE(file.length, 10);
  fine.writeUInt32LE(dir.length, 12);
  fine.writeUInt32LE(posizione, 16);
  return Buffer.concat([...parti, dir, fine]);
}
