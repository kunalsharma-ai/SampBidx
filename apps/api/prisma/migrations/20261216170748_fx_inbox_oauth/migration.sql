-- AlterTable
ALTER TABLE "SmtpConfig" ADD COLUMN     "authType" TEXT NOT NULL DEFAULT 'PASSWORD',
ADD COLUMN     "oauthAccount" TEXT,
ADD COLUMN     "oauthClientId" TEXT,
ADD COLUMN     "oauthClientSecretEnc" TEXT,
ADD COLUMN     "oauthConnectedAt" TIMESTAMP(3),
ADD COLUMN     "oauthProvider" TEXT,
ADD COLUMN     "oauthRefreshTokenEnc" TEXT,
ADD COLUMN     "oauthTenant" TEXT;

-- CreateTable
CREATE TABLE "OAuthState" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OAuthState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailboxConfig" (
    "tenantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "authType" TEXT NOT NULL DEFAULT 'PASSWORD',
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL DEFAULT 993,
    "username" TEXT NOT NULL,
    "passwordEnc" TEXT,
    "folder" TEXT NOT NULL DEFAULT 'INBOX',
    "pollMinutes" INTEGER NOT NULL DEFAULT 5,
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uidValidity" TEXT,
    "lastUid" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'NOT_TESTED',
    "lastError" TEXT,
    "lastTestedAt" TIMESTAMP(3),
    "lastPolledAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailboxConfig_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "InboundEmail" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "inReplyTo" TEXT,
    "fromEmail" TEXT NOT NULL,
    "fromName" TEXT,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "matchedBy" TEXT,
    "bidId" TEXT,
    "remarkId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboundEmail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExchangeRate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "base" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "rate" DECIMAL(24,10) NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InboundEmail_tenantId_status_receivedAt_idx" ON "InboundEmail"("tenantId", "status", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "InboundEmail_tenantId_messageId_key" ON "InboundEmail"("tenantId", "messageId");

-- CreateIndex
CREATE INDEX "ExchangeRate_tenantId_base_currency_effectiveDate_idx" ON "ExchangeRate"("tenantId", "base", "currency", "effectiveDate");

-- CreateIndex
CREATE UNIQUE INDEX "ExchangeRate_tenantId_base_currency_effectiveDate_key" ON "ExchangeRate"("tenantId", "base", "currency", "effectiveDate");

