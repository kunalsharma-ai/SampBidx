-- Takes back Company Setup. The logo, name, contact, address and tax number stay, because they live in "Tenant" and always did.
-- Offices, company papers, payments, the setup progress and the usage counters are deleted: export them first if they are needed.
DROP TRIGGER IF EXISTS sbx_rfq_added ON "Rfq";
DROP TRIGGER IF EXISTS sbx_report_added ON "ReportExport";
DROP TRIGGER IF EXISTS sbx_file_added ON "Attachment";
DROP TRIGGER IF EXISTS sbx_company_added ON "Company";
DROP TRIGGER IF EXISTS sbx_company_changed ON "Company";
DROP TRIGGER IF EXISTS sbx_role_taken ON "User";
DROP FUNCTION IF EXISTS sbx_rfq_added(), sbx_report_added(), sbx_file_added(), sbx_company_added(), sbx_company_changed(), sbx_role_taken();
DROP FUNCTION IF EXISTS sbx_check_companies(text, text, text[]), sbx_people_file(text), sbx_count(text, text, bigint), sbx_refuse(text, numeric), sbx_month(text), sbx_limit(text, text);
DELETE FROM "Attachment" WHERE "scope" = 'company_file';
DROP TABLE IF EXISTS "UsageNotice", "UsageCounter", "SubscriptionPayment", "CompanyFile", "CompanyOffice", "CompanyProfile";
ALTER TABLE "Plan" DROP COLUMN IF EXISTS "category", DROP COLUMN IF EXISTS "listed";
