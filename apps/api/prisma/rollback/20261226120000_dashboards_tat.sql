-- Removes the dashboards' own records: TAT clocks and history, vendor priorities and activity, sync runs. Bids, vendors, requests, quotations and orders stay.
-- Projects that SAMPTREK reported without a bid cannot exist in the earlier version and are removed; SAMPTREK still has them.
DROP TABLE IF EXISTS "TatEvent", "TatNotice", "VendorActivity", "SyncRun";
DELETE FROM "ProjectTracking" WHERE "bidId" IS NULL;
DROP INDEX IF EXISTS "ProjectTracking_tenantId_externalKey_key", "ProjectTracking_tenantId_state_expectedCompletion_idx", "Company_tenantId_type_vendorStatus_vendorPriority_idx", "Rfq_tenantId_tatResult_tatDeadline_idx";
ALTER TABLE "ProjectTracking" ALTER COLUMN "bidId" SET NOT NULL, DROP COLUMN "bidRef", DROP COLUMN "clientName", DROP COLUMN "externalCreatedAt", DROP COLUMN "externalKey", DROP COLUMN "externalRef", DROP COLUMN "externalUpdatedAt", DROP COLUMN "externalUrl", DROP COLUMN "lastSyncAt", DROP COLUMN "projectManager", DROP COLUMN "state";
ALTER TABLE "Company" DROP COLUMN "audiences", DROP COLUMN "availability", DROP COLUMN "city", DROP COLUMN "panelSize", DROP COLUMN "preferredChannel", DROP COLUMN "priorityLocked", DROP COLUMN "sampleCapabilities", DROP COLUMN "specializations", DROP COLUMN "vendorPriority", DROP COLUMN "vendorStatus";
ALTER TABLE "Rfq" DROP COLUMN "tatBasis", DROP COLUMN "tatDeadline", DROP COLUMN "tatEndedAt", DROP COLUMN "tatManual", DROP COLUMN "tatMinutes", DROP COLUMN "tatOriginalAt", DROP COLUMN "tatResult", DROP COLUMN "tatRuleId", DROP COLUMN "tatRuleName", DROP COLUMN "tatStartedAt", DROP COLUMN "tatWarnAt";
ALTER TABLE "VendorInvite" DROP COLUMN "assignedToId", DROP COLUMN "channel", DROP COLUMN "dueAt", DROP COLUMN "phase", DROP COLUMN "phaseAt";
ALTER TABLE "VendorQuote" DROP COLUMN "additionalCharges", DROP COLUMN "feasibilityNote", DROP COLUMN "sampleAvailable", DROP COLUMN "taxes", DROP COLUMN "totalCost";
ALTER TABLE "VendorRfq" DROP COLUMN "methodology", DROP COLUMN "requestedCosting";
UPDATE "Plan" SET "features" = ARRAY(SELECT f FROM unnest("features") f WHERE f NOT IN ('bid_dashboard','vendor_dashboard','pm_dashboard','tat','vendor_import','dashboard_export'));
UPDATE "Tenant" SET "extraFeatures" = ARRAY(SELECT f FROM unnest("extraFeatures") f WHERE f NOT IN ('bid_dashboard','vendor_dashboard','pm_dashboard','tat','vendor_import','dashboard_export'));
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261226120000_dashboards_tat';
