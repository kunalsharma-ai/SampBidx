-- Removes the Workflow & Process Guide with own workflows, stages confirmed by hand and Getting Started: make a backup first. No bid is touched.
DROP TABLE IF EXISTS "GuideStep";
DROP TABLE IF EXISTS "ProcessMark";
DROP TABLE IF EXISTS "ProcessPin";
DROP TABLE IF EXISTS "ProcessVersion";
DROP TABLE IF EXISTS "ProcessWorkflow";
DO $$ DECLARE k TEXT; BEGIN
  FOREACH k IN ARRAY ARRAY['process_guide', 'process_analytics', 'process_config'] LOOP
    UPDATE "Plan" SET "features" = array_remove("features", k);
    UPDATE "Tenant" SET "extraFeatures" = array_remove("extraFeatures", k), "removedFeatures" = array_remove("removedFeatures", k), "featureLimits" = "featureLimits" - k;
    UPDATE "User" SET "access" = "access" - k;
    UPDATE "AccessTemplate" SET "access" = "access" - k;
    DELETE FROM "Feature" WHERE "key" = k;
  END LOOP;
END $$;
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270101090000_process_guide';
