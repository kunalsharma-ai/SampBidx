-- Puts back the structure from before 20261224120000_universal_roles. Run it with the application stopped:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f prisma/rollback/20261224120000_universal_roles.sql
-- then start the previous version. All business records and accounts stay. What has no place in the old structure is
-- mapped to the safer side: archived accounts and organisations become suspended, a new team becomes a Bid Executive
-- workspace unless only Admins work in it, and new teams start without any feature until a Super administrator gives them some.
-- Access given to single people and role changes made since the upgrade are lost, because the old structure cannot hold them.

DROP TRIGGER primary_admin_check ON "Tenant";
DROP TRIGGER primary_admin_guard ON "User";
DROP TRIGGER user_organisation_check ON "User";
DROP TRIGGER user_number_on_insert ON "User";
DROP FUNCTION primary_admin_valid();
DROP FUNCTION primary_admin_protected();
DROP FUNCTION user_stays_in_organisation();
DROP FUNCTION user_number();
ALTER TABLE "User" DROP CONSTRAINT "User_role_matches_account", DROP CONSTRAINT "User_manageScope_known", DROP CONSTRAINT "User_admin_rights_only_for_admins";
CREATE OR REPLACE FUNCTION bid_history_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION archive_deletion_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ArchiveDeletion is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('sbx.archive', true) = 'verified' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AuditLog is append-only';
END;
$$ LANGUAGE plpgsql;

-- Workspaces
CREATE TYPE "WorkspaceType" AS ENUM ('MANAGER', 'EXECUTIVE');
ALTER TABLE "Workspace" ADD COLUMN "type" "WorkspaceType", ADD COLUMN "grants" JSONB NOT NULL DEFAULT '{}';
UPDATE "Workspace" w SET type = b.type::"WorkspaceType", grants = b.grants FROM "sbx_roles_backup"."Workspace" b WHERE b.id = w.id;
UPDATE "Workspace" w SET type = (CASE WHEN EXISTS (SELECT 1 FROM "User" u WHERE u."workspaceId" = w.id AND u.role = 'ADMIN')
    AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."workspaceId" = w.id AND u.role = 'MEMBER') THEN 'MANAGER' ELSE 'EXECUTIVE' END)::"WorkspaceType" WHERE type IS NULL;
ALTER TABLE "Workspace" ALTER COLUMN "type" SET NOT NULL, DROP COLUMN "kind", DROP COLUMN "description";
DROP TYPE "TeamKind";
DROP INDEX "Workspace_tenantId_idx";
CREATE INDEX "Workspace_tenantId_type_idx" ON "Workspace"("tenantId", "type");

-- People. Someone who was active before the upgrade and only stopped by it gets the old status back; everyone else keeps today's.
ALTER TABLE "User" ADD COLUMN "tenantRole" TEXT NOT NULL DEFAULT 'MEMBER';
UPDATE "User" SET "tenantRole" = 'SUPER_ADMIN' WHERE role = 'SUPER_ADMIN';
ALTER TYPE "UserStatus" RENAME TO "UserStatus_new";
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED');
ALTER TABLE "User" ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "UserStatus" USING ((CASE WHEN status::text = 'ACTIVE' THEN 'ACTIVE' ELSE 'SUSPENDED' END)::"UserStatus"),
  ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
DROP TYPE "UserStatus_new";
UPDATE "User" u SET status = 'ACTIVE' FROM "sbx_roles_backup"."User" b
  WHERE b.id = u.id AND b.status = 'ACTIVE' AND u.status = 'SUSPENDED' AND u."archivedAt" IS NULL AND u."tenantRole" = 'MEMBER'
    AND NOT EXISTS (SELECT 1 FROM "Workspace" w WHERE w.id = u."workspaceId" AND w."archivedAt" IS NULL);
UPDATE "User" SET preferences = jsonb_set(preferences, '{dashboard}', (
    SELECT COALESCE(jsonb_object_agg(CASE key WHEN 'admin' THEN 'manager' WHEN 'member' THEN 'executive' ELSE key END, value), '{}'::jsonb) FROM jsonb_each(preferences->'dashboard')))
  WHERE jsonb_typeof(preferences->'dashboard') = 'object';
DROP INDEX "User_tenantId_status_idx";
DROP INDEX "User_tenantId_role_idx";
DROP INDEX "User_tenantId_userNo_key";
CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");
ALTER TABLE "User" DROP COLUMN "role", DROP COLUMN "access", DROP COLUMN "manageScope", DROP COLUMN "managedTeamIds",
  DROP COLUMN "mayManageAdmins", DROP COLUMN "mayManageSuperAdmins", DROP COLUMN "userNo", DROP COLUMN "archivedAt", DROP COLUMN "archivedById";
DROP TYPE "OrgRole";

-- Organisations
DROP INDEX "Tenant_primaryAdminId_key";
ALTER TABLE "Tenant" DROP COLUMN "statusBeforeArchive";
ALTER TYPE "TenantStatus" RENAME TO "TenantStatus_new";
CREATE TYPE "TenantStatus" AS ENUM ('TRIAL', 'ACTIVE', 'INACTIVE', 'SUSPENDED');
ALTER TABLE "Tenant" ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "TenantStatus" USING ((CASE WHEN status::text = 'ARCHIVED' THEN 'SUSPENDED' ELSE status::text END)::"TenantStatus"),
  ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
