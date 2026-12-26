-- One client list: where every client came from, and the files that were read in.
ALTER TABLE "Company" ADD COLUMN "sources" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Company" ADD COLUMN "sourceData" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "ClientImport" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "rows" INTEGER NOT NULL,
    "added" INTEGER NOT NULL,
    "filled" INTEGER NOT NULL,
    "contacts" INTEGER NOT NULL,
    "skipped" INTEGER NOT NULL,
    "problems" INTEGER NOT NULL,
    "report" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientImport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ClientImport_tenantId_createdAt_idx" ON "ClientImport"("tenantId", "createdAt");
ALTER TABLE "ClientImport" ADD CONSTRAINT "ClientImport_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Companies that exist already. Records SampForce created carry the "gstin" key its intake writes; a company that only got its
-- SampForce number later was entered here first. updatedAt stays as it is.
UPDATE "Company" SET "sources" = CASE
  WHEN "externalSource" = 'SAMPFORCE' AND "customFields" ? 'gstin' THEN ARRAY['SAMPFORCE']
  WHEN "externalSource" = 'SAMPFORCE' THEN ARRAY['MANUAL', 'SAMPFORCE']
  ELSE ARRAY['MANUAL'] END;
-- Created from an onboarding record: both were written in the same moment.
UPDATE "Company" c SET "sources" = ARRAY['FORM'] || array_remove(c."sources", 'MANUAL')
  FROM "OnboardingSubmission" s WHERE s."companyId" = c."id" AND s."addedAt" IS NOT NULL AND abs(extract(epoch FROM (c."createdAt" - s."addedAt"))) < 120;
