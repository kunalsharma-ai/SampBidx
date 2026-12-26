-- Records archived with this version would show up again in the lists of the older one, so bring them back or delete them first.
-- Records that were deleted permanently stay deleted. The list of what was deleted goes away with this rollback; the audit trail keeps it.
DROP TABLE IF EXISTS "DeletedRecord";
DROP TABLE IF EXISTS "RecordArchive";
ALTER TABLE "User" DROP CONSTRAINT IF EXISTS "User_deleted_stays_archived";
ALTER TABLE "User" DROP COLUMN IF EXISTS "deletedAt";
ALTER TABLE "VendorRfq" DROP COLUMN IF EXISTS "archivedAt";
ALTER TABLE "PurchaseOrder" DROP COLUMN IF EXISTS "archivedAt";
ALTER TABLE "OnboardingSubmission" DROP COLUMN IF EXISTS "archivedAt";
ALTER TABLE "Contract" DROP COLUMN IF EXISTS "archivedAt";