DROP TYPE "TenantStatus_new";
ALTER TABLE "Tenant" DROP COLUMN "roleAccess", DROP COLUMN "primaryAdminId", DROP COLUMN "userSeq", DROP COLUMN "archivedAt", DROP COLUMN "archivedById",
  DROP COLUMN "archiveReason", DROP COLUMN "restoredAt", DROP COLUMN "restoredById";
-- Total users and storage may have changed since; only the two workspace limits come back.
UPDATE "Plan" p SET limits = p.limits || jsonb_strip_nulls(jsonb_build_object('managerWorkspaces', b.limits->'managerWorkspaces', 'executiveWorkspaces', b.limits->'executiveWorkspaces')) FROM "sbx_roles_backup"."Plan" b WHERE b.id = p.id;
UPDATE "Tenant" t SET "limitOverrides" = t."limitOverrides" || jsonb_strip_nulls(jsonb_build_object('managerWorkspaces', b."limitOverrides"->'managerWorkspaces', 'executiveWorkspaces', b."limitOverrides"->'executiveWorkspaces')) FROM "sbx_roles_backup"."Tenant" b WHERE b.id = t.id;

-- Settings
UPDATE "Feature" SET levels = array_replace(array_replace(levels, 'admin', 'manager'), 'member', 'executive');
UPDATE "Feature" f SET levels = b.levels, name = b.name, description = b.description FROM "sbx_roles_backup"."Feature" b WHERE b.key = f.key;
UPDATE "FeatureModule" m SET name = b.name FROM "sbx_roles_backup"."FeatureModule" b WHERE b.key = m.key;
ALTER TABLE "EmailPolicy" RENAME COLUMN "adminMode" TO "managerMode";
ALTER TABLE "EmailPolicy" RENAME COLUMN "memberMode" TO "executiveMode";
ALTER TABLE "EmailPolicy" RENAME COLUMN "adminCanEdit" TO "managerCanEdit";
ALTER TABLE "EmailPolicy" RENAME COLUMN "adminCanDelete" TO "managerCanDelete";
ALTER TABLE "EmailPolicy" RENAME COLUMN "memberCanEdit" TO "executiveCanEdit";
ALTER TABLE "EmailPolicy" RENAME COLUMN "memberCanDelete" TO "executiveCanDelete";
UPDATE "EmailPolicy" SET features = (features - 'admin' - 'member')
  || CASE WHEN features ? 'admin' THEN jsonb_build_object('manager', features->'admin') ELSE '{}'::jsonb END
  || CASE WHEN features ? 'member' THEN jsonb_build_object('executive', features->'member') ELSE '{}'::jsonb END;
UPDATE "MailTemplate" SET "sharedWith" = array_replace(array_replace("sharedWith", 'admin', 'manager'), 'member', 'executive');
-- Open invitations without a team cannot exist in the old structure.
UPDATE "Invitation" SET "revokedAt" = now() WHERE level <> 'super' AND "workspaceId" IS NULL AND "usedAt" IS NULL AND "revokedAt" IS NULL;
UPDATE "Invitation" i SET level = CASE WHEN level = 'super' THEN level WHEN (SELECT w.type FROM "Workspace" w WHERE w.id = i."workspaceId") = 'MANAGER' THEN 'manager' ELSE 'executive' END;
UPDATE "Registration" SET "requestedLevel" = CASE "requestedLevel" WHEN 'admin' THEN 'manager' WHEN 'member' THEN 'executive' ELSE "requestedLevel" END;
ALTER TABLE "Approval" ALTER COLUMN "level" SET DEFAULT 'MANAGER';
ALTER TABLE "ReviewRequest" ALTER COLUMN "level" SET DEFAULT 'MANAGER';
UPDATE "Approval" SET level = 'MANAGER' WHERE level = 'ADMIN';
UPDATE "ReviewRequest" SET level = 'MANAGER' WHERE level = 'ADMIN';
UPDATE "Tenant" SET settings = jsonb_set(settings, '{bidOps,approval}', (settings#>'{bidOps,approval}') - 'adminLimit' || jsonb_build_object('managerLimit', settings#>'{bidOps,approval,adminLimit}'))
  WHERE settings#>'{bidOps,approval}' ? 'adminLimit';
UPDATE "Tenant" SET settings = jsonb_set(settings, '{chatPolicy}', jsonb_strip_nulls(jsonb_build_object(
    'execCanMessageSuper', settings#>'{chatPolicy,memberCanMessageSuper}', 'execCanCreateGroups', settings#>'{chatPolicy,memberCanCreateGroups}',
    'managerCanCreateGroups', settings#>'{chatPolicy,adminCanCreateGroups}', 'crossDeskExecutives', settings#>'{chatPolicy,crossTeamMembers}')))
  WHERE jsonb_typeof(settings->'chatPolicy') = 'object';
UPDATE "SystemState" s SET settings = CASE WHEN b.settings#>'{greeting,messages}' IS NULL THEN s.settings #- '{greeting,messages}' ELSE jsonb_set(s.settings, '{greeting,messages}', b.settings#>'{greeting,messages}') END
  FROM "sbx_roles_backup"."SystemState" b WHERE b.id = s.id AND s.settings ? 'greeting';

DROP SCHEMA "sbx_roles_backup" CASCADE;
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224120000_universal_roles';
