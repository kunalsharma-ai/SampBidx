-- AlterTable
ALTER TABLE "Approval" ADD COLUMN     "level" TEXT NOT NULL DEFAULT 'MANAGER',
ADD COLUMN     "reason" TEXT;

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "actorName" TEXT,
ADD COLUMN     "actorRole" TEXT,
ADD COLUMN     "after" JSONB,
ADD COLUMN     "before" JSONB,
ADD COLUMN     "rfqId" TEXT;

-- AlterTable
ALTER TABLE "Bid" ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "quoteDetails" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "submittedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Rfq" ADD COLUMN     "attachmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "budget" DECIMAL(18,2),
ADD COLUMN     "clientCompany" TEXT,
ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "contactEmail" TEXT,
ADD COLUMN     "contactName" TEXT,
ADD COLUMN     "contactPhone" TEXT,
ADD COLUMN     "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "currency" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "emailSubject" TEXT,
ADD COLUMN     "industry" TEXT,
ADD COLUMN     "instructions" TEXT,
ADD COLUMN     "internalDeadline" TIMESTAMP(3),
ADD COLUMN     "projectCategory" TEXT,
ADD COLUMN     "projectDuration" TEXT,
ADD COLUMN     "projectStartAt" DATE,
ADD COLUMN     "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "review" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "senderEmail" TEXT,
ADD COLUMN     "senderName" TEXT,
ADD COLUMN     "spec" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "stage" TEXT NOT NULL DEFAULT 'REGISTERED',
ADD COLUMN     "stageChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "textHash" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "capacity" INTEGER,
ADD COLUMN     "department" TEXT,
ADD COLUMN     "employeeCode" TEXT,
ADD COLUMN     "projectCategories" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "responsibilities" TEXT;

