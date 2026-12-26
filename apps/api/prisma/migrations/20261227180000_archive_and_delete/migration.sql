-- One archive and one permanent deletion for every kind of record. Nothing that exists today is changed or removed.
-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "OnboardingSubmission" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "VendorRfq" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "RecordArchive" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "reason" TEXT,
    "archivedById" TEXT,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecordArchive_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeletedRecord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ref" TEXT,
    "externalSource" TEXT,
    "externalId" TEXT,
    "reason" TEXT NOT NULL,
    "removed" JSONB NOT NULL DEFAULT '{}',
    "kept" JSONB NOT NULL DEFAULT '{}',
    "deletedById" TEXT,
    "deletedByName" TEXT,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeletedRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecordArchive_tenantId_kind_idx" ON "RecordArchive"("tenantId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "RecordArchive_kind_entityId_key" ON "RecordArchive"("kind", "entityId");

-- CreateIndex
CREATE INDEX "DeletedRecord_tenantId_deletedAt_idx" ON "DeletedRecord"("tenantId", "deletedAt");

-- CreateIndex
CREATE INDEX "DeletedRecord_tenantId_externalSource_externalId_idx" ON "DeletedRecord"("tenantId", "externalSource", "externalId");

-- What was deleted stays on record: rows are only ever added.
CREATE TRIGGER deleted_record_no_change BEFORE UPDATE OR DELETE ON "DeletedRecord" FOR EACH ROW EXECUTE FUNCTION bid_history_immutable();

-- A deleted account never comes back to life.
ALTER TABLE "User" ADD CONSTRAINT "User_deleted_stays_archived" CHECK ("deletedAt" IS NULL OR status = 'ARCHIVED');
