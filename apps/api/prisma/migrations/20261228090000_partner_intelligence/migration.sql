-- Classes of clients and vendors, their history, and evaluations of vendors.
-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedById" TEXT;

-- CreateTable
CREATE TABLE "PartnerStanding" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "classKey" TEXT,
    "autoKey" TEXT,
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "previousKey" TEXT,
    "moved" TEXT,
    "pendingKey" TEXT,
    "pendingSince" TIMESTAMP(3),
    "overrideKey" TEXT,
    "overrideReason" TEXT,
    "overrideById" TEXT,
    "overrideAt" TIMESTAMP(3),
    "adjust" INTEGER NOT NULL DEFAULT 0,
    "adjustReason" TEXT,
    "adjustById" TEXT,
    "adjustAt" TIMESTAMP(3),
    "score" INTEGER,
    "figures" JSONB NOT NULL DEFAULT '{}',
    "verdict" JSONB NOT NULL DEFAULT '{}',
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerStanding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fromKey" TEXT,
    "toKey" TEXT,
    "moved" TEXT,
    "score" INTEGER,
    "details" JSONB NOT NULL DEFAULT '{}',
    "byId" TEXT,
    "reason" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorEvaluation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "orderId" TEXT,
    "quality" INTEGER,
    "communication" INTEGER,
    "compliance" INTEGER,
    "feedback" INTEGER,
    "comment" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "VendorEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PartnerStanding_tenantId_side_classKey_idx" ON "PartnerStanding"("tenantId", "side", "classKey");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerStanding_companyId_side_key" ON "PartnerStanding"("companyId", "side");

-- CreateIndex
CREATE INDEX "PartnerEvent_tenantId_companyId_side_at_idx" ON "PartnerEvent"("tenantId", "companyId", "side", "at");

-- CreateIndex
CREATE INDEX "PartnerEvent_tenantId_side_at_idx" ON "PartnerEvent"("tenantId", "side", "at");

-- CreateIndex
CREATE INDEX "VendorEvaluation_tenantId_vendorId_status_idx" ON "VendorEvaluation"("tenantId", "vendorId", "status");

-- CreateIndex
CREATE INDEX "VendorEvaluation_tenantId_status_createdAt_idx" ON "VendorEvaluation"("tenantId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "PartnerStanding" ADD CONSTRAINT "PartnerStanding_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerEvent" ADD CONSTRAINT "PartnerEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorEvaluation" ADD CONSTRAINT "VendorEvaluation_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Vendors that came through an approved onboarding form were checked by a person: they start as verified.
UPDATE "Company" c SET "verifiedAt" = s.at FROM (
  SELECT DISTINCT ON ("companyId") "companyId", COALESCE("addedAt", "receivedAt") AS at FROM "OnboardingSubmission" WHERE "kind" = 'VENDOR' AND "status" = 'ADDED' AND "companyId" IS NOT NULL ORDER BY "companyId", "receivedAt"
) s WHERE s."companyId" = c.id;

-- The new rights are part of every plan and organisation that has the feature they belong to.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('client_export','clients'),('vendor_export','vendors'),('client_intelligence','clients'),('client_value','clients'),('client_ownership','clients'),('vendor_performance','vendors'),('vendor_ratings','vendors'),('partner_classes','clients'),('partner_classes','vendors'),('partner_rules','clients'),('partner_rules','vendors')) AS t(k, base)
  LOOP
    UPDATE "Plan" SET "features" = array_append("features", r.k) WHERE r.base = ANY("features") AND NOT (r.k = ANY("features"));
    UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", r.k) WHERE r.base = ANY("extraFeatures") AND NOT (r.k = ANY("extraFeatures"));
  END LOOP;
END $$;
-- Vendor lists were part of the dashboard export: whoever received or lost that keeps the same right.
UPDATE "Tenant" SET "removedFeatures" = "removedFeatures" || ARRAY['client_export', 'vendor_export'] WHERE 'dashboard_export' = ANY("removedFeatures") AND NOT ('vendor_export' = ANY("removedFeatures"));
UPDATE "User" SET "access" = jsonb_build_object('client_export', "access"->'dashboard_export', 'vendor_export', "access"->'dashboard_export') || "access" WHERE "access" ? 'dashboard_export';
UPDATE "Tenant" t SET "roleAccess" = (
  SELECT jsonb_object_agg(l.key, CASE WHEN l.value ? 'dashboard_export' THEN jsonb_build_object('client_export', l.value->'dashboard_export', 'vendor_export', l.value->'dashboard_export') || l.value ELSE l.value END)
  FROM jsonb_each(t."roleAccess") AS l(key, value))
WHERE jsonb_typeof("roleAccess") = 'object' AND "roleAccess" <> '{}'::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_each(t."roleAccess") AS x(key, value) WHERE jsonb_typeof(x.value) <> 'object');
