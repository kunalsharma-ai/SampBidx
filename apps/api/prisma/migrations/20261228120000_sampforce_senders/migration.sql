-- Salespeople of SampForce, what they sent, and the person of the directory each of them is.
-- CreateTable
CREATE TABLE "SalesSender" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'SAMPFORCE',
    "key" TEXT NOT NULL,
    "externalId" TEXT,
    "email" TEXT,
    "name" TEXT NOT NULL,
    "ownerId" TEXT,
    "ignored" BOOLEAN NOT NULL DEFAULT false,
    "linkedById" TEXT,
    "linkedByName" TEXT,
    "linkedAt" TIMESTAMP(3),
    "firstSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesSender_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SenderActivity" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'SAMPFORCE',
    "kind" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "nowSenderId" TEXT,
    "moveSeen" BOOLEAN NOT NULL DEFAULT false,
    "at" TIMESTAMP(3) NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT,
    "helper" TEXT,
    "rfqId" TEXT,
    "incomingId" TEXT,
    "companyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SenderActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesSender_tenantId_ownerId_idx" ON "SalesSender"("tenantId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesSender_tenantId_source_key_key" ON "SalesSender"("tenantId", "source", "key");

-- CreateIndex
CREATE INDEX "SenderActivity_tenantId_at_idx" ON "SenderActivity"("tenantId", "at");

-- CreateIndex
CREATE INDEX "SenderActivity_senderId_idx" ON "SenderActivity"("senderId");

-- CreateIndex
CREATE INDEX "SenderActivity_rfqId_idx" ON "SenderActivity"("rfqId");

-- CreateIndex
CREATE INDEX "SenderActivity_incomingId_idx" ON "SenderActivity"("incomingId");

-- CreateIndex
CREATE INDEX "SenderActivity_companyId_idx" ON "SenderActivity"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "SenderActivity_tenantId_source_kind_externalId_key" ON "SenderActivity"("tenantId", "source", "kind", "externalId");

-- AddForeignKey
ALTER TABLE "SenderActivity" ADD CONSTRAINT "SenderActivity_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "SalesSender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

