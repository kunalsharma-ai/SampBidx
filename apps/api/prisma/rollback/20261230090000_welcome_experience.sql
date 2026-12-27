-- Takes the Welcome Experience out again: its settings, own choices and pictures. The texts of the earlier greeting are still stored.
UPDATE "SystemState" SET "settings" = "settings" - 'welcome';
UPDATE "User" SET "preferences" = "preferences" - 'welcome' WHERE "preferences" ? 'welcome';
DELETE FROM "Attachment" WHERE "scope" = 'welcome';
UPDATE "Plan" SET "features" = array_remove("features", 'welcome_experience');
UPDATE "Tenant" SET "extraFeatures" = array_remove("extraFeatures", 'welcome_experience'), "removedFeatures" = array_remove("removedFeatures", 'welcome_experience');
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261230090000_welcome_experience';
