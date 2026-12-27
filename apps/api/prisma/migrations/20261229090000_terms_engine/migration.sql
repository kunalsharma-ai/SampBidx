-- Terms and conditions engine: clauses with conditions, templates, rules, change history, exceptions of one bid and the terms PDFs.
-- AlterTable
ALTER TABLE "QuoteVersion" ADD COLUMN     "terms" JSONB;
-- AlterTable
ALTER TABLE "ScheduledSend" ADD COLUMN     "attachTerms" BOOLEAN NOT NULL DEFAULT true;
-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "termsSeededAt" TIMESTAMP(3);
-- AlterTable
ALTER TABLE "TermsDoc" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "apply" TEXT NOT NULL DEFAULT 'AUTO',
ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "audience" TEXT NOT NULL DEFAULT 'CLIENT',
ADD COLUMN     "draft" JSONB,
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "ref" TEXT,
ADD COLUMN     "replaces" TEXT[],
ADD COLUMN     "section" TEXT NOT NULL DEFAULT 'Other Commercial Conditions',
ADD COLUMN     "seedKey" TEXT,
ADD COLUMN     "updatedById" TEXT,
ADD COLUMN     "when" JSONB;
-- CreateTable
CREATE TABLE "TermsTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "applicability" TEXT,
    "audience" TEXT NOT NULL DEFAULT 'CLIENT',
    "when" JSONB,
    "priority" INTEGER NOT NULL DEFAULT 50,
    "fallback" BOOLEAN NOT NULL DEFAULT false,
    "clauses" JSONB NOT NULL DEFAULT '[]',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "draft" JSONB,
    "effectiveFrom" TIMESTAMP(3),
    "effectiveTo" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "seedKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TermsTemplate_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "TermsRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "audience" TEXT NOT NULL DEFAULT 'CLIENT',
    "when" JSONB,
    "priority" INTEGER NOT NULL DEFAULT 50,
    "include" TEXT[],
    "exclude" TEXT[],
    "set" JSONB NOT NULL DEFAULT '{}',
    "needsApproval" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "draft" JSONB,
    "effectiveFrom" TIMESTAMP(3),
    "effectiveTo" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "seedKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TermsRule_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "TermsChange" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "ref" TEXT,
    "name" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "byId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TermsChange_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "TermsException" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "clauseId" TEXT,
    "kind" TEXT NOT NULL,
    "original" JSONB,
    "title" TEXT,
    "body" TEXT,
    "section" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "comment" TEXT,
    CONSTRAINT "TermsException_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "TermsDocument" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "audience" TEXT NOT NULL DEFAULT 'CLIENT',
    "bidId" TEXT,
    "inviteId" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "theme" TEXT NOT NULL,
    "attachmentId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TermsDocument_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "TermsTemplate_tenantId_ref_key" ON "TermsTemplate"("tenantId", "ref");
-- CreateIndex
CREATE UNIQUE INDEX "TermsRule_tenantId_ref_key" ON "TermsRule"("tenantId", "ref");
-- CreateIndex
CREATE INDEX "TermsChange_tenantId_at_idx" ON "TermsChange"("tenantId", "at");
-- CreateIndex
CREATE INDEX "TermsChange_itemId_at_idx" ON "TermsChange"("itemId", "at");
-- CreateIndex
CREATE INDEX "TermsException_bidId_idx" ON "TermsException"("bidId");
-- CreateIndex
CREATE INDEX "TermsException_tenantId_status_idx" ON "TermsException"("tenantId", "status");
-- CreateIndex
CREATE INDEX "TermsDocument_bidId_idx" ON "TermsDocument"("bidId");
-- CreateIndex
CREATE INDEX "TermsDocument_inviteId_idx" ON "TermsDocument"("inviteId");
-- CreateIndex
CREATE UNIQUE INDEX "TermsDocument_tenantId_ref_key" ON "TermsDocument"("tenantId", "ref");
-- CreateIndex
CREATE UNIQUE INDEX "TermsDoc_tenantId_ref_key" ON "TermsDoc"("tenantId", "ref");

-- Clauses that exist keep their text, state and meaning. They get a number, their audience and a heading.
UPDATE "TermsDoc" t SET "ref" = 'CL-' || lpad(n.rn::text, 4, '0') FROM (SELECT "id", row_number() OVER (PARTITION BY "tenantId" ORDER BY "createdAt", "sortOrder", "id") AS rn FROM "TermsDoc") n WHERE n."id" = t."id";
INSERT INTO "Counter" ("tenantId", "name", "value") SELECT "tenantId", 'terms_clause', count(*) FROM "TermsDoc" GROUP BY "tenantId";
UPDATE "TermsDoc" SET "audience" = 'VENDOR' WHERE "category" IN ('vendor', 'procurement');
UPDATE "TermsDoc" SET "section" = CASE
  WHEN "title" ILIKE '%payment%' OR "title" ILIKE '%purchase order%' THEN 'Payment Terms' WHEN "title" ILIKE '%tax%' OR "title" ILIKE '%GST%' THEN 'Taxation'
  WHEN "title" ILIKE '%cancel%' THEN 'Cancellation' WHEN "title" ILIKE '%reschedul%' OR "title" ILIKE '%postpone%' THEN 'Postponement' WHEN "title" ILIKE '%confidential%' THEN 'Confidentiality'
  WHEN "title" ILIKE '%privacy%' OR "title" ILIKE '%data protection%' OR "title" ILIKE '%consent%' THEN 'Data Protection' WHEN "title" ILIKE '%warranty%' THEN 'Warranty' WHEN "title" ILIKE '%liabil%' THEN 'Liability'
  WHEN "title" ILIKE '%scope%' THEN 'Project Scope' WHEN "title" ILIKE '%change%' THEN 'Project Changes' WHEN "title" ILIKE '%deliver%' OR "title" ILIKE '%quality%' THEN 'Deliverables' ELSE "section" END;

-- The history of the terms, and the documents that were made, can only be added to.
CREATE TRIGGER terms_change_no_change BEFORE UPDATE OR DELETE ON "TermsChange" FOR EACH ROW EXECUTE FUNCTION bid_history_immutable();
CREATE TRIGGER terms_document_no_change BEFORE UPDATE ON "TermsDocument" FOR EACH ROW EXECUTE FUNCTION bid_history_immutable();

-- Until now a clause for one client took the place of the general clause with the same title, also of a mandatory one.
-- From now on that has to be said in the clause itself, so it is written down once for the clauses that are there.
UPDATE "TermsDoc" c SET "replaces" = x.ids
FROM (
  SELECT c2."id", array_agg(g."id") AS ids
  FROM "TermsDoc" c2 JOIN "TermsDoc" g ON g."tenantId" = c2."tenantId" AND g."clientId" IS NULL AND g."id" <> c2."id" AND lower(trim(g."title")) = lower(trim(c2."title"))
  WHERE c2."clientId" IS NOT NULL
  GROUP BY c2."id"
) x
WHERE x."id" = c."id";
