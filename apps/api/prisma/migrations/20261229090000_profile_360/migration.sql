-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "cover" TEXT;

-- AlterTable
ALTER TABLE "ClientDocument" ADD COLUMN     "counterparty" TEXT,
ADD COLUMN     "effectiveAt" DATE,
ADD COLUMN     "expiresAt" DATE,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "renewalAt" DATE,
ADD COLUMN     "replacedAt" TIMESTAMP(3),
ADD COLUMN     "replacedById" TEXT,
ADD COLUMN     "signedBy" TEXT,
ADD COLUMN     "signing" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "CompanyTerms" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "arrangement" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL DEFAULT '{}',
    "validFrom" DATE NOT NULL,
    "dealIds" TEXT[],
    "contractId" TEXT,
    "note" TEXT,
    "endedAt" DATE,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyTerms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerAlert" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ref" TEXT NOT NULL DEFAULT '',
    "text" TEXT NOT NULL,
    "params" JSONB NOT NULL DEFAULT '{}',
    "needs" TEXT,
    "bidId" TEXT,
    "rfqId" TEXT,
    "link" TEXT,
    "tone" TEXT NOT NULL DEFAULT 'warn',
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "seenAt" TIMESTAMP(3),
    "seenById" TEXT,
    "told" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PartnerAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CompanyTerms_tenantId_companyId_side_arrangement_validFrom_idx" ON "CompanyTerms"("tenantId", "companyId", "side", "arrangement", "validFrom");

-- CreateIndex
CREATE INDEX "PartnerAlert_tenantId_side_closedAt_idx" ON "PartnerAlert"("tenantId", "side", "closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerAlert_tenantId_companyId_side_kind_ref_key" ON "PartnerAlert"("tenantId", "companyId", "side", "kind", "ref");

-- AddForeignKey
ALTER TABLE "CompanyTerms" ADD CONSTRAINT "CompanyTerms_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerAlert" ADD CONSTRAINT "PartnerAlert_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Terms are never changed afterwards: what applied to an old bid, order or invoice stays as it was.
CREATE FUNCTION "company_terms_keep"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Saved commercial terms cannot be changed. Add a new version instead.'; END $$;
CREATE TRIGGER "CompanyTerms_keep" BEFORE UPDATE ON "CompanyTerms" FOR EACH ROW EXECUTE FUNCTION "company_terms_keep"();

-- The new rights are part of every plan and organisation that has Clients or Vendors.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('client_terms', 'clients'), ('client_documents', 'clients'), ('vendor_terms', 'vendors'), ('vendor_documents', 'vendors'), ('vendor_bank', 'vendors')) AS x(new, old) LOOP
    UPDATE "Plan" SET "features" = array_append("features", r.new) WHERE r.old = ANY("features") AND NOT (r.new = ANY("features"));
    UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", r.new) WHERE r.old = ANY("extraFeatures") AND NOT (r.new = ANY("extraFeatures"));
    UPDATE "Tenant" SET "removedFeatures" = array_append("removedFeatures", r.new) WHERE r.old = ANY("removedFeatures") AND NOT (r.new = ANY("removedFeatures"));
  END LOOP;
END $$;

-- Whoever has their own access to Clients or Vendors keeps what they could do with documents. Commercial terms go to those who could change the company. Bank details go to nobody: a Super Admin gives them on purpose.
CREATE FUNCTION "_p360_grant"(g jsonb, kind text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE works boolean;
BEGIN
  IF g IS NULL OR jsonb_typeof(g) <> 'object' THEN RETURN g; END IF;
  works := CASE WHEN g ? 'actions' THEN g->'actions' ? 'edit' ELSE g->>'level' IN ('edit', 'full') END;
  RETURN (g - 'actions') || jsonb_build_object('level', CASE
    WHEN g->>'level' = 'none' OR kind = 'bank' THEN 'none'
    WHEN works THEN 'edit'
    WHEN kind = 'documents' THEN 'view'
    ELSE 'none' END)
    || CASE WHEN jsonb_typeof(g->'then') = 'object' THEN jsonb_build_object('then', "_p360_grant"(g->'then', kind)) ELSE '{}'::jsonb END;
END $$;
CREATE FUNCTION "_p360_add"(a jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  IF a IS NULL OR jsonb_typeof(a) <> 'object' THEN RETURN a; END IF;
  FOR r IN SELECT * FROM (VALUES ('client_terms', 'clients', 'terms'), ('client_documents', 'clients', 'documents'), ('vendor_terms', 'vendors', 'terms'), ('vendor_documents', 'vendors', 'documents'), ('vendor_bank', 'vendors', 'bank')) AS x(new, old, kind) LOOP
    IF a ? r.old AND NOT (a ? r.new) THEN a := a || jsonb_build_object(r.new, "_p360_grant"(a->r.old, r.kind)); END IF;
  END LOOP;
  RETURN a;
END $$;
UPDATE "User" SET "access" = "_p360_add"("access") WHERE jsonb_typeof("access") = 'object' AND ("access" ? 'clients' OR "access" ? 'vendors');
UPDATE "AccessTemplate" SET "access" = "_p360_add"("access") WHERE jsonb_typeof("access") = 'object' AND ("access" ? 'clients' OR "access" ? 'vendors');
UPDATE "Tenant" t SET "roleAccess" = (SELECT jsonb_object_agg(l.key, "_p360_add"(l.value)) FROM jsonb_each(t."roleAccess") AS l(key, value))
WHERE jsonb_typeof("roleAccess") = 'object' AND "roleAccess" <> '{}'::jsonb;
-- A limit of the Console on Clients or Vendors also limits what was part of them.
UPDATE "Tenant" SET "featureLimits" = "_p360_add"("featureLimits") - 'vendor_bank' WHERE jsonb_typeof("featureLimits") = 'object' AND ("featureLimits" ? 'clients' OR "featureLimits" ? 'vendors');
DROP FUNCTION "_p360_add"(jsonb);
DROP FUNCTION "_p360_grant"(jsonb, text);
