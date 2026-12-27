-- Removes responsibilities on bids, reasons for delays, kept results, appraisals and delay alerts. Bids, assignments and the activity log are not touched.
-- Appraisals and kept results cannot be calculated again: export them first if they are needed.
DROP TABLE IF EXISTS "PerformanceAlert", "PerformanceNote", "Appraisal", "PerformanceRecord", "DelayReason", "BidDuty";
UPDATE "Plan" SET "features" = ARRAY(SELECT x FROM unnest("features") AS x WHERE x <> ALL (ARRAY['emp_perf', 'emp_contribution', 'emp_compare', 'emp_reports', 'emp_alerts', 'emp_history', 'emp_appraisals', 'emp_confidential']));
UPDATE "Tenant" SET "extraFeatures" = ARRAY(SELECT x FROM unnest("extraFeatures") AS x WHERE x <> ALL (ARRAY['emp_perf', 'emp_contribution', 'emp_compare', 'emp_reports', 'emp_alerts', 'emp_history', 'emp_appraisals', 'emp_confidential'])), "removedFeatures" = ARRAY(SELECT x FROM unnest("removedFeatures") AS x WHERE x <> ALL (ARRAY['emp_perf', 'emp_contribution', 'emp_compare', 'emp_reports', 'emp_alerts', 'emp_history', 'emp_appraisals', 'emp_confidential'])), "settings" = "settings" - 'productivity' - 'performanceAlerts';
UPDATE "SystemState" SET "settings" = "settings" - 'productivity';
UPDATE "User" SET "access" = "access" - ARRAY['emp_perf', 'emp_contribution', 'emp_compare', 'emp_reports', 'emp_alerts', 'emp_history', 'emp_appraisals', 'emp_confidential'];
UPDATE "Tenant" t SET "roleAccess" = (SELECT jsonb_object_agg(l.key, l.value - ARRAY['emp_perf', 'emp_contribution', 'emp_compare', 'emp_reports', 'emp_alerts', 'emp_history', 'emp_appraisals', 'emp_confidential']) FROM jsonb_each(t."roleAccess") AS l(key, value))
  WHERE jsonb_typeof("roleAccess") = 'object' AND "roleAccess" <> '{}'::jsonb;
DELETE FROM "Feature" WHERE "key" = ANY (ARRAY['emp_perf', 'emp_contribution', 'emp_compare', 'emp_reports', 'emp_alerts', 'emp_history', 'emp_appraisals', 'emp_confidential']);
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261229090000_employee_performance';
