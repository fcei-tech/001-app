-- Esiti dei lotti sul portale (2026-12-16): colonne nuove e facoltative su batch_lotti.
-- Nessun dato esistente cambia (tutte NULL). Sicura da rieseguire.
ALTER TABLE "batch_lotti" ADD COLUMN IF NOT EXISTS "esito" text;--> statement-breakpoint
ALTER TABLE "batch_lotti" ADD COLUMN IF NOT EXISTS "esito_fonte" text;--> statement-breakpoint
ALTER TABLE "batch_lotti" ADD COLUMN IF NOT EXISTS "esito_at" timestamp;--> statement-breakpoint
ALTER TABLE "batch_lotti" ADD COLUMN IF NOT EXISTS "numero_lotto_portale" text;--> statement-breakpoint
ALTER TABLE "batch_lotti" ADD COLUMN IF NOT EXISTS "esito_prezzo" numeric(10, 2);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "batch_lotti_numero_lotto_idx" ON "batch_lotti" USING btree ("numero_lotto_portale");
