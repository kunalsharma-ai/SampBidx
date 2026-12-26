-- Takes the permissions of Analytics & Business Intelligence out of the plans again. No records are touched.
UPDATE "Plan" SET "features" = ARRAY(SELECT f FROM unnest("features") f WHERE f NOT IN ('bi','bi_overview','bi_bids','bi_vendors','bi_costing','bi_revenue','bi_projects','bi_tat','bi_people','bi_clients'));
UPDATE "Tenant" SET "extraFeatures" = ARRAY(SELECT f FROM unnest("extraFeatures") f WHERE f NOT IN ('bi','bi_overview','bi_bids','bi_vendors','bi_costing','bi_revenue','bi_projects','bi_tat','bi_people','bi_clients'));
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261226180000_analytics_bi';
