-- Takes the control centre out again. What the Console switched off for everyone or for a company under Features and Permissions stays off;
-- rules for workspaces, roles, people, pages, forms and fields, added fields with their values and the history are deleted.
DROP TABLE IF EXISTS "ControlNode", "ControlRule", "ControlChange", "CustomField", "CustomValue", "CentralEntry";
UPDATE "Plan" SET "features" = array(SELECT unnest("features") EXCEPT SELECT unnest(ARRAY['quick_calc', 'company_logos', 'api_access', 'currency_rates', 'mail_inbox']));
UPDATE "Tenant" SET "extraFeatures" = array(SELECT unnest("extraFeatures") EXCEPT SELECT unnest(ARRAY['quick_calc', 'company_logos', 'api_access', 'currency_rates', 'mail_inbox'])),
  "removedFeatures" = array(SELECT unnest("removedFeatures") EXCEPT SELECT unnest(ARRAY['quick_calc', 'company_logos', 'api_access', 'currency_rates', 'mail_inbox'])),
  "featureLimits" = "featureLimits" - ARRAY['quick_calc', 'company_logos', 'api_access', 'currency_rates', 'mail_inbox'];
UPDATE "User" SET "access" = "access" - ARRAY['quick_calc', 'company_logos', 'api_access', 'currency_rates', 'mail_inbox'];
UPDATE "AccessTemplate" SET "access" = "access" - ARRAY['quick_calc', 'company_logos', 'api_access', 'currency_rates', 'mail_inbox'];
DELETE FROM "Feature" WHERE "key" IN ('quick_calc', 'company_logos', 'api_access', 'currency_rates', 'mail_inbox');
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261228200000_feature_control';
