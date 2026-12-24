-- Undoes 20261224190000_subscription_expiry. Run it before the rollbacks of the older migrations of 24 December 2026:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f prisma/rollback/20261224190000_subscription_expiry.sql
-- End dates, renewals and the audit log stay. The rules, clients' own rules and unlock dates are lost.
-- The older version has no grace period: clients in theirs are locked again.
DROP TABLE "SubscriptionNotice";
DROP TABLE "SubscriptionState";
UPDATE "SystemState" SET "settings" = "settings" - 'subscription';
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224190000_subscription_expiry';
