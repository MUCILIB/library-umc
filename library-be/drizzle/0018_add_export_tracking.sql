ALTER TABLE "bibliographies" ADD COLUMN IF NOT EXISTS "last_exported_at" timestamp;
ALTER TABLE "bibliographies" ADD COLUMN IF NOT EXISTS "export_count" integer DEFAULT 0 NOT NULL;

ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "last_exported_at" timestamp;
ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "export_count" integer DEFAULT 0 NOT NULL;