-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN     "shareRecords" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "RfqAssignment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "assignedById" TEXT,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadline" TIMESTAMP(3),
    "priority" TEXT,
    "instructions" TEXT,
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,

    CONSTRAINT "RfqAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfqStageHistory" (
    "id" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "from" TEXT,
    "to" TEXT NOT NULL,
    "byId" TEXT,
    "note" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RfqStageHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfqNote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "byId" TEXT NOT NULL,
    "recipientIds" TEXT[],
    "parentId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RfqNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkLock" (
    "key" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkLock_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "SavedFilter" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "view" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedFilter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfqVendor" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "companyId" TEXT,
    "company" TEXT NOT NULL,
    "contactName" TEXT,
    "email" TEXT,
    "country" TEXT,
    "scope" TEXT,
    "targetSample" INTEGER,
    "cpi" DECIMAL(18,4),
    "totalCost" DECIMAL(18,2),
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "feasibility" TEXT,
    "timelineDays" INTEGER,
    "respondedAt" TIMESTAMP(3),
    "remarks" TEXT,
    "attachmentIds" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'NOT_CONTACTED',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "RfqVendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostSheet" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "items" JSONB NOT NULL DEFAULT '[]',
    "contingencyPercent" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "rates" JSONB NOT NULL DEFAULT '{}',
    "totalCost" DECIMAL(18,2),
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CostSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuoteVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "event" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "grandTotal" DECIMAL(18,4),
    "details" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuoteVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rfqId" TEXT,
    "bidId" TEXT,
    "reviewId" TEXT,
    "kind" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "byId" TEXT,
    "comment" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApprovalEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rfqId" TEXT,
    "bidId" TEXT,
    "kind" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "level" TEXT NOT NULL DEFAULT 'MANAGER',
    "requestedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidSubmission" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,
    "submittedById" TEXT NOT NULL,
    "recipient" TEXT,
    "confirmationRef" TEXT,
    "attachmentIds" TEXT[],
    "notes" TEXT,
    "clientResponse" TEXT,
    "respondedAt" TIMESTAMP(3),
    "snapshotHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BidSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUpTask" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rfqId" TEXT,
    "bidId" TEXT,
    "type" TEXT NOT NULL,
    "contactName" TEXT,
    "contactEmail" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "previous" TEXT,
    "nextAction" TEXT NOT NULL,
    "remarks" TEXT,
    "assigneeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "outcome" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUpTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RfqAssignment_rfqId_endedAt_idx" ON "RfqAssignment"("rfqId", "endedAt");

-- CreateIndex
CREATE INDEX "RfqAssignment_tenantId_userId_endedAt_idx" ON "RfqAssignment"("tenantId", "userId", "endedAt");

-- CreateIndex
CREATE INDEX "RfqStageHistory_rfqId_at_idx" ON "RfqStageHistory"("rfqId", "at");

-- CreateIndex
CREATE INDEX "RfqStageHistory_at_idx" ON "RfqStageHistory"("at");

-- CreateIndex
CREATE INDEX "RfqNote_rfqId_createdAt_idx" ON "RfqNote"("rfqId", "createdAt");

-- CreateIndex
CREATE INDEX "RfqNote_tenantId_kind_resolvedAt_idx" ON "RfqNote"("tenantId", "kind", "resolvedAt");

-- CreateIndex
CREATE INDEX "WorkLock_expiresAt_idx" ON "WorkLock"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "SavedFilter_userId_view_name_key" ON "SavedFilter"("userId", "view", "name");

-- CreateIndex
CREATE INDEX "RfqVendor_rfqId_idx" ON "RfqVendor"("rfqId");

-- CreateIndex
CREATE INDEX "RfqVendor_tenantId_country_idx" ON "RfqVendor"("tenantId", "country");

-- CreateIndex
CREATE UNIQUE INDEX "CostSheet_bidId_key" ON "CostSheet"("bidId");

-- CreateIndex
CREATE UNIQUE INDEX "QuoteVersion_bidId_number_key" ON "QuoteVersion"("bidId", "number");

-- CreateIndex
CREATE INDEX "ApprovalEvent_bidId_at_idx" ON "ApprovalEvent"("bidId", "at");

-- CreateIndex
CREATE INDEX "ApprovalEvent_rfqId_at_idx" ON "ApprovalEvent"("rfqId", "at");

-- CreateIndex
CREATE INDEX "ApprovalEvent_reviewId_at_idx" ON "ApprovalEvent"("reviewId", "at");

-- CreateIndex
CREATE INDEX "ApprovalEvent_tenantId_at_idx" ON "ApprovalEvent"("tenantId", "at");

-- CreateIndex
CREATE INDEX "ReviewRequest_tenantId_status_idx" ON "ReviewRequest"("tenantId", "status");

-- CreateIndex
CREATE INDEX "ReviewRequest_rfqId_idx" ON "ReviewRequest"("rfqId");

-- CreateIndex
CREATE INDEX "ReviewRequest_bidId_idx" ON "ReviewRequest"("bidId");

-- CreateIndex
CREATE INDEX "BidSubmission_bidId_submittedAt_idx" ON "BidSubmission"("bidId", "submittedAt");

-- CreateIndex
CREATE INDEX "BidSubmission_tenantId_submittedAt_idx" ON "BidSubmission"("tenantId", "submittedAt");

-- CreateIndex
CREATE INDEX "FollowUpTask_tenantId_status_dueAt_idx" ON "FollowUpTask"("tenantId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "FollowUpTask_assigneeId_status_dueAt_idx" ON "FollowUpTask"("assigneeId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "FollowUpTask_rfqId_idx" ON "FollowUpTask"("rfqId");

-- CreateIndex
CREATE INDEX "FollowUpTask_bidId_idx" ON "FollowUpTask"("bidId");

-- CreateIndex
CREATE INDEX "AuditLog_rfqId_at_idx" ON "AuditLog"("rfqId", "at");

-- CreateIndex
CREATE INDEX "Bid_tenantId_submittedAt_idx" ON "Bid"("tenantId", "submittedAt");

-- CreateIndex
CREATE INDEX "Bid_tenantId_decidedAt_idx" ON "Bid"("tenantId", "decidedAt");

-- CreateIndex
CREATE INDEX "Bid_rfqId_idx" ON "Bid"("rfqId");

-- CreateIndex
CREATE INDEX "Rfq_tenantId_stage_idx" ON "Rfq"("tenantId", "stage");

-- CreateIndex
CREATE INDEX "Rfq_tenantId_assigneeId_idx" ON "Rfq"("tenantId", "assigneeId");

-- CreateIndex
CREATE INDEX "Rfq_tenantId_receivedAt_idx" ON "Rfq"("tenantId", "receivedAt");

-- CreateIndex
CREATE INDEX "Rfq_tenantId_dueAt_idx" ON "Rfq"("tenantId", "dueAt");

-- CreateIndex
CREATE INDEX "Rfq_tenantId_textHash_idx" ON "Rfq"("tenantId", "textHash");

-- AddForeignKey
ALTER TABLE "RfqAssignment" ADD CONSTRAINT "RfqAssignment_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "Rfq"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfqStageHistory" ADD CONSTRAINT "RfqStageHistory_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "Rfq"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfqNote" ADD CONSTRAINT "RfqNote_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "Rfq"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfqVendor" ADD CONSTRAINT "RfqVendor_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "Rfq"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostSheet" ADD CONSTRAINT "CostSheet_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteVersion" ADD CONSTRAINT "QuoteVersion_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BidSubmission" ADD CONSTRAINT "BidSubmission_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpTask" ADD CONSTRAINT "FollowUpTask_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "Rfq"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------- Append-only history
CREATE OR REPLACE FUNCTION bid_history_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER approval_event_no_change BEFORE UPDATE OR DELETE ON "ApprovalEvent" FOR EACH ROW EXECUTE FUNCTION bid_history_immutable();
CREATE TRIGGER rfq_stage_history_no_change BEFORE UPDATE OR DELETE ON "RfqStageHistory" FOR EACH ROW EXECUTE FUNCTION bid_history_immutable();
CREATE TRIGGER rfq_assignment_no_delete BEFORE DELETE ON "RfqAssignment" FOR EACH ROW EXECUTE FUNCTION bid_history_immutable();

-- Only one current owner per RFQ, and one current row per person.
CREATE UNIQUE INDEX "RfqAssignment_one_owner" ON "RfqAssignment"("rfqId") WHERE "role" = 'OWNER' AND "endedAt" IS NULL;
CREATE UNIQUE INDEX "RfqAssignment_one_row_per_person" ON "RfqAssignment"("rfqId", "userId") WHERE "endedAt" IS NULL;

-- ---------------------------------------------------------------- Existing records
-- When quotations were first sent and decided, from the status history already kept.
UPDATE "Bid" b SET "submittedAt" = h.at FROM (SELECT "bidId", min(at) AS at FROM "BidStatusHistory" WHERE "to" = 'quotation_sent' GROUP BY "bidId") h WHERE h."bidId" = b.id;
UPDATE "Bid" b SET "decidedAt" = h.at FROM (SELECT "bidId", max(at) AS at FROM "BidStatusHistory" WHERE "to" IN ('won','partially_won','lost','cancelled','no_bid') AND "from" IS DISTINCT FROM "to" GROUP BY "bidId") h
  WHERE h."bidId" = b.id AND b.status IN ('won','partially_won','converted_to_project','lost','cancelled','no_bid');
UPDATE "Bid" SET "decidedAt" = "updatedAt" WHERE "decidedAt" IS NULL AND status IN ('won','partially_won','converted_to_project','lost','cancelled','no_bid');
UPDATE "Bid" SET "submittedAt" = COALESCE("decidedAt", "updatedAt") WHERE "submittedAt" IS NULL AND status IN ('quotation_sent','awaiting_response','negotiation','expired','won','partially_won','converted_to_project','lost');

-- Lifecycle stage of each RFQ: from its bids when it has any (won first, then the furthest open bid), otherwise from its earlier status.
WITH mapped AS (
  SELECT b."rfqId", CASE b.status
    WHEN 'won' THEN 100 WHEN 'partially_won' THEN 100 WHEN 'converted_to_project' THEN 100
    WHEN 'negotiation' THEN 60 WHEN 'awaiting_response' THEN 59 WHEN 'expired' THEN 59 WHEN 'quotation_sent' THEN 58
    WHEN 'approved' THEN 57 WHEN 'scheduled' THEN 57 WHEN 'approval_pending' THEN 56 WHEN 'quotation_prepared' THEN 55 WHEN 'revised' THEN 55
    WHEN 'procurement_pending' THEN 52 WHEN 'draft' THEN 51 WHEN 'under_analysis' THEN 51 WHEN 'on_hold' THEN 40
    WHEN 'lost' THEN 30 WHEN 'no_bid' THEN 20 WHEN 'cancelled' THEN 10 ELSE 51 END AS rank
  FROM "Bid" b WHERE b."rfqId" IS NOT NULL
), best AS (SELECT "rfqId", max(rank) AS rank FROM mapped GROUP BY "rfqId")
UPDATE "Rfq" r SET stage = CASE best.rank WHEN 100 THEN 'WON' WHEN 60 THEN 'NEGOTIATION' WHEN 59 THEN 'AWAITING_CLIENT' WHEN 58 THEN 'SUBMITTED' WHEN 57 THEN 'APPROVED' WHEN 56 THEN 'AWAITING_APPROVAL'
  WHEN 55 THEN 'QUOTATION_PREP' WHEN 52 THEN 'VENDOR_COORDINATION' WHEN 51 THEN 'REQUIREMENT_ANALYSIS' WHEN 40 THEN 'ON_HOLD' WHEN 30 THEN 'LOST' WHEN 20 THEN 'NO_BID' ELSE 'CANCELLED' END
FROM best WHERE best."rfqId" = r.id;
UPDATE "Rfq" r SET stage = CASE r.status WHEN 'IN_REVIEW' THEN 'INITIAL_REVIEW' WHEN 'ASSIGNED' THEN 'ASSIGNED' WHEN 'IN_PROGRESS' THEN 'REQUIREMENT_ANALYSIS' WHEN 'QUOTED' THEN 'SUBMITTED' WHEN 'CLOSED' THEN 'CANCELLED' WHEN 'NO_BID' THEN 'NO_BID' ELSE 'REGISTERED' END
WHERE NOT EXISTS (SELECT 1 FROM "Bid" b WHERE b."rfqId" = r.id);
UPDATE "Rfq" r SET "submittedAt" = x.at FROM (SELECT "rfqId", min("submittedAt") AS at FROM "Bid" WHERE "rfqId" IS NOT NULL AND "submittedAt" IS NOT NULL GROUP BY "rfqId") x WHERE x."rfqId" = r.id;
UPDATE "Rfq" r SET "closedAt" = COALESCE((SELECT max("decidedAt") FROM "Bid" b WHERE b."rfqId" = r.id), r."updatedAt") WHERE stage IN ('WON','LOST','CANCELLED','NO_BID');
UPDATE "Rfq" SET "receivedAt" = "createdAt", "stageChangedAt" = "updatedAt";
UPDATE "Rfq" SET "countries" = ARRAY(SELECT DISTINCT upper(e->>'value') FROM jsonb_array_elements("extracted"->'countries') e WHERE length(e->>'value') = 2)
  WHERE jsonb_typeof("extracted"->'countries') = 'array' AND cardinality("countries") = 0;
UPDATE "Rfq" SET "attachmentIds" = ARRAY(SELECT jsonb_array_elements_text("extracted"->'portalAttachmentIds')) WHERE jsonb_typeof("extracted"->'portalAttachmentIds') = 'array';
INSERT INTO "RfqStageHistory" ("id", "rfqId", "from", "to", "byId", "note", "at") SELECT gen_random_uuid()::text, id, NULL, stage, NULL, 'Stage set when the lifecycle was introduced', now() FROM "Rfq";
INSERT INTO "RfqAssignment" ("id", "tenantId", "rfqId", "userId", "role", "assignedAt", "deadline", "priority") SELECT gen_random_uuid()::text, "tenantId", id, "assigneeId", 'OWNER', COALESCE("assignedAt", "createdAt"), NULL, priority FROM "Rfq" WHERE "assigneeId" IS NOT NULL;

-- ---------------------------------------------------------------- New features for existing plans and workspaces
-- A plan that already includes the feature this one builds on also gets the new one. Nothing is added to other plans.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('rfq_override','rfqs'),('bulk_operations','rfqs'),('vendor_coordination','rfqs'),('costing','bids'),('submissions','bids'),('follow_up_tasks','rfqs'),
    ('workload','rfqs'),('client_history','clients'),('vendor_rate_history','vendors'),('lost_analysis','bids')) AS t(k, base)
  LOOP
    UPDATE "Plan" SET "features" = array_append("features", r.k) WHERE r.base = ANY("features") AND NOT (r.k = ANY("features"));
    UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", r.k) WHERE r.base = ANY("extraFeatures") AND NOT (r.k = ANY("extraFeatures"));
  END LOOP;
END $$;
-- Bid Manager workspaces that manage RFQs get the manager tools.
UPDATE "Workspace" SET grants =
  '{"rfq_override":{"level":"full","visibility":"visible"},"bulk_operations":{"level":"edit","visibility":"visible"},"vendor_coordination":{"level":"full","visibility":"visible"},"follow_up_tasks":{"level":"full","visibility":"visible"},"workload":{"level":"view","visibility":"visible"}}'::jsonb || grants
  WHERE type = 'MANAGER' AND grants->'rfqs'->>'level' IN ('edit','full');
UPDATE "Workspace" SET grants =
  '{"costing":{"level":"full","visibility":"visible"},"submissions":{"level":"full","visibility":"visible"},"lost_analysis":{"level":"view","visibility":"visible"}}'::jsonb || grants
  WHERE type = 'MANAGER' AND grants->'bids'->>'level' IN ('edit','full') AND (COALESCE(grants->'view_costs'->>'level','none') <> 'none' OR COALESCE(grants->'view_margins'->>'level','none') <> 'none');
UPDATE "Workspace" SET grants =
  '{"submissions":{"level":"full","visibility":"visible"},"lost_analysis":{"level":"view","visibility":"visible"}}'::jsonb || grants
  WHERE type = 'MANAGER' AND grants->'bids'->>'level' IN ('edit','full');
UPDATE "Workspace" SET grants = '{"client_history":{"level":"view","visibility":"visible"}}'::jsonb || grants WHERE COALESCE(grants->'clients'->>'level','none') <> 'none';
UPDATE "Workspace" SET grants = '{"vendor_rate_history":{"level":"view","visibility":"visible"}}'::jsonb || grants
  WHERE type = 'MANAGER' AND COALESCE(grants->'vendors'->>'level','none') <> 'none' AND COALESCE(grants->'view_costs'->>'level','none') <> 'none';
-- Existing Bid Executive workspaces: follow-ups and submissions at once; vendor prices and costing only where costs are already visible. A Super Workspace administrator can turn them on.
UPDATE "Workspace" SET grants = '{"follow_up_tasks":{"level":"edit","visibility":"visible"}}'::jsonb || grants WHERE type = 'EXECUTIVE' AND grants->'rfqs'->>'level' IN ('edit','full');
UPDATE "Workspace" SET grants = '{"submissions":{"level":"edit","visibility":"visible"}}'::jsonb || grants WHERE type = 'EXECUTIVE' AND grants->'bids'->>'level' IN ('edit','full');
UPDATE "Workspace" SET grants = '{"costing":{"level":"edit","visibility":"visible"},"vendor_coordination":{"level":"edit","visibility":"visible"}}'::jsonb || grants
  WHERE type = 'EXECUTIVE' AND grants->'bids'->>'level' IN ('edit','full') AND COALESCE(grants->'view_costs'->>'level','none') <> 'none';
