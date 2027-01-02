-- One Sampledge account for every application. Only adds columns and tables; the existing SampGuard links keep working.
ALTER TABLE "OidcState" ADD COLUMN "browserHash" TEXT, ADD COLUMN "returnTo" TEXT, ADD COLUMN "linkUserId" TEXT;
ALTER TABLE "UserIdentity" ADD COLUMN "issuer" TEXT;
UPDATE "UserIdentity" SET "issuer" = (SELECT "issuer" FROM "SampGuardConfig" WHERE "id" = 1) WHERE "provider" = 'SAMPGUARD';
ALTER TABLE "Session" ADD COLUMN "idpSid" TEXT, ADD COLUMN "idTokenEnc" TEXT;
CREATE INDEX "Session_idpSid_idx" ON "Session"("idpSid");
ALTER TABLE "SampGuardConfig" ADD COLUMN "newAccounts" TEXT NOT NULL DEFAULT 'approval', ADD COLUMN "buttons" JSONB NOT NULL DEFAULT '[]';
CREATE TABLE "IdentityState" (
  "issuer" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL,
  "at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "IdentityState_pkey" PRIMARY KEY ("issuer", "subject")
);
CREATE TABLE "IdentityPending" (
  "tokenHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "issuer" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "idpSid" TEXT,
  "idTokenEnc" TEXT,
  "remember" BOOLEAN NOT NULL DEFAULT false,
  "returnTo" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "IdentityPending_pkey" PRIMARY KEY ("tokenHash")
);
