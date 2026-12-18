-- Venduti da chiudere (2026-12-18): due colonne nuove e facoltative su batch_lotti.
-- Nessun dato esistente cambia (tutte NULL). Sicura da rieseguire.
ALTER TABLE "batch_lotti" ADD COLUMN IF NOT EXISTS "esito_data" timestamp;--> statement-breakpoint
ALTER TABLE "batch_lotti" ADD COLUMN IF NOT EXISTS "chiuso_at" timestamp;
