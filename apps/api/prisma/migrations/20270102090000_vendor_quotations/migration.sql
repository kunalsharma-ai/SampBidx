-- AlterTable
ALTER TABLE "VendorRfq" ADD COLUMN     "deliverables" TEXT,
ADD COLUMN     "evaluation" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "form" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "reminders" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "revisions" TEXT NOT NULL DEFAULT 'FREE',
ADD COLUMN     "timeline" TEXT;

-- AlterTable
ALTER TABLE "VendorInvite" ADD COLUMN     "confirmedAt" TIMESTAMP(3),
ADD COLUMN     "confirmedInfo" JSONB,
ADD COLUMN     "draft" JSONB,
ADD COLUMN     "draftAt" TIMESTAMP(3),
ADD COLUMN     "evalAt" TIMESTAMP(3),
ADD COLUMN     "evalStatus" TEXT,
ADD COLUMN     "origin" TEXT NOT NULL DEFAULT 'DIRECTORY',
ADD COLUMN     "revisionAskedAt" TIMESTAMP(3),
ADD COLUMN     "revisionUntil" TIMESTAMP(3),
ADD COLUMN     "seenAt" TIMESTAMP(3),
ADD COLUMN     "startedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "VendorQuote" ADD COLUMN     "code" TEXT,
ADD COLUMN     "details" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "discount" DECIMAL(18,2),
ADD COLUMN     "submitKey" TEXT;

-- CreateTable
CREATE TABLE "QuoteLink" (
    "kind" TEXT NOT NULL DEFAULT 'SELECTED',
    "maxVendors" INTEGER,
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorRfqId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenEnc" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "createdById" TEXT NOT NULL,
    "opens" INTEGER NOT NULL DEFAULT 0,
    "lastOpenedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuoteLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuoteSession" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "inviteId" TEXT,
    "email" TEXT NOT NULL,
    "codeHash" TEXT,
    "codeExpires" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "verifiedAt" TIMESTAMP(3),
    "tokenHash" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuoteSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuoteEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorRfqId" TEXT NOT NULL,
    "inviteId" TEXT,
    "kind" TEXT NOT NULL,
    "byVendor" BOOLEAN NOT NULL DEFAULT false,
    "byId" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "key" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuoteEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuoteReview" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorRfqId" TEXT NOT NULL,
    "inviteId" TEXT,
    "quoteId" TEXT,
    "kind" TEXT NOT NULL,
    "text" TEXT,
    "scores" JSONB,
    "byId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuoteReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorSelection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorRfqId" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "vendorTold" BOOLEAN NOT NULL DEFAULT false,
    "byId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,

    CONSTRAINT "VendorSelection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvaluationTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "weights" JSONB NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EvaluationTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "QuoteLink_tokenHash_key" ON "QuoteLink"("tokenHash");

-- CreateIndex
CREATE INDEX "QuoteLink_tenantId_vendorRfqId_idx" ON "QuoteLink"("tenantId", "vendorRfqId");

-- CreateIndex
CREATE UNIQUE INDEX "QuoteSession_tokenHash_key" ON "QuoteSession"("tokenHash");

-- CreateIndex
CREATE INDEX "QuoteSession_linkId_email_idx" ON "QuoteSession"("linkId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "QuoteEvent_key_key" ON "QuoteEvent"("key");

-- CreateIndex
CREATE INDEX "QuoteEvent_vendorRfqId_at_idx" ON "QuoteEvent"("vendorRfqId", "at");

-- CreateIndex
CREATE INDEX "QuoteReview_vendorRfqId_at_idx" ON "QuoteReview"("vendorRfqId", "at");

-- CreateIndex
CREATE INDEX "VendorSelection_vendorRfqId_idx" ON "VendorSelection"("vendorRfqId");

-- CreateIndex
CREATE INDEX "VendorSelection_tenantId_vendorId_idx" ON "VendorSelection"("tenantId", "vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "EvaluationTemplate_tenantId_name_key" ON "EvaluationTemplate"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "VendorQuote_inviteId_submitKey_key" ON "VendorQuote"("inviteId", "submitKey");

-- CreateIndex
CREATE UNIQUE INDEX "VendorQuote_tenantId_code_key" ON "VendorQuote"("tenantId", "code");

-- AddForeignKey
ALTER TABLE "QuoteLink" ADD CONSTRAINT "QuoteLink_vendorRfqId_fkey" FOREIGN KEY ("vendorRfqId") REFERENCES "VendorRfq"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteSession" ADD CONSTRAINT "QuoteSession_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "QuoteLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteSession" ADD CONSTRAINT "QuoteSession_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "VendorInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteEvent" ADD CONSTRAINT "QuoteEvent_vendorRfqId_fkey" FOREIGN KEY ("vendorRfqId") REFERENCES "VendorRfq"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteEvent" ADD CONSTRAINT "QuoteEvent_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "VendorInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteReview" ADD CONSTRAINT "QuoteReview_vendorRfqId_fkey" FOREIGN KEY ("vendorRfqId") REFERENCES "VendorRfq"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteReview" ADD CONSTRAINT "QuoteReview_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "VendorInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorSelection" ADD CONSTRAINT "VendorSelection_vendorRfqId_fkey" FOREIGN KEY ("vendorRfqId") REFERENCES "VendorRfq"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorSelection" ADD CONSTRAINT "VendorSelection_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "VendorInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One vendor is selected per request at a time; earlier selections stay in the history.
CREATE UNIQUE INDEX "VendorSelection_open_key" ON "VendorSelection"("vendorRfqId") WHERE "cancelledAt" IS NULL;
-- One open link of each kind per request: a new one replaces the old one.
CREATE UNIQUE INDEX "QuoteLink_open_key" ON "QuoteLink"("vendorRfqId", "kind") WHERE "revokedAt" IS NULL;
