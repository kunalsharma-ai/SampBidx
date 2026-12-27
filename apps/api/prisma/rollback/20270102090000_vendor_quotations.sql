-- Removes shared quotation links, the vendor form settings, evaluation, selections and the activity of requests: make a backup first.
-- Vendor requests, invitations and quotations stay, without the answers that only the new form has.
DROP TABLE IF EXISTS "EvaluationTemplate";
DROP TABLE IF EXISTS "VendorSelection";
DROP TABLE IF EXISTS "QuoteReview";
DROP TABLE IF EXISTS "QuoteEvent";
DROP TABLE IF EXISTS "QuoteSession";
DROP TABLE IF EXISTS "QuoteLink";
DROP INDEX IF EXISTS "VendorQuote_inviteId_submitKey_key";
DROP INDEX IF EXISTS "VendorQuote_tenantId_code_key";
ALTER TABLE "VendorQuote" DROP COLUMN IF EXISTS "code", DROP COLUMN IF EXISTS "details", DROP COLUMN IF EXISTS "discount", DROP COLUMN IF EXISTS "submitKey";
ALTER TABLE "VendorInvite" DROP COLUMN IF EXISTS "confirmedAt", DROP COLUMN IF EXISTS "confirmedInfo", DROP COLUMN IF EXISTS "draft", DROP COLUMN IF EXISTS "draftAt", DROP COLUMN IF EXISTS "evalAt", DROP COLUMN IF EXISTS "evalStatus", DROP COLUMN IF EXISTS "origin", DROP COLUMN IF EXISTS "revisionAskedAt", DROP COLUMN IF EXISTS "revisionUntil", DROP COLUMN IF EXISTS "seenAt", DROP COLUMN IF EXISTS "startedAt";
ALTER TABLE "VendorRfq" DROP COLUMN IF EXISTS "deliverables", DROP COLUMN IF EXISTS "evaluation", DROP COLUMN IF EXISTS "form", DROP COLUMN IF EXISTS "reminders", DROP COLUMN IF EXISTS "revisions", DROP COLUMN IF EXISTS "timeline";
-- Companies that registered themselves and were never approved become inactive vendors: the older version knows no PENDING.
UPDATE "Company" SET "vendorStatus" = 'INACTIVE' WHERE "vendorStatus" = 'PENDING';
DO $$ DECLARE k TEXT; BEGIN
  FOREACH k IN ARRAY ARRAY['vendor_links'] LOOP
    UPDATE "Plan" SET "features" = array_remove("features", k);
    UPDATE "Tenant" SET "extraFeatures" = array_remove("extraFeatures", k), "removedFeatures" = array_remove("removedFeatures", k), "featureLimits" = "featureLimits" - k;
    UPDATE "User" SET "access" = "access" - k;
    UPDATE "AccessTemplate" SET "access" = "access" - k;
    DELETE FROM "Feature" WHERE "key" = k;
  END LOOP;
END $$;
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270102090000_vendor_quotations';
