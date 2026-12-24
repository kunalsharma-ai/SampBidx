-- New accounts are activated by their owner through a link sent by e-mail. Existing accounts stay as they are.
ALTER TABLE "User" ADD COLUMN "activatedAt" TIMESTAMP(3);
UPDATE "User" SET "activatedAt" = COALESCE("passwordChangedAt", "createdAt");

ALTER TABLE "EmailLog" ADD COLUMN "userId" TEXT, ADD COLUMN "templateKey" TEXT;
CREATE INDEX "EmailLog_userId_createdAt_idx" ON "EmailLog"("userId", "createdAt");
CREATE INDEX "EmailLog_kind_createdAt_idx" ON "EmailLog"("kind", "createdAt");

CREATE TABLE "ActivationLink" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "userId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL DEFAULT 'INVITE',
  "tokenHash" TEXT NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "revokedById" TEXT,
  "resends" INTEGER NOT NULL DEFAULT 0,
  "expiryNotifiedAt" TIMESTAMP(3),
  "emailLogId" TEXT,
  CONSTRAINT "ActivationLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ActivationLink_tokenHash_key" ON "ActivationLink"("tokenHash");
CREATE INDEX "ActivationLink_userId_createdAt_idx" ON "ActivationLink"("userId", "createdAt");
CREATE INDEX "ActivationLink_purpose_expiresAt_idx" ON "ActivationLink"("purpose", "expiresAt");
CREATE INDEX "ActivationLink_tenantId_idx" ON "ActivationLink"("tenantId");

-- "SSL" and "TLS" always meant the same: encryption from the start. On ports that start plain that can never work.
UPDATE "SmtpConfig" SET "encryption" = CASE WHEN "port" = 465 THEN 'SSL' WHEN "port" IN (25, 587, 2525) THEN 'STARTTLS' WHEN "encryption" = 'STARTTLS' THEN 'STARTTLS' ELSE 'SSL' END;
