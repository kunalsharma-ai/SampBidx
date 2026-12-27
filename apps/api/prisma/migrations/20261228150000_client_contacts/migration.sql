-- Several contacts per client with their details, a history of each contact, and the recipients of one bid.
-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "altEmail" TEXT,
ADD COLUMN     "altPhone" TEXT,
ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'CONTACT',
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "inactiveAt" TIMESTAMP(3),
ADD COLUMN     "inactiveReason" TEXT,
ADD COLUMN     "location" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "whatsapp" TEXT;

-- CreateTable
CREATE TABLE "ContactChange" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "changes" JSONB NOT NULL DEFAULT '[]',
    "reason" TEXT,
    "byId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidRecipient" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "designation" TEXT,
    "department" TEXT,
    "phone" TEXT,
    "notes" TEXT,
    "category" TEXT,
    "source" TEXT NOT NULL DEFAULT 'DIRECTORY',
    "contactId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BidRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContactChange_tenantId_companyId_at_idx" ON "ContactChange"("tenantId", "companyId", "at");

-- CreateIndex
CREATE INDEX "ContactChange_contactId_at_idx" ON "ContactChange"("contactId", "at");

-- CreateIndex
CREATE INDEX "BidRecipient_tenantId_email_idx" ON "BidRecipient"("tenantId", "email");

-- CreateIndex
CREATE INDEX "BidRecipient_contactId_idx" ON "BidRecipient"("contactId");

-- CreateIndex
CREATE UNIQUE INDEX "BidRecipient_bidId_email_key" ON "BidRecipient"("bidId", "email");

-- CreateIndex
CREATE INDEX "Contact_tenantId_email_idx" ON "Contact"("tenantId", "email");

-- AddForeignKey
ALTER TABLE "ContactChange" ADD CONSTRAINT "ContactChange_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BidRecipient" ADD CONSTRAINT "BidRecipient_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Contacts that exist keep every value. Their kind follows from the marks they already have.
UPDATE "Contact" SET "category" = CASE WHEN "isPrimary" THEN 'PRIMARY' WHEN "defaultCc" THEN 'CC' WHEN "defaultTo" THEN 'PRIMARY' ELSE 'CONTACT' END, "updatedAt" = "createdAt";

-- The new right is part of every plan and organisation that has Clients.
UPDATE "Plan" SET "features" = array_append("features", 'client_contacts') WHERE 'clients' = ANY("features") AND NOT ('client_contacts' = ANY("features"));
UPDATE "Tenant" SET "extraFeatures" = array_append("extraFeatures", 'client_contacts') WHERE 'clients' = ANY("extraFeatures") AND NOT ('client_contacts' = ANY("extraFeatures"));
UPDATE "Tenant" SET "removedFeatures" = array_append("removedFeatures", 'client_contacts') WHERE 'clients' = ANY("removedFeatures") AND NOT ('client_contacts' = ANY("removedFeatures"));

-- Whoever has their own access to Clients keeps what they could do with contacts: change them with Edit, add them on a bid with View.
CREATE FUNCTION "_contacts_grant"(g jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  IF g IS NULL OR jsonb_typeof(g) <> 'object' THEN RETURN g; END IF;
  RETURN (g - 'actions') || jsonb_build_object('level', CASE
    WHEN g->>'level' = 'none' THEN 'none'
    WHEN g ? 'actions' THEN CASE WHEN g->'actions' ? 'edit' THEN 'full' ELSE 'view' END
    WHEN g->>'level' IN ('edit', 'full') THEN 'full'
    ELSE 'edit' END)
    || CASE WHEN jsonb_typeof(g->'then') = 'object' THEN jsonb_build_object('then', "_contacts_grant"(g->'then')) ELSE '{}'::jsonb END;
END $$;
UPDATE "User" SET "access" = "access" || jsonb_build_object('client_contacts', "_contacts_grant"("access"->'clients')) WHERE jsonb_typeof("access") = 'object' AND "access" ? 'clients' AND NOT ("access" ? 'client_contacts');
UPDATE "AccessTemplate" SET "access" = "access" || jsonb_build_object('client_contacts', "_contacts_grant"("access"->'clients')) WHERE jsonb_typeof("access") = 'object' AND "access" ? 'clients' AND NOT ("access" ? 'client_contacts');
UPDATE "Tenant" SET "featureLimits" = "featureLimits" || jsonb_build_object('client_contacts', "_contacts_grant"("featureLimits"->'clients')) WHERE jsonb_typeof("featureLimits") = 'object' AND "featureLimits" ? 'clients' AND NOT ("featureLimits" ? 'client_contacts');
UPDATE "Tenant" t SET "roleAccess" = (
  SELECT jsonb_object_agg(l.key, l.value || CASE WHEN l.value ? 'clients' AND NOT (l.value ? 'client_contacts') THEN jsonb_build_object('client_contacts', "_contacts_grant"(l.value->'clients')) ELSE '{}'::jsonb END)
  FROM jsonb_each(t."roleAccess") AS l(key, value))
WHERE jsonb_typeof("roleAccess") = 'object' AND "roleAccess" <> '{}'::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_each(t."roleAccess") AS x(key, value) WHERE jsonb_typeof(x.value) <> 'object');
DROP FUNCTION "_contacts_grant"(jsonb);
