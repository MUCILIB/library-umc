ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "study_program" varchar(255);
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "address" text;
