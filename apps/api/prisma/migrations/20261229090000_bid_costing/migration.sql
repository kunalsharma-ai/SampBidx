-- Pricing inside the bid: from a rate card or from vendor quotations. Every change adds; existing cards stay selling prices and existing bids keep their prices.
-- AlterTable
ALTER TABLE "CostSheet" ADD COLUMN     "method" TEXT,
ADD COLUMN     "plans" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "NegotiationEntry" ADD COLUMN     "attachmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "messageId" TEXT;

-- AlterTable
ALTER TABLE "RateCard" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "basis" TEXT NOT NULL DEFAULT 'SELLING',
ADD COLUMN     "match" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rules" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "VendorInvite" ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "mailId" TEXT;

-- AlterTable
ALTER TABLE "VendorQuote" ADD COLUMN     "channel" TEXT,
ADD COLUMN     "deliveryTimeline" TEXT,
ADD COLUMN     "items" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "taxIncluded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "taxPercent" DECIMAL(6,3);

-- CreateTable
CREATE TABLE "CostingVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "plan" JSONB NOT NULL,
    "calc" JSONB NOT NULL,
    "currency" TEXT NOT NULL,
    "costBase" DECIMAL(18,4),
    "price" DECIMAL(18,4) NOT NULL,
    "basis" TEXT NOT NULL,
    "reason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CostingVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CostingVersion_tenantId_createdAt_idx" ON "CostingVersion"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CostingVersion_bidId_number_key" ON "CostingVersion"("bidId", "number");

-- AddForeignKey
ALTER TABLE "CostingVersion" ADD CONSTRAINT "CostingVersion_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The four new functions follow the one they grew out of, so nobody gains or loses anything by the update:
-- manual pricing follows selling prices, vendor pricing and comparison follow vendor procurement, markup follows project costing.
CREATE TEMP TABLE "_new_feature" ("k" TEXT, "src" TEXT);
INSERT INTO "_new_feature" VALUES ('rate_card_pricing','view_selling'),('vendor_pricing','procurement'),('vendor_compare','procurement'),('bid_markup','costing');
CREATE FUNCTION "_costing_grant"(g jsonb, k text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  IF g IS NULL OR jsonb_typeof(g) <> 'object' THEN RETURN g; END IF;
  RETURN (g - 'actions') || jsonb_build_object('level', CASE
    WHEN g->>'level' = 'none' THEN 'none'
    WHEN k = 'rate_card_pricing' THEN 'view'
    WHEN g ? 'actions' THEN CASE WHEN g->'actions' ?| array['edit','manage'] THEN 'edit' ELSE 'view' END
    WHEN g->>'level' IN ('edit','full') THEN 'edit'
    ELSE 'view' END)
    || CASE WHEN jsonb_typeof(g->'then') = 'object' THEN jsonb_build_object('then', "_costing_grant"(g->'then', k)) ELSE '{}'::jsonb END;
END $$;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM "_new_feature" LOOP
    UPDATE "Plan" SET "features" = array_append("features", r.k) WHERE r.src = ANY("features") AND NOT (r.k = ANY("features"));
    UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", r.k) WHERE r.src = ANY("extraFeatures") AND NOT (r.k = ANY("extraFeatures"));
    UPDATE "Tenant" SET "removedFeatures" = array_append("removedFeatures", r.k) WHERE r.src = ANY("removedFeatures") AND NOT (r.k = ANY("removedFeatures"));
    UPDATE "User" SET "access" = "access" || jsonb_build_object(r.k, "_costing_grant"("access"->r.src, r.k)) WHERE jsonb_typeof("access") = 'object' AND "access" ? r.src AND NOT ("access" ? r.k);
    UPDATE "AccessTemplate" SET "access" = "access" || jsonb_build_object(r.k, "_costing_grant"("access"->r.src, r.k)) WHERE jsonb_typeof("access") = 'object' AND "access" ? r.src AND NOT ("access" ? r.k);
    UPDATE "Tenant" SET "featureLimits" = "featureLimits" || jsonb_build_object(r.k, "_costing_grant"("featureLimits"->r.src, r.k)) WHERE jsonb_typeof("featureLimits") = 'object' AND "featureLimits" ? r.src AND NOT ("featureLimits" ? r.k);
    UPDATE "Tenant" t SET "roleAccess" = (
      SELECT jsonb_object_agg(l.key, l.value || CASE WHEN l.value ? r.src AND NOT (l.value ? r.k) THEN jsonb_build_object(r.k, "_costing_grant"(l.value->r.src, r.k)) ELSE '{}'::jsonb END)
      FROM jsonb_each(t."roleAccess") AS l(key, value))
    WHERE jsonb_typeof("roleAccess") = 'object' AND "roleAccess" <> '{}'::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_each(t."roleAccess") AS x(key, value) WHERE jsonb_typeof(x.value) <> 'object');
  END LOOP;
END $$;
DROP FUNCTION "_costing_grant"(jsonb, text);
DROP TABLE "_new_feature";
