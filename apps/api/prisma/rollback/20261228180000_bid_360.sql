-- Takes the 360° dashboard of a bid out again. Nothing else changes: it holds no data of its own.
UPDATE "Plan" SET "features" = (SELECT coalesce(array_agg(f), ARRAY[]::TEXT[]) FROM unnest("features") f WHERE f NOT LIKE 'bid_360%');
UPDATE "Tenant" SET "extraFeatures" = (SELECT coalesce(array_agg(f), ARRAY[]::TEXT[]) FROM unnest("extraFeatures") f WHERE f NOT LIKE 'bid_360%'), "removedFeatures" = (SELECT coalesce(array_agg(f), ARRAY[]::TEXT[]) FROM unnest("removedFeatures") f WHERE f NOT LIKE 'bid_360%');
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261228180000_bid_360';
