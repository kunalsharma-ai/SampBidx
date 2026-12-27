-- The quotation e-mail of a bid while somebody is writing it.
CREATE TABLE "QuotationDraft" (
    "bidId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuotationDraft_pkey" PRIMARY KEY ("bidId")
);

CREATE INDEX "QuotationDraft_tenantId_idx" ON "QuotationDraft"("tenantId");

ALTER TABLE "QuotationDraft" ADD CONSTRAINT "QuotationDraft_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE CASCADE ON UPDATE CASCADE;
