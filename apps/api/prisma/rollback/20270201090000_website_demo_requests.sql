-- Takes the migration back. The answers in these columns are lost.
ALTER TABLE "SiteEnquiry"
  DROP COLUMN IF EXISTS "country",
  DROP COLUMN IF EXISTS "industry",
  DROP COLUMN IF EXISTS "wishDate",
  DROP COLUMN IF EXISTS "wishTime",
  DROP COLUMN IF EXISTS "timeZone",
  DROP COLUMN IF EXISTS "landing",
  DROP COLUMN IF EXISTS "source";
