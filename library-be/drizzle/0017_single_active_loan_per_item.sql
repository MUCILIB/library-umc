-- Enforce 1 item/exemplar can only have at most 1 active or pending loan at a time
CREATE UNIQUE INDEX IF NOT EXISTS "loan_single_active_item_idx"
ON "loans" ("item_id")
WHERE "status" IN ('pending', 'approved', 'extended') AND "deleted_at" IS NULL;
