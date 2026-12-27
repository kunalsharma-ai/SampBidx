-- External workspaces: portals with own accounts for clients and vendors. New tables, and two empty columns on Rfq.
-- AlterTable
ALTER TABLE "Rfq" ADD COLUMN     "extUserId" TEXT,
ADD COLUMN     "extWorkspaceId" TEXT;

-- CreateTable
CREATE TABLE "ExternalWorkspace" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "managerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "statusReason" TEXT,
    "startsAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "modules" TEXT[],
    "needsApproval" BOOLEAN NOT NULL DEFAULT true,
    "maxUsers" INTEGER NOT NULL DEFAULT 10,
    "mfa" TEXT NOT NULL DEFAULT 'OPTIONAL',
    "activatedAt" TIMESTAMP(3),
    "lastActiveAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalWorkspace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalUser" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "jobTitle" TEXT,
    "phone" TEXT,
    "preset" TEXT NOT NULL DEFAULT 'VIEWER',
    "permissions" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "passwordHash" TEXT NOT NULL,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
    "tempPasswordExpiresAt" TIMESTAMP(3),
    "passwordChangedAt" TIMESTAMP(3),
    "failedLogins" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "mfaSecretEnc" TEXT,
    "mfaPendingEnc" TEXT,
    "emailNews" BOOLEAN NOT NULL DEFAULT true,
    "invitedAt" TIMESTAMP(3),
    "inviteOpenedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdByExtId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'FULL',
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "ExternalSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalLogin" (
    "id" BIGSERIAL NOT NULL,
    "tenantId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT,
    "username" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "reason" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalLogin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalDraft" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT,
    "data" JSONB NOT NULL,
    "attachmentIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalDraft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalMessage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "rfqId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'GENERAL',
    "fromUs" BOOLEAN NOT NULL,
    "userId" TEXT,
    "extUserId" TEXT,
    "authorName" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "attachmentIds" TEXT[],
    "needsAnswer" BOOLEAN NOT NULL DEFAULT false,
    "answeredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalNotice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "path" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalRelease" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'QUOTATION',
    "vendorRfqId" TEXT,
    "number" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "data" JSONB,
    "note" TEXT,
    "attachmentId" TEXT,
    "validUntil" TIMESTAMP(3),
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "firstViewedAt" TIMESTAMP(3),
    "response" TEXT,
    "responseNote" TEXT,
    "respondedAt" TIMESTAMP(3),
    "respondedById" TEXT,
    "respondedName" TEXT,
    "respondedIp" TEXT,

    CONSTRAINT "ExternalRelease_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExternalWorkspace_slug_key" ON "ExternalWorkspace"("slug");

-- CreateIndex
CREATE INDEX "ExternalWorkspace_tenantId_side_status_idx" ON "ExternalWorkspace"("tenantId", "side", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalWorkspace_tenantId_code_key" ON "ExternalWorkspace"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalWorkspace_tenantId_companyId_side_key" ON "ExternalWorkspace"("tenantId", "companyId", "side");

-- CreateIndex
CREATE INDEX "ExternalUser_tenantId_idx" ON "ExternalUser"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalUser_workspaceId_username_key" ON "ExternalUser"("workspaceId", "username");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalUser_workspaceId_email_key" ON "ExternalUser"("workspaceId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalSession_tokenHash_key" ON "ExternalSession"("tokenHash");

-- CreateIndex
CREATE INDEX "ExternalSession_userId_revokedAt_idx" ON "ExternalSession"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "ExternalLogin_workspaceId_at_idx" ON "ExternalLogin"("workspaceId", "at");

-- CreateIndex
CREATE INDEX "ExternalLogin_userId_at_idx" ON "ExternalLogin"("userId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalToken_tokenHash_key" ON "ExternalToken"("tokenHash");

-- CreateIndex
CREATE INDEX "ExternalToken_userId_idx" ON "ExternalToken"("userId");

-- CreateIndex
CREATE INDEX "ExternalDraft_workspaceId_updatedAt_idx" ON "ExternalDraft"("workspaceId", "updatedAt");

-- CreateIndex
CREATE INDEX "ExternalMessage_workspaceId_createdAt_idx" ON "ExternalMessage"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "ExternalMessage_rfqId_idx" ON "ExternalMessage"("rfqId");

-- CreateIndex
CREATE INDEX "ExternalNotice_userId_createdAt_idx" ON "ExternalNotice"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ExternalRelease_tenantId_status_idx" ON "ExternalRelease"("tenantId", "status");

-- CreateIndex
CREATE INDEX "ExternalRelease_workspaceId_status_idx" ON "ExternalRelease"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalRelease_bidId_workspaceId_kind_number_key" ON "ExternalRelease"("bidId", "workspaceId", "kind", "number");

-- CreateIndex
CREATE INDEX "Rfq_extWorkspaceId_idx" ON "Rfq"("extWorkspaceId");

-- CreateTable
CREATE TABLE "ExternalAward" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "vendorRfqId" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AWARDED',
    "data" JSONB NOT NULL,
    "awardedById" TEXT NOT NULL,
    "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ackAt" TIMESTAMP(3),
    "ackById" TEXT,
    "ackName" TEXT,
    "ackNote" TEXT,
    "ackIp" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,

    CONSTRAINT "ExternalAward_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExternalAward_tenantId_ref_key" ON "ExternalAward"("tenantId", "ref");
CREATE INDEX "ExternalAward_workspaceId_status_idx" ON "ExternalAward"("workspaceId", "status");
CREATE INDEX "ExternalAward_inviteId_idx" ON "ExternalAward"("inviteId");
-- One award at a time for each vendor of a request
CREATE UNIQUE INDEX "ExternalAward_open" ON "ExternalAward"("inviteId") WHERE "status" <> 'CANCELLED';

-- AddForeignKey
ALTER TABLE "Rfq" ADD CONSTRAINT "Rfq_extWorkspaceId_fkey" FOREIGN KEY ("extWorkspaceId") REFERENCES "ExternalWorkspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalWorkspace" ADD CONSTRAINT "ExternalWorkspace_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalWorkspace" ADD CONSTRAINT "ExternalWorkspace_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalUser" ADD CONSTRAINT "ExternalUser_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ExternalWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalSession" ADD CONSTRAINT "ExternalSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "ExternalUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalLogin" ADD CONSTRAINT "ExternalLogin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "ExternalUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalToken" ADD CONSTRAINT "ExternalToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "ExternalUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalDraft" ADD CONSTRAINT "ExternalDraft_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ExternalWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalMessage" ADD CONSTRAINT "ExternalMessage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ExternalWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalMessage" ADD CONSTRAINT "ExternalMessage_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "Rfq"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalNotice" ADD CONSTRAINT "ExternalNotice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "ExternalUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalRelease" ADD CONSTRAINT "ExternalRelease_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ExternalWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalRelease" ADD CONSTRAINT "ExternalRelease_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "ExternalRelease" ADD CONSTRAINT "ExternalRelease_vendorRfqId_fkey" FOREIGN KEY ("vendorRfqId") REFERENCES "VendorRfq"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalAward" ADD CONSTRAINT "ExternalAward_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "ExternalWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalAward" ADD CONSTRAINT "ExternalAward_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalAward" ADD CONSTRAINT "ExternalAward_vendorRfqId_fkey" FOREIGN KEY ("vendorRfqId") REFERENCES "VendorRfq"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalAward" ADD CONSTRAINT "ExternalAward_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "VendorInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The last line of defence: a record can never be filed under a workspace of another organisation or of another company, whatever the application does.
CREATE FUNCTION sbx_ext_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE w RECORD; c RECORD; v RECORD;
BEGIN
  IF TG_TABLE_NAME = 'ExternalWorkspace' THEN
    SELECT "tenantId", "type"::text AS type INTO c FROM "Company" WHERE id = NEW."companyId";
    IF c."tenantId" IS DISTINCT FROM NEW."tenantId" THEN RAISE EXCEPTION 'external workspace: company of another organisation'; END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'Rfq' THEN
    IF NEW."extWorkspaceId" IS NULL THEN RETURN NEW; END IF;
    SELECT "tenantId", side INTO w FROM "ExternalWorkspace" WHERE id = NEW."extWorkspaceId";
    IF w."tenantId" IS DISTINCT FROM NEW."tenantId" OR w.side IS DISTINCT FROM 'CLIENT' THEN RAISE EXCEPTION 'request: workspace of another organisation or side'; END IF;
    RETURN NEW;
  END IF;
  SELECT "tenantId", side, "companyId" INTO w FROM "ExternalWorkspace" WHERE id = NEW."workspaceId";
  IF w."tenantId" IS DISTINCT FROM NEW."tenantId" THEN RAISE EXCEPTION 'external record: workspace of another organisation'; END IF;
  IF TG_TABLE_NAME = 'ExternalAward' THEN
    SELECT i."tenantId", i."vendorId", i."vendorRfqId", r."bidId" INTO v FROM "VendorInvite" i JOIN "VendorRfq" r ON r.id = i."vendorRfqId" WHERE i.id = NEW."inviteId";
    IF v."tenantId" IS DISTINCT FROM NEW."tenantId" OR v."vendorId" IS DISTINCT FROM w."companyId" OR v."vendorRfqId" IS DISTINCT FROM NEW."vendorRfqId" OR v."bidId" IS DISTINCT FROM NEW."bidId" OR w.side <> 'VENDOR' THEN RAISE EXCEPTION 'award: this invitation belongs to another vendor'; END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'ExternalRelease' THEN
    -- Read only here: other tables have no such column
    IF NEW.kind = 'VENDOR_RFQ' THEN
      SELECT "tenantId", "bidId" INTO v FROM "VendorRfq" WHERE id = NEW."vendorRfqId";
      IF v."tenantId" IS DISTINCT FROM NEW."tenantId" OR v."bidId" IS DISTINCT FROM NEW."bidId" OR w.side <> 'VENDOR' THEN RAISE EXCEPTION 'release: this request belongs to another organisation or bid'; END IF;
      RETURN NEW;
    END IF;
    SELECT "tenantId", "clientId" INTO c FROM "Bid" WHERE id = NEW."bidId";
    IF c."tenantId" IS DISTINCT FROM NEW."tenantId" OR c."clientId" IS DISTINCT FROM w."companyId" OR w.side <> 'CLIENT' THEN RAISE EXCEPTION 'release: this bid belongs to another client'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sbx_ext_workspace BEFORE INSERT OR UPDATE OF "tenantId", "companyId" ON "ExternalWorkspace" FOR EACH ROW EXECUTE FUNCTION sbx_ext_check();
CREATE TRIGGER sbx_ext_user BEFORE INSERT OR UPDATE OF "tenantId", "workspaceId" ON "ExternalUser" FOR EACH ROW EXECUTE FUNCTION sbx_ext_check();
CREATE TRIGGER sbx_ext_draft BEFORE INSERT OR UPDATE OF "tenantId", "workspaceId" ON "ExternalDraft" FOR EACH ROW EXECUTE FUNCTION sbx_ext_check();
CREATE TRIGGER sbx_ext_message BEFORE INSERT OR UPDATE OF "tenantId", "workspaceId" ON "ExternalMessage" FOR EACH ROW EXECUTE FUNCTION sbx_ext_check();
CREATE TRIGGER sbx_ext_release BEFORE INSERT OR UPDATE OF "tenantId", "workspaceId", "bidId", "kind", "vendorRfqId" ON "ExternalRelease" FOR EACH ROW EXECUTE FUNCTION sbx_ext_check();
CREATE TRIGGER sbx_ext_rfq BEFORE INSERT OR UPDATE OF "extWorkspaceId" ON "Rfq" FOR EACH ROW EXECUTE FUNCTION sbx_ext_check();
CREATE TRIGGER sbx_ext_award BEFORE INSERT OR UPDATE OF "tenantId", "workspaceId", "bidId", "vendorRfqId", "inviteId" ON "ExternalAward" FOR EACH ROW EXECUTE FUNCTION sbx_ext_check();

-- Files of the workspaces count for the storage of the plan like all files that people attach
CREATE OR REPLACE FUNCTION sbx_people_file(scope text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT scope IN ('procurement', 'remark', 'contract', 'rfq', 'vendor_quote', 'submission', 'client_document', 'onboarding', 'company_file', 'note', 'external')
$$;
