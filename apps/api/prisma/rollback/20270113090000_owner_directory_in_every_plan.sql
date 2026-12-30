UPDATE "Feature" SET "dependsOn" = ARRAY['rp'] WHERE "key" = 'rp_owners' AND "dependsOn" = ARRAY['rfqs'];
