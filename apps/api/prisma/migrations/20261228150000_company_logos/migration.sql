-- Logos read from the company's own website. Existing logos stay as they are; companies without one are looked at in the background.
CREATE TABLE "CompanyLogo" (
    "companyId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'WAITING',
    "basis" TEXT,
    "site" TEXT,
    "siteFrom" TEXT,
    "sourceUrl" TEXT,
    "note" TEXT,
    "attachmentId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAt" TIMESTAMP(3),
    "seenAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),

    CONSTRAINT "CompanyLogo_pkey" PRIMARY KEY ("companyId")
);

CREATE INDEX "CompanyLogo_tenantId_state_idx" ON "CompanyLogo"("tenantId", "state");
CREATE INDEX "CompanyLogo_nextAt_idx" ON "CompanyLogo"("nextAt");

ALTER TABLE "CompanyLogo" ADD CONSTRAINT "CompanyLogo_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
