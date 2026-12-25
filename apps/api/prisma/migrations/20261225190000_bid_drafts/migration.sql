-- New bids that are still being written, saved by themselves for their author.
CREATE TABLE "BidDraft" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT,
    "client" TEXT,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BidDraft_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BidDraft_tenantId_userId_updatedAt_idx" ON "BidDraft"("tenantId", "userId", "updatedAt");
ALTER TABLE "BidDraft" ADD CONSTRAINT "BidDraft_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BidDraft" ADD CONSTRAINT "BidDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
