-- AlterTable
ALTER TABLE "OnboardingSubmission" ADD COLUMN     "addedAt" TIMESTAMP(3),
ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "assigneeId" TEXT,
ADD COLUMN     "contactId" TEXT,
ADD COLUMN     "contactName" TEXT,
ADD COLUMN     "contentHash" TEXT,
ADD COLUMN     "country" TEXT,
ADD COLUMN     "dupKeys" TEXT[],
ADD COLUMN     "duplicates" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "edited" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "email" TEXT,
ADD COLUMN     "extraEnc" TEXT,
ADD COLUMN     "followUpAt" TIMESTAMP(3),
ADD COLUMN     "followUpNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "formProfileEnc" TEXT,
ADD COLUMN     "formRef" TEXT,
ADD COLUMN     "integrationId" TEXT,
ADD COLUMN     "mergedIntoId" TEXT,
ADD COLUMN     "originalEnc" TEXT,
ADD COLUMN     "pendingAction" TEXT,
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "profile" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "remarks" TEXT,
ADD COLUMN     "services" TEXT[],
ADD COLUMN     "unread" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "OnboardingIntegration" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "formUrl" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'GENERIC',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "authMode" TEXT NOT NULL DEFAULT 'HMAC_TIMESTAMP',
    "signatureHeader" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "secretLast4" TEXT NOT NULL,
    "pull" JSONB NOT NULL DEFAULT '{}',
    "fieldMap" JSONB NOT NULL DEFAULT '{}',
    "autoMap" BOOLEAN NOT NULL DEFAULT true,
    "seenPaths" JSONB NOT NULL DEFAULT '[]',
    "docMap" JSONB NOT NULL DEFAULT '{}',
    "seenFileFields" TEXT[],
    "lastSuccessAt" TIMESTAMP(3),
    "lastFailureAt" TIMESTAMP(3),
    "lastError" TEXT,
    "receivedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "OnboardingIntegration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnboardingDelivery" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "integrationId" TEXT,
    "via" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'RECEIVED',
    "formRef" TEXT,
    "payloadEnc" BYTEA,
    "httpStatus" INTEGER,
    "bytes" INTEGER NOT NULL DEFAULT 0,
    "fileCount" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "error" TEXT,
    "submissionId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnboardingDocument" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "attachmentId" TEXT,
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "label" TEXT,
    "name" TEXT NOT NULL,
    "mime" TEXT,
    "size" INTEGER NOT NULL DEFAULT 0,
    "sha256" TEXT,
    "fieldName" TEXT,
    "versionGroup" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "current" BOOLEAN NOT NULL DEFAULT true,
    "addedById" TEXT,
    "missing" BOOLEAN NOT NULL DEFAULT false,
    "missingWhy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnboardingDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnboardingNote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnboardingNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnboardingActivity" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "formKind" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "field" TEXT,
    "from" TEXT,
    "to" TEXT,
    "note" TEXT,
    "actorId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnboardingActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OnboardingIntegration_tenantId_kind_idx" ON "OnboardingIntegration"("tenantId", "kind");

-- CreateIndex
CREATE INDEX "OnboardingDelivery_tenantId_kind_receivedAt_idx" ON "OnboardingDelivery"("tenantId", "kind", "receivedAt");

