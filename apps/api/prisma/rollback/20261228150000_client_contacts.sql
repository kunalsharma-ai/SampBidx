-- Takes the contact directory out again. Names, e-mails, phones, designations and departments stay. The added details, inactive marks, contact histories and the recipients chosen on bids are deleted.
DROP TABLE IF EXISTS "BidRecipient", "ContactChange";
DROP INDEX IF EXISTS "Contact_tenantId_email_idx";
ALTER TABLE "Contact" DROP COLUMN IF EXISTS "altEmail", DROP COLUMN IF EXISTS "altPhone", DROP COLUMN IF EXISTS "whatsapp", DROP COLUMN IF EXISTS "location", DROP COLUMN IF EXISTS "notes", DROP COLUMN IF EXISTS "category", DROP COLUMN IF EXISTS "status", DROP COLUMN IF EXISTS "inactiveAt", DROP COLUMN IF EXISTS "inactiveReason", DROP COLUMN IF EXISTS "createdById", DROP COLUMN IF EXISTS "updatedAt";
UPDATE "Plan" SET "features" = array_remove("features", 'client_contacts');
UPDATE "Tenant" SET "extraFeatures" = array_remove("extraFeatures", 'client_contacts'), "removedFeatures" = array_remove("removedFeatures", 'client_contacts'), "featureLimits" = "featureLimits" - 'client_contacts';
UPDATE "User" SET "access" = "access" - 'client_contacts';
UPDATE "AccessTemplate" SET "access" = "access" - 'client_contacts';
UPDATE "Tenant" t SET "roleAccess" = (SELECT jsonb_object_agg(l.key, l.value - 'client_contacts') FROM jsonb_each(t."roleAccess") AS l(key, value))
WHERE jsonb_typeof("roleAccess") = 'object' AND "roleAccess" <> '{}'::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_each(t."roleAccess") AS x(key, value) WHERE jsonb_typeof(x.value) <> 'object');
DELETE FROM "Feature" WHERE "key" = 'client_contacts';
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261228150000_client_contacts';
