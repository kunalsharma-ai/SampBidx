-- Takes the migration back. Switch the Sampledge account off first. Accounts, passwords and SampGuard links stay.
DROP TABLE IF EXISTS "IdentityPending";
DROP TABLE IF EXISTS "IdentityState";
ALTER TABLE "SampGuardConfig" DROP COLUMN IF EXISTS "newAccounts", DROP COLUMN IF EXISTS "buttons";
DROP INDEX IF EXISTS "Session_idpSid_idx";
ALTER TABLE "Session" DROP COLUMN IF EXISTS "idpSid", DROP COLUMN IF EXISTS "idTokenEnc";
ALTER TABLE "UserIdentity" DROP COLUMN IF EXISTS "issuer";
ALTER TABLE "OidcState" DROP COLUMN IF EXISTS "browserHash", DROP COLUMN IF EXISTS "returnTo", DROP COLUMN IF EXISTS "linkUserId";
