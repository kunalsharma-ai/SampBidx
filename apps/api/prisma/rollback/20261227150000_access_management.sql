-- Takes User & Access Management out again. Suspended owners become active first, because the older rule does not allow it otherwise.
-- Single actions and end dates inside "User"."access" stay in place; the older version reads the level only, so check people with custom actions first.
UPDATE "User" u SET status = 'ACTIVE' FROM "Tenant" t WHERE t."primaryAdminId" = u.id AND u.status = 'INACTIVE';
UPDATE "User" SET access = '{}' WHERE role = 'SUPER_ADMIN';
UPDATE "User" SET "mayManageSuperAdmins" = false WHERE role = 'SUPER_ADMIN';
ALTER TABLE "User" DROP CONSTRAINT "User_admin_rights_only_for_admins";
ALTER TABLE "User" ADD CONSTRAINT "User_admin_rights_only_for_admins" CHECK (role = 'ADMIN' OR ("manageScope" = 'TEAMS' AND NOT "mayManageAdmins" AND NOT "mayManageSuperAdmins"));
CREATE OR REPLACE FUNCTION primary_admin_protected() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Tenant" t WHERE t."primaryAdminId" = OLD.id) THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'The primary Super Admin cannot be removed';
    ELSIF (NEW.role IS DISTINCT FROM 'SUPER_ADMIN' AND OLD.role = 'SUPER_ADMIN') OR (NEW.status <> 'ACTIVE' AND OLD.status = 'ACTIVE') THEN
      RAISE EXCEPTION 'The primary Super Admin cannot be demoted or deactivated';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TABLE IF EXISTS "AccessChange", "AccessRequest", "AccessTemplate";
DROP INDEX IF EXISTS "User_managedById_idx";
ALTER TABLE "User" DROP COLUMN IF EXISTS "managedById", DROP COLUMN IF EXISTS "accessTemplate", DROP COLUMN IF EXISTS "suspendedAt", DROP COLUMN IF EXISTS "statusReason", DROP COLUMN IF EXISTS "statusChangedAt", DROP COLUMN IF EXISTS "statusChangedById";
ALTER TABLE "Tenant" DROP COLUMN IF EXISTS "featureLimits";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261227150000_access_management';
