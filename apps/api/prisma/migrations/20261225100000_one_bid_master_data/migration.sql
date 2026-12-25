-- One bid instead of RFQ and bid, Master Data and segment-wise rate cards.
CREATE TABLE "MasterItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "list" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "valueKey" TEXT NOT NULL,
    "note" TEXT,
    "data" JSONB NOT NULL DEFAULT '{}',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "origin" TEXT NOT NULL DEFAULT 'ADDED',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MasterItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MasterItem_tenantId_list_valueKey_key" ON "MasterItem"("tenantId", "list", "valueKey");
ALTER TABLE "Tenant" ADD COLUMN "masterSeededAt" TIMESTAMP(3);
ALTER TABLE "RateCard" ADD COLUMN "segments" JSONB NOT NULL DEFAULT '[]', ADD COLUMN "markets" JSONB NOT NULL DEFAULT '[]';

-- Bids that were started without an RFQ get their request record, with the same number, so that one list shows every bid.
WITH made AS (
  INSERT INTO "Rfq" ("id", "tenantId", "ref", "clientId", "title", "source", "priority", "status", "dueAt", "ownerId", "workspaceId", "assigneeId", "assignedAt", "createdById", "createdAt", "updatedAt", "archivedAt",
                     "stage", "stageChangedAt", "countries", "industry", "receivedAt", "currency", "spec", "submittedAt", "closedAt")
  SELECT gen_random_uuid()::text, b."tenantId", b."ref", b."clientId", b."title", 'MANUAL', 'NORMAL',
         CASE WHEN b."status" IN ('won','partially_won','converted_to_project','lost','cancelled') THEN 'CLOSED' WHEN b."status" = 'no_bid' THEN 'NO_BID'
              WHEN b."status" IN ('quotation_sent','awaiting_response','expired','negotiation') THEN 'QUOTED' ELSE 'IN_PROGRESS' END,
         b."dueAt", b."ownerId", b."workspaceId", b."ownerId", b."createdAt", b."ownerId", b."createdAt", b."updatedAt", b."archivedAt",
         CASE b."status" WHEN 'draft' THEN 'REQUIREMENT_ANALYSIS' WHEN 'under_analysis' THEN 'REQUIREMENT_ANALYSIS' WHEN 'procurement_pending' THEN 'VENDOR_COORDINATION' WHEN 'quotation_prepared' THEN 'QUOTATION_PREP' WHEN 'revised' THEN 'QUOTATION_PREP'
              WHEN 'approval_pending' THEN 'AWAITING_APPROVAL' WHEN 'approved' THEN 'APPROVED' WHEN 'scheduled' THEN 'APPROVED' WHEN 'quotation_sent' THEN 'SUBMITTED' WHEN 'awaiting_response' THEN 'AWAITING_CLIENT' WHEN 'expired' THEN 'AWAITING_CLIENT'
              WHEN 'negotiation' THEN 'NEGOTIATION' WHEN 'won' THEN 'WON' WHEN 'partially_won' THEN 'WON' WHEN 'converted_to_project' THEN 'WON' WHEN 'lost' THEN 'LOST' WHEN 'no_bid' THEN 'NO_BID' WHEN 'on_hold' THEN 'ON_HOLD' ELSE 'CANCELLED' END,
         b."updatedAt", COALESCE((SELECT array_agg(c."country" ORDER BY c."country") FROM "BidCountry" c WHERE c."bidId" = b."id"), ARRAY[]::text[]), b."industry", b."createdAt", b."currency",
         jsonb_strip_nulls(jsonb_build_object('sampleSize', b."masterSpec"->'sampleSize', 'loi', b."masterSpec"->'loi', 'ir', b."masterSpec"->'ir', 'audience', b."masterSpec"->'audience', 'languages', b."masterSpec"->'languages', 'methodology', b."masterSpec"->'methodology')),
         b."submittedAt", b."decidedAt"
  FROM "Bid" b
  WHERE b."rfqId" IS NULL AND NOT EXISTS (SELECT 1 FROM "Rfq" r WHERE r."tenantId" = b."tenantId" AND r."ref" = b."ref")
  RETURNING "id", "tenantId", "ref", "stage", "assigneeId", "createdAt"
), linked AS (
  UPDATE "Bid" b SET "rfqId" = m."id" FROM made m WHERE b."tenantId" = m."tenantId" AND b."ref" = m."ref" RETURNING b."id"
), hist AS (
  INSERT INTO "RfqStageHistory" ("id", "rfqId", "from", "to", "note", "at") SELECT gen_random_uuid()::text, m."id", NULL, m."stage", 'Bid started without an RFQ', m."createdAt" FROM made m RETURNING "id"
)
INSERT INTO "RfqAssignment" ("id", "tenantId", "rfqId", "userId", "role", "assignedAt") SELECT gen_random_uuid()::text, m."tenantId", m."id", m."assigneeId", 'OWNER', m."createdAt" FROM made m;
