-- Undoes 20261226110000_predefined_lists. Run it before the rollbacks of the older migrations:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f prisma/rollback/20261226110000_predefined_lists.sql
-- Company type, size, state, city and time zone and the department of contacts are lost. Entries that people added to the newer lists are lost too.
DELETE FROM "MasterItem" WHERE "origin" = 'PREDEFINED' OR "list" IN ('departments', 'states', 'cities', 'timeZones', 'emailPatterns', 'companyTypes', 'companySizes', 'businessCategories', 'paymentTerms', 'vendorTypes', 'engagementTypes');
ALTER TABLE "Tenant" DROP COLUMN "masterListsVersion";
ALTER TABLE "Company" DROP COLUMN "entityType", DROP COLUMN "companySize", DROP COLUMN "state", DROP COLUMN "city", DROP COLUMN "timeZone";
DROP TABLE "Place";
ALTER TABLE "Contact" DROP COLUMN "department";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261226110000_predefined_lists';
