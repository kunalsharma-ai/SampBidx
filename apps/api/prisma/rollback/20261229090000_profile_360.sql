-- Takes the 360 pages out again. Companies, documents and files stay. Saved commercial terms, alerts, covers and the dates and signing status of documents are deleted.
DROP TABLE IF EXISTS "CompanyTerms", "PartnerAlert";
DROP FUNCTION IF EXISTS "company_terms_keep"();
ALTER TABLE "Company" DROP COLUMN IF EXISTS "cover";
ALTER TABLE "ClientDocument" DROP COLUMN IF EXISTS "effectiveAt", DROP COLUMN IF EXISTS "expiresAt", DROP COLUMN IF EXISTS "renewalAt", DROP COLUMN IF EXISTS "signing", DROP COLUMN IF EXISTS "signedBy", DROP COLUMN IF EXISTS "counterparty", DROP COLUMN IF EXISTS "note", DROP COLUMN IF EXISTS "version", DROP COLUMN IF EXISTS "replacedById", DROP COLUMN IF EXISTS "replacedAt", DROP COLUMN IF EXISTS "updatedAt";
DO $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['client_terms', 'client_documents', 'vendor_terms', 'vendor_documents', 'vendor_bank'] LOOP
    UPDATE "Plan" SET "features" = array_remove("features", k);
    UPDATE "Tenant" SET "extraFeatures" = array_remove("extraFeatures", k), "removedFeatures" = array_remove("removedFeatures", k), "featureLimits" = "featureLimits" - k;
    UPDATE "User" SET "access" = "access" - k;
    UPDATE "AccessTemplate" SET "access" = "access" - k;
    UPDATE "Tenant" t SET "roleAccess" = (SELECT jsonb_object_agg(l.key, l.value - k) FROM jsonb_each(t."roleAccess") AS l(key, value)) WHERE jsonb_typeof("roleAccess") = 'object' AND "roleAccess" <> '{}'::jsonb;
    DELETE FROM "Feature" WHERE "key" = k;
  END LOOP;
END $$;
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261229090000_profile_360';
