-- Undoes 20261225140000_service_rate_cards. Run it before the rollbacks of the older migrations:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f prisma/rollback/20261225140000_service_rate_cards.sql
-- The older version would price surveys from the cards of a service, so these cards are archived first. Bids keep their values.
UPDATE "RateCard" SET "archivedAt" = now() WHERE "service" IS NOT NULL AND "archivedAt" IS NULL;
ALTER TABLE "RateCard" DROP COLUMN "service";
DELETE FROM "MasterItem" WHERE "list" IN ('settings', 'recruitment', 'incentives', 'deliverables');
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261225140000_service_rate_cards';
