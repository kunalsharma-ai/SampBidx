-- Takes the terms engine out again. Clauses keep their published text; templates, rules, exceptions, history and stored terms PDFs are lost.
DROP TABLE "TermsDocument"; DROP TABLE "TermsException"; DROP TABLE "TermsChange"; DROP TABLE "TermsRule"; DROP TABLE "TermsTemplate";
DELETE FROM "TermsDoc" WHERE "seedKey" IS NOT NULL OR "category" = 'general';
DROP INDEX "TermsDoc_tenantId_ref_key";
ALTER TABLE "TermsDoc" DROP COLUMN "ref", DROP COLUMN "audience", DROP COLUMN "section", DROP COLUMN "apply", DROP COLUMN "when", DROP COLUMN "priority", DROP COLUMN "active", DROP COLUMN "replaces", DROP COLUMN "draft", DROP COLUMN "updatedById", DROP COLUMN "approvedById", DROP COLUMN "approvedAt", DROP COLUMN "seedKey";
ALTER TABLE "Tenant" DROP COLUMN "termsSeededAt";
ALTER TABLE "ScheduledSend" DROP COLUMN "attachTerms";
ALTER TABLE "QuoteVersion" DROP COLUMN "terms";
DELETE FROM "Counter" WHERE "name" IN ('terms_clause', 'terms_template', 'terms_rule') OR "name" LIKE 'terms_document:%';
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261229090000_terms_engine';
