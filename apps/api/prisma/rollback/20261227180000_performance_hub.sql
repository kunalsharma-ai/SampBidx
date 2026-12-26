-- Takes the Revenue & Performance Hub out again. Its records (owners, revenue entries, commissions, incentives, targets, rankings) are deleted: make a backup first.
DROP TABLE IF EXISTS "RelationshipOwner", "OwnershipChange", "RevenueEntry", "CommissionRule", "CommissionStatement", "IncentiveProgram", "IncentiveAward", "PerformanceTarget", "RankingFormula", "RankingPeriod", "BadgeDefinition", "RecognitionAward", "PerformanceEvent";
DROP INDEX IF EXISTS "Rfq_tenantId_relationshipOwnerId_idx";
ALTER TABLE "Rfq" DROP COLUMN IF EXISTS "relationshipOwnerId", DROP COLUMN IF EXISTS "estimatedValue", DROP COLUMN IF EXISTS "expectedRevenue";
ALTER TABLE "Bid" DROP COLUMN IF EXISTS "relationshipOwnerId";
ALTER TABLE "Company" DROP COLUMN IF EXISTS "relationshipOwnerId";
UPDATE "Tenant" SET "settings" = "settings" - 'performance' WHERE "settings" ? 'performance';
UPDATE "Plan" SET "features" = ARRAY(SELECT f FROM unnest("features") f WHERE f NOT IN ('rp','rp_people','rp_portfolio','rp_company','rp_money','rp_owners','rp_ownership','rp_revenue','rp_targets','rp_commissions','rp_incentives','rp_ranking','rp_export','rp_export_money'));
UPDATE "Tenant" SET "extraFeatures" = ARRAY(SELECT f FROM unnest("extraFeatures") f WHERE f NOT IN ('rp','rp_people','rp_portfolio','rp_company','rp_money','rp_owners','rp_ownership','rp_revenue','rp_targets','rp_commissions','rp_incentives','rp_ranking','rp_export','rp_export_money'));
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261227180000_performance_hub';
