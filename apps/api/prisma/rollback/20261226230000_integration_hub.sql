-- Removes the list of incoming requests, the API keys and the added settings. Bids, clients, vendors and submissions stay.
DROP TABLE IF EXISTS "IncomingRfq";
DROP TABLE IF EXISTS "IntegrationApiKey";
ALTER TABLE "IntegrationConnection" DROP COLUMN IF EXISTS "syncingSince", DROP COLUMN IF EXISTS "lastFailureAt", DROP COLUMN IF EXISTS "lastFailureCode", DROP COLUMN IF EXISTS "disconnectedAt", DROP COLUMN IF EXISTS "mapping";
ALTER TABLE "OnboardingIntegration" DROP COLUMN IF EXISTS "fieldRules", DROP COLUMN IF EXISTS "browserToken", DROP COLUMN IF EXISTS "browserOrigins";
UPDATE "ProjectTracking" SET "pushStatus" = 'PUSH_FAILED' WHERE "pushStatus" = 'PUSHING';
ALTER TABLE "ProjectTracking" DROP COLUMN IF EXISTS "pushingSince", DROP COLUMN IF EXISTS "pushAttempts", DROP COLUMN IF EXISTS "pushNextAt", DROP COLUMN IF EXISTS "pushError", DROP COLUMN IF EXISTS "releasedById", DROP COLUMN IF EXISTS "releasedAt";
UPDATE "OnboardingSubmission" SET "status" = 'REJECTED' WHERE "status" = 'DUPLICATE';
