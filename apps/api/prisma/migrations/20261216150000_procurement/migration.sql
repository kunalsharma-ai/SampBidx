-- CreateTable
CREATE TABLE "VendorRfq" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "brief" TEXT NOT NULL,
    "requirements" JSONB NOT NULL DEFAULT '[]',
    "attachmentIds" TEXT[],
    "deadline" TIMESTAMP(3) NOT NULL,
    "rankFeedback" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorRfq_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorInvite" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorRfqId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "contactName" TEXT,
    "tokenHash" TEXT NOT NULL,
    "tokenEnc" TEXT NOT NULL,
    "countries" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'INVITED',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emailedAt" TIMESTAMP(3),
    "viewedAt" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "lastReminderAt" TIMESTAMP(3),
    "declineReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorQuote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "timelineDays" INTEGER,
    "paymentTerms" TEXT,
    "validUntil" TIMESTAMP(3),
    "notes" TEXT,
    "attachmentIds" TEXT[],
    "source" TEXT NOT NULL DEFAULT 'PORTAL',
    "enteredById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NegotiationEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "inviteId" TEXT,
    "bidId" TEXT,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(18,4),
    "currency" TEXT,
    "country" TEXT,
    "note" TEXT,
    "visibleToVendor" BOOLEAN NOT NULL DEFAULT false,
    "byUserId" TEXT,
    "byVendor" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NegotiationEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "vendorRfqId" TEXT,
    "inviteId" TEXT,
    "vendorId" TEXT NOT NULL,
    "bidId" TEXT,
    "currency" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "total" DECIMAL(18,4) NOT NULL,
    "terms" TEXT,
    "dueDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "issuedById" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),
    "deliveries" JSONB NOT NULL DEFAULT '[]',
    "history" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorInvoice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "poId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "currency" TEXT NOT NULL,
    "attachmentIds" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "note" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "paidAt" TIMESTAMP(3),
    "paymentRef" TEXT,

    CONSTRAINT "VendorInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateCard" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "companyId" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'INDIVIDUAL',
    "bidId" TEXT,
    "missingRule" TEXT NOT NULL DEFAULT 'nearest',
    "sourceFileId" TEXT,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "syncMode" TEXT NOT NULL DEFAULT 'LOCKED',
    "parentId" TEXT,
    "currency" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "validFrom" TIMESTAMP(3),
    "validTo" TIMESTAMP(3),
    "minimumCharge" DECIMAL(18,4),
    "terms" TEXT,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "versions" JSONB NOT NULL DEFAULT '[]',
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateCardAssignment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rateCardId" TEXT NOT NULL,
    "clientId" TEXT,
    "clientGroup" TEXT,
    "overrides" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RateCardAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VendorRfq_tenantId_bidId_idx" ON "VendorRfq"("tenantId", "bidId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorRfq_tenantId_ref_key" ON "VendorRfq"("tenantId", "ref");

-- CreateIndex
CREATE UNIQUE INDEX "VendorInvite_tokenHash_key" ON "VendorInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "VendorInvite_tenantId_vendorId_idx" ON "VendorInvite"("tenantId", "vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorInvite_vendorRfqId_vendorId_key" ON "VendorInvite"("vendorRfqId", "vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorQuote_inviteId_version_key" ON "VendorQuote"("inviteId", "version");

-- CreateIndex
CREATE INDEX "NegotiationEntry_tenantId_inviteId_idx" ON "NegotiationEntry"("tenantId", "inviteId");

-- CreateIndex
CREATE INDEX "NegotiationEntry_tenantId_bidId_idx" ON "NegotiationEntry"("tenantId", "bidId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_tenantId_vendorId_idx" ON "PurchaseOrder"("tenantId", "vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_tenantId_ref_key" ON "PurchaseOrder"("tenantId", "ref");

-- CreateIndex
CREATE INDEX "RateCard_tenantId_kind_idx" ON "RateCard"("tenantId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "RateCardAssignment_rateCardId_clientId_key" ON "RateCardAssignment"("rateCardId", "clientId");

-- AddForeignKey
ALTER TABLE "VendorInvite" ADD CONSTRAINT "VendorInvite_vendorRfqId_fkey" FOREIGN KEY ("vendorRfqId") REFERENCES "VendorRfq"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorQuote" ADD CONSTRAINT "VendorQuote_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "VendorInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_poId_fkey" FOREIGN KEY ("poId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RateCardAssignment" ADD CONSTRAINT "RateCardAssignment_rateCardId_fkey" FOREIGN KEY ("rateCardId") REFERENCES "RateCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

