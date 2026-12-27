-- Removes Quick Notes with every note people wrote: make a backup first. Nothing else is touched.
DROP TABLE IF EXISTS "QuickNote";
UPDATE "Plan" SET "features" = array_remove("features", 'quick_notes');
UPDATE "Tenant" SET "extraFeatures" = array_remove("extraFeatures", 'quick_notes'), "removedFeatures" = array_remove("removedFeatures", 'quick_notes'), "featureLimits" = "featureLimits" - 'quick_notes';
UPDATE "User" SET "access" = "access" - 'quick_notes';
UPDATE "AccessTemplate" SET "access" = "access" - 'quick_notes';
DELETE FROM "Feature" WHERE "key" = 'quick_notes';
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261231090000_quick_notes';
