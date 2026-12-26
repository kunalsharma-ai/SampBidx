-- User & Access Management. Adds only: nobody's present access changes. docs/ACCESS-MANAGEMENT.md
-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "featureLimits" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "accessTemplate" TEXT,
ADD COLUMN     "managedById" TEXT,
ADD COLUMN     "statusChangedAt" TIMESTAMP(3),
ADD COLUMN     "statusChangedById" TEXT,
ADD COLUMN     "statusReason" TEXT,
ADD COLUMN     "suspendedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AccessTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "icon" TEXT NOT NULL DEFAULT 'shield',
    "tone" TEXT NOT NULL DEFAULT '#6366f1',
    "role" "OrgRole" NOT NULL,
    "access" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccessTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "actions" TEXT[],
    "reason" TEXT NOT NULL DEFAULT '',
    "until" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessChange" (
    "id" BIGSERIAL NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT,
    "subject" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "features" TEXT[],
    "reason" TEXT,
    "result" TEXT NOT NULL DEFAULT 'APPLIED',
    "byId" TEXT,
    "byName" TEXT NOT NULL,
    "byRole" TEXT NOT NULL,
    "batchId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccessTemplate_tenantId_name_key" ON "AccessTemplate"("tenantId", "name");

-- CreateIndex
CREATE INDEX "AccessRequest_tenantId_status_createdAt_idx" ON "AccessRequest"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "AccessRequest_userId_status_idx" ON "AccessRequest"("userId", "status");

-- CreateIndex
CREATE INDEX "AccessChange_tenantId_at_idx" ON "AccessChange"("tenantId", "at");

-- CreateIndex
CREATE INDEX "AccessChange_userId_at_idx" ON "AccessChange"("userId", "at");

-- CreateIndex
CREATE INDEX "User_managedById_idx" ON "User"("managedById");


-- The right to manage other Super Admins now also exists on Super Admins themselves.
ALTER TABLE "User" DROP CONSTRAINT "User_admin_rights_only_for_admins";
ALTER TABLE "User" ADD CONSTRAINT "User_admin_rights_only_for_admins" CHECK (role = 'ADMIN' OR ("manageScope" = 'TEAMS' AND NOT "mayManageAdmins" AND (NOT "mayManageSuperAdmins" OR role = 'SUPER_ADMIN')));

-- Until now every Super Admin could manage the others. Those who exist keep that right; from now on the primary Super Admin gives it.
UPDATE "User" u SET "mayManageSuperAdmins" = true WHERE u.role = 'SUPER_ADMIN' AND NOT EXISTS (SELECT 1 FROM "Tenant" t WHERE t."primaryAdminId" = u.id);

-- The history of access changes is append-only, like the other histories.
CREATE TRIGGER access_change_no_change BEFORE UPDATE OR DELETE ON "AccessChange" FOR EACH ROW EXECUTE FUNCTION bid_history_immutable();

-- An organisation still cannot lose its owner by accident. Only the Console can suspend that account, which sets this flag inside its own transaction.
CREATE OR REPLACE FUNCTION primary_admin_protected() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Tenant" t WHERE t."primaryAdminId" = OLD.id) THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'The primary Super Admin cannot be removed';
    ELSIF NEW.role IS DISTINCT FROM 'SUPER_ADMIN' AND OLD.role = 'SUPER_ADMIN' THEN
      RAISE EXCEPTION 'The primary Super Admin cannot be demoted or deactivated';
    ELSIF NEW.status <> 'ACTIVE' AND OLD.status = 'ACTIVE' AND NOT (NEW.status = 'INACTIVE' AND current_setting('sbx.console', true) = 'suspend') THEN
      RAISE EXCEPTION 'The primary Super Admin cannot be demoted or deactivated';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