-- CreateIndex
CREATE INDEX "OnboardingDelivery_state_nextAttemptAt_idx" ON "OnboardingDelivery"("state", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "OnboardingDocument_tenantId_kind_category_idx" ON "OnboardingDocument"("tenantId", "kind", "category");

-- CreateIndex
CREATE INDEX "OnboardingDocument_submissionId_idx" ON "OnboardingDocument"("submissionId");

-- CreateIndex
CREATE INDEX "OnboardingDocument_attachmentId_idx" ON "OnboardingDocument"("attachmentId");

-- CreateIndex
CREATE INDEX "OnboardingNote_submissionId_idx" ON "OnboardingNote"("submissionId");

-- CreateIndex
CREATE INDEX "OnboardingActivity_submissionId_at_idx" ON "OnboardingActivity"("submissionId", "at");

-- CreateIndex
CREATE INDEX "OnboardingActivity_tenantId_formKind_action_at_idx" ON "OnboardingActivity"("tenantId", "formKind", "action", "at");

-- CreateIndex
CREATE INDEX "OnboardingSubmission_tenantId_kind_receivedAt_idx" ON "OnboardingSubmission"("tenantId", "kind", "receivedAt");

-- CreateIndex
CREATE INDEX "OnboardingSubmission_dupKeys_idx" ON "OnboardingSubmission" USING GIN ("dupKeys");

-- CreateIndex
CREATE UNIQUE INDEX "OnboardingSubmission_tenantId_kind_formRef_key" ON "OnboardingSubmission"("tenantId", "kind", "formRef");

-- AddForeignKey
ALTER TABLE "OnboardingDocument" ADD CONSTRAINT "OnboardingDocument_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "OnboardingSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingNote" ADD CONSTRAINT "OnboardingNote_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "OnboardingSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnboardingActivity" ADD CONSTRAINT "OnboardingActivity_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "OnboardingSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ------------------------------------------------------------------
-- Existing onboarding records move into the Hub and keep their numbers.
-- ------------------------------------------------------------------
CREATE FUNCTION pg_temp.hub_list(v TEXT) RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN COALESCE(btrim(v), '') = '' THEN NULL ELSE (SELECT jsonb_agg(btrim(x)) FROM regexp_split_to_table(v, '[,;|\n]+') x WHERE btrim(x) <> '') END
$$;
CREATE FUNCTION pg_temp.hub_norm(v TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(regexp_replace(lower(COALESCE(v, '')), '[^[:alnum:]]', '', 'g'), '(pvtltd|privatelimited|ltd|llc|inc|gmbh|limited|corp|co)$', '')
$$;

UPDATE "OnboardingSubmission" SET
  "profile" = jsonb_strip_nulls(jsonb_build_object(
    'companyName', NULLIF("name", ''), 'entityType', "data"->>'companyType', 'industry', "data"->>'industry', 'website', "data"->>'website', 'incorporatedOn', "data"->>'yearEstablished',
    'registrationNumber', "data"->>'registrationNumber', 'address1', "data"->>'registeredAddress', 'billingAddress', "data"->>'billingAddress', 'country', "data"->>'country', 'state', "data"->>'state',
    'city', "data"->>'city', 'postalCode', "data"->>'pinCode', 'contactName', "data"->>'contactName', 'designation', "data"->>'designation', 'email', "data"->>'officialEmail', 'phone', "data"->>'mobile',
    'alternativeContact', COALESCE("data"->>'alternatePhone', "data"->>'alternateContact'), 'department', "data"->>'department')
    || jsonb_build_object(
    'paymentTerms', "data"->>'paymentTerms', 'currency', "data"->>'currency', 'contractDetails', "data"->>'contractRequirements', 'servicesRequired', pg_temp.hub_list("data"->>'servicesRequired'),
    'projectRequirements', "data"->>'businessRequirements', 'targetGeography', pg_temp.hub_list("data"->>'areasOfOperation'), 'volumes', "data"->>'estimatedVolume', 'instructions', "data"->>'remarks',
    'servicesOffered', pg_temp.hub_list("data"->>'servicesOffered'), 'countriesCovered', pg_temp.hub_list("data"->>'geographicalCoverage'), 'capacity', "data"->>'availableResources', 'rates', "data"->>'pricingStructure')),
  "contactName" = "data"->>'contactName', "email" = "data"->>'officialEmail', "country" = "data"->>'country',
  "services" = ARRAY(SELECT btrim(x) FROM regexp_split_to_table(COALESCE("data"->>'servicesRequired', "data"->>'servicesOffered', ''), '[,;|\n]+') x WHERE btrim(x) <> ''),
  "dupKeys" = ARRAY(
    SELECT 'email:' || lower("data"->>'officialEmail') WHERE COALESCE("data"->>'officialEmail', '') <> ''
    UNION ALL SELECT 'website:' || split_part(regexp_replace(lower("data"->>'website'), '^https?://(www\.)?', ''), '/', 1) WHERE COALESCE("data"->>'website', '') <> ''
    UNION ALL SELECT 'registration:' || regexp_replace(upper("data"->>'registrationNumber'), '[^A-Z0-9]', '', 'g') WHERE length(regexp_replace(COALESCE("data"->>'registrationNumber', ''), '[^A-Za-z0-9]', '', 'g')) >= 4
    UNION ALL SELECT 'name:' || pg_temp.hub_norm("name") WHERE length(pg_temp.hub_norm("name")) >= 3
    UNION ALL SELECT 'tax:' || h FROM jsonb_array_elements_text(COALESCE("data"->'_taxHashes', '[]'::jsonb)) h),
  "receivedAt" = COALESCE("submittedAt", "createdAt"),
  "approvedAt" = CASE WHEN "status" = 'APPROVED' THEN "reviewedAt" END,
  "addedAt" = CASE WHEN "status" = 'APPROVED' AND "companyId" IS NOT NULL THEN "reviewedAt" END,
  "unread" = ("status" = 'SUBMITTED'),
  "status" = CASE WHEN "status" = 'SUBMITTED' THEN 'NEW' WHEN "status" = 'APPROVED' AND "companyId" IS NOT NULL THEN 'ADDED' ELSE "status" END;

INSERT INTO "OnboardingDocument" ("id", "tenantId", "kind", "submissionId", "attachmentId", "category", "name", "mime", "size", "sha256", "fieldName", "versionGroup", "createdAt")
SELECT gen_random_uuid()::text, s."tenantId", s."kind", s."id", a."id",
  CASE d.key WHEN 'registration_certificate' THEN 'REGISTRATION' WHEN 'gst_certificate' THEN 'TAX' WHEN 'pan_document' THEN 'TAX' WHEN 'company_profile' THEN 'PROFILE' WHEN 'agreements' THEN 'AGREEMENT' ELSE 'OTHER' END,
  a."name", a."mime", a."size", encode(sha256(a."data"), 'hex'), d.key, gen_random_uuid()::text, a."createdAt"
FROM "OnboardingSubmission" s
CROSS JOIN LATERAL jsonb_each(COALESCE(s."data"->'_documents', '{}'::jsonb)) d
CROSS JOIN LATERAL jsonb_array_elements_text(d.value) f(id)
JOIN "Attachment" a ON a."id" = f.id
WHERE s."status" <> 'DRAFT';

INSERT INTO "OnboardingActivity" ("id", "tenantId", "formKind", "submissionId", "action", "note", "actorId", "at")
SELECT gen_random_uuid()::text, s."tenantId", s."kind", s."id", COALESCE(h->>'action', 'updated'), h->>'note', u."id", COALESCE((h->>'at')::timestamptz AT TIME ZONE 'UTC', s."createdAt")
FROM "OnboardingSubmission" s
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s."history", '[]'::jsonb)) h
LEFT JOIN "User" u ON u."id" = h->>'by'
WHERE s."status" <> 'DRAFT';
