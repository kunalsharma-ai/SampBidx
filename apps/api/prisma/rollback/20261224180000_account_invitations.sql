-- Undoes 20261224180000_account_invitations. Run it before the rollback of 20261224120000_universal_roles:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f prisma/rollback/20261224180000_account_invitations.sql
-- People who had not activated their account yet have no password: give them one with "Reset password" in the older version.
-- The corrected SMTP encryption settings stay; they mean the same in the older version.
DROP TABLE "ActivationLink";
DROP INDEX "EmailLog_userId_createdAt_idx";
DROP INDEX "EmailLog_kind_createdAt_idx";
ALTER TABLE "EmailLog" DROP COLUMN "userId", DROP COLUMN "templateKey";
ALTER TABLE "User" DROP COLUMN "activatedAt";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224180000_account_invitations';
