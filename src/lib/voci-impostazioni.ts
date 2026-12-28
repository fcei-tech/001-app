// Voci del menu "Impostazioni": un solo elenco, uguale in tutte le pagine.
// Raggruppate per SCOPO (2026-12-28): vendita, magazzino, scheda sku,
// controlli e copie, aiuto. Gli indirizzi non cambiano. "icona" e' il nome di un'icona lucide
// (vedi sezioni-laterali.tsx); "pericolo" colora la voce di rosso.
export type VoceImpostazioni = { href: string; etichetta: string; icona: string; pericolo?: boolean };
export type GruppoImpostazioni = { titolo: string; voci: VoceImpostazioni[] };

export const GRUPPI_IMPOSTAZIONI: GruppoImpostazioni[] = [
  {
    titolo: "Vendita",
    voci: [
      { href: "/archivi/portali", etichetta: "Portali", icona: "store" },
      { href: "/archivi/regole-prezzi", etichetta: "Regole prezzi", icona: "euro" },
    ],
  },
  {
    titolo: "Magazzino",
    voci: [
      { href: "/archivi/proprietari", etichetta: "Proprietari", icona: "users" },
      { href: "/archivi/depositi", etichetta: "Depositi", icona: "warehouse" },
    ],
  },
  {
    titolo: "Scheda sku",
    voci: [
      { href: "/archivi/tag", etichetta: "Tag", icona: "tags" },
      { href: "/archivi/campi-sku", etichetta: "Campi personalizzati", icona: "list-plus" },
    ],
  },
  {
    titolo: "Controlli e copie",
    voci: [
      { href: "/sistema/controllo-dati", etichetta: "Controllo dati", icona: "shield-check" },
      { href: "/sistema/pulizia", etichetta: "Pulizia dati", icona: "eraser" },
      { href: "/sistema/dati", etichetta: "Copie di sicurezza", icona: "database-backup" },
      { href: "/sistema/zona-pericolo", etichetta: "Zona pericolo", icona: "triangle-alert", pericolo: true },
    ],
  },
  {
    titolo: "Aiuto",
    voci: [{ href: "/sistema/collegamenti", etichetta: "Collegamenti e guida", icona: "life-buoy" }],
  },
];
