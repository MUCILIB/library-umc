WITH ranked_active_loans AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "item_id"
      ORDER BY
        CASE
          WHEN "status" = 'extended' THEN 0
          WHEN "status" = 'approved' THEN 1
          ELSE 2
        END,
        "created_at" DESC,
        "id" DESC
    ) AS rn
  FROM "loans"
  WHERE "status" IN ('pending', 'approved', 'extended')
    AND "deleted_at" IS NULL
)
UPDATE "loans"
SET "status" = 'rejected',
    "updated_at" = NOW()
FROM ranked_active_loans
WHERE "loans"."id" = ranked_active_loans."id"
  AND ranked_active_loans.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS "loan_single_active_item_idx"
ON "loans" ("item_id")
WHERE "status" IN ('pending', 'approved', 'extended') AND "deleted_at" IS NULL;
