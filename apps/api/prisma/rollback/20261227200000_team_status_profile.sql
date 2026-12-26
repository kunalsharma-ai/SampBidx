-- Takes Team Status and My Profile out again. Names, designations, departments and phone numbers stay on the accounts; pictures, banners, certificates and the rest of the profiles are deleted.
DELETE FROM "Attachment" WHERE "scope" IN ('profile_photo', 'profile_banner', 'profile_certificate');
DROP TABLE IF EXISTS "Profile", "Presence";
ALTER TABLE "Session" DROP COLUMN IF EXISTS "beatAt", DROP COLUMN IF EXISTS "activeAt";
UPDATE "Plan" SET "features" = array_remove(array_remove("features", 'team_status'), 'team_profiles');
UPDATE "Tenant" SET "extraFeatures" = array_remove(array_remove("extraFeatures", 'team_status'), 'team_profiles'), "removedFeatures" = array_remove(array_remove("removedFeatures", 'team_status'), 'team_profiles');
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261227200000_team_status_profile';
