-- Analytics & Business Intelligence: one permission for the section and one for each page of it.
-- A plan that already includes the feature a page builds on also gets the page. Nothing is added to other plans. No table changes.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('bi','reports'),('bi','lost_analysis'),('bi_overview','reports'),('bi_bids','reports'),('bi_vendors','vendors'),('bi_costing','bids'),('bi_revenue','reports'),('bi_projects','pm_dashboard'),('bi_tat','tat'),('bi_people','rfqs'),('bi_clients','clients')) AS t(k, base)
  LOOP
    UPDATE "Plan" SET "features" = array_append("features", r.k) WHERE r.base = ANY("features") AND NOT (r.k = ANY("features"));
    UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", r.k) WHERE r.base = ANY("extraFeatures") AND NOT (r.k = ANY("extraFeatures"));
  END LOOP;
END $$;
