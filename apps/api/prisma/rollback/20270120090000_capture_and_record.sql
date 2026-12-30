-- Takes back 20270120090000_capture_and_record. Deletes every stored screenshot, recording and link.
CREATE OR REPLACE FUNCTION sbx_file_added() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record; most numeric; used numeric;
BEGIN
  FOR r IN SELECT "tenantId" AS t, count(*) AS n FROM fresh WHERE "tenantId" IS NOT NULL AND sbx_people_file("scope") GROUP BY 1 LOOP
    PERFORM sbx_count(r.t, 'uploadsPerMonth', r.n);
    most := COALESCE(sbx_limit(r.t, 'storageGb'), 5);
    SELECT COALESCE((SELECT sum("size") FROM "Attachment" WHERE "tenantId" = r.t), 0) + COALESCE((SELECT sum("size") FROM "LogArchive" WHERE "tenantId" = r.t), 0) INTO used;
    IF used > most * 1073741824 THEN PERFORM sbx_refuse('storageGb', most); END IF;
  END LOOP;
  RETURN NULL;
END $$;
DROP TABLE "CaptureLinkItem", "CaptureLink", "CapturePart", "Capture", "CaptureFolder", "CaptureSetting", "CaptureRules";
DROP FUNCTION sbx_capture_added(); DROP FUNCTION sbx_capture_bytes(text);
DO $$ DECLARE k TEXT; BEGIN
  FOREACH k IN ARRAY ARRAY['capture', 'capture_record', 'capture_share'] LOOP
    UPDATE "Plan" SET "features" = array_remove("features", k);
    UPDATE "Tenant" SET "extraFeatures" = array_remove("extraFeatures", k), "removedFeatures" = array_remove("removedFeatures", k), "featureLimits" = "featureLimits" - k;
    UPDATE "User" SET "access" = "access" - k;
    UPDATE "AccessTemplate" SET "access" = "access" - k;
    DELETE FROM "Feature" WHERE "key" = k;
  END LOOP;
END $$;
DELETE FROM "Notification" WHERE "category" = 'captures';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270120090000_capture_and_record';
