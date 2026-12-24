-- One hierarchy for every organisation: Super Admin, Admin, Member. Console Admins stay platform accounts.
-- Replaces the Bid Manager / Bid Executive workspace types, access held by workspaces, and per-workspace plan limits.
-- Nothing that belongs to a client is deleted. Every value this migration changes is first copied to the schema
-- "sbx_roles_backup"; prisma/rollback/20261224120000_universal_roles.sql puts the old structure back from it.

-- ---------------------------------------------------------------- 1. Copy of the old structure
CREATE SCHEMA "sbx_roles_backup";
CREATE TABLE "sbx_roles_backup"."User"        AS SELECT id, "tenantRole", "workspaceId", status::text AS status, preferences FROM "User";
CREATE TABLE "sbx_roles_backup"."Workspace"   AS SELECT id, type::text AS type, grants FROM "Workspace";
CREATE TABLE "sbx_roles_backup"."Tenant"      AS SELECT id, "limitOverrides", settings FROM "Tenant";
CREATE TABLE "sbx_roles_backup"."Plan"        AS SELECT id, limits FROM "Plan";
CREATE TABLE "sbx_roles_backup"."Feature"     AS SELECT key, levels, name, description FROM "Feature";
CREATE TABLE "sbx_roles_backup"."FeatureModule" AS SELECT key, name FROM "FeatureModule";
CREATE TABLE "sbx_roles_backup"."SystemState" AS SELECT id, settings FROM "SystemState";
CREATE TABLE "sbx_roles_backup"."EmailPolicy" AS SELECT "tenantId", features FROM "EmailPolicy";

-- ---------------------------------------------------------------- 2. New structure
CREATE TYPE "OrgRole" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'MEMBER');
CREATE TYPE "TeamKind" AS ENUM ('TEAM', 'DEPARTMENT', 'WORKSPACE');

ALTER TYPE "TenantStatus" RENAME TO "TenantStatus_old";
CREATE TYPE "TenantStatus" AS ENUM ('TRIAL', 'ACTIVE', 'INACTIVE', 'SUSPENDED', 'ARCHIVED');
ALTER TABLE "Tenant" ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "TenantStatus" USING (status::text::"TenantStatus"),
  ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
DROP TYPE "TenantStatus_old";

ALTER TABLE "Tenant" ADD COLUMN "roleAccess" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "primaryAdminId" TEXT,
  ADD COLUMN "userSeq" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "archivedAt" TIMESTAMP(3),
  ADD COLUMN "archivedById" TEXT,
  ADD COLUMN "archiveReason" TEXT,
  ADD COLUMN "statusBeforeArchive" "TenantStatus",
  ADD COLUMN "restoredAt" TIMESTAMP(3),
  ADD COLUMN "restoredById" TEXT;

ALTER TABLE "User" ADD COLUMN "role" "OrgRole",
  ADD COLUMN "access" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "manageScope" TEXT NOT NULL DEFAULT 'TEAMS',
  ADD COLUMN "managedTeamIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "mayManageAdmins" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "mayManageSuperAdmins" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "userNo" INTEGER,
  ADD COLUMN "archivedAt" TIMESTAMP(3),
  ADD COLUMN "archivedById" TEXT;

ALTER TABLE "Workspace" ADD COLUMN "kind" "TeamKind" NOT NULL DEFAULT 'TEAM', ADD COLUMN "description" TEXT;

-- ---------------------------------------------------------------- 3. People
-- People who could not sign in, because they had no workspace or it was archived, stay unable to sign in.
-- A Super Admin can activate them again. Suspended becomes Inactive.
ALTER TYPE "UserStatus" RENAME TO "UserStatus_old";
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');
ALTER TABLE "User" ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "UserStatus" USING ((CASE WHEN status::text = 'ACTIVE' THEN 'ACTIVE' ELSE 'INACTIVE' END)::"UserStatus"),
  ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
DROP TYPE "UserStatus_old";
UPDATE "User" u SET status = 'INACTIVE'
  WHERE NOT u."isPlatform" AND u."tenantRole" <> 'SUPER_ADMIN' AND u.status = 'ACTIVE'
    AND NOT EXISTS (SELECT 1 FROM "Workspace" w WHERE w.id = u."workspaceId" AND w."archivedAt" IS NULL);

-- Super administrators stay Super Admins, people of Bid Manager workspaces become Admins of the same team
-- (and the teams below it, as before), everyone else becomes a Member.
UPDATE "User" u SET role = (CASE
    WHEN u."tenantRole" = 'SUPER_ADMIN' THEN 'SUPER_ADMIN'
    WHEN EXISTS (SELECT 1 FROM "Workspace" w WHERE w.id = u."workspaceId" AND w.type = 'MANAGER') THEN 'ADMIN'
    ELSE 'MEMBER' END)::"OrgRole"
  WHERE NOT u."isPlatform";

-- Each person keeps exactly the access their workspace had, now as their own access. Everything the workspace did not
-- have is written down as "none", so the new role defaults cannot quietly give anyone more than they had yesterday.
WITH keys AS (
  SELECT key FROM "Feature" UNION SELECT unnest(ARRAY['dashboard','rfqs','rfq_assignment','bids','approvals','clients','vendors','view_selling','view_costs','view_margins','team_performance','users','reports','rate_cards','procurement','mailer','templates','terms','pdf_documents','scheduling','follow_ups','appearance','languages','notifications','support_chat','workspace_chat','smtp','smtp_personal','email_analytics','sampforce','samptrek','sampconnect','client_onboarding','vendor_onboarding','onboarding_connections','industry_studio','catalog','feasibility','client_portal','change_orders','contracts','workflows','log_archive','storage','audit','rfq_override','bulk_operations','vendor_coordination','costing','submissions','follow_up_tasks','workload','client_history','vendor_rate_history','lost_analysis','branding'])
), ws AS (
  SELECT w.id, jsonb_object_agg(k.key, CASE
      WHEN COALESCE(w.grants->k.key->>'level', 'none') <> 'none'
        AND (f.key IS NULL OR (CASE w.type WHEN 'MANAGER' THEN 'manager' ELSE 'executive' END) = ANY (f.levels))
      THEN w.grants->k.key ELSE '{"level":"none","visibility":"hidden"}'::jsonb END) AS access
  FROM "Workspace" w CROSS JOIN keys k LEFT JOIN "Feature" f ON f.key = k.key GROUP BY w.id
)
UPDATE "User" u SET access = ws.access FROM ws WHERE ws.id = u."workspaceId" AND u.role IN ('ADMIN', 'MEMBER');
-- No workspace meant no access at all.
UPDATE "User" u SET access = (SELECT jsonb_object_agg(key, '{"level":"none","visibility":"hidden"}'::jsonb) FROM (SELECT key FROM "Feature" UNION SELECT unnest(ARRAY['dashboard','rfqs','rfq_assignment','bids','approvals','clients','vendors','view_selling','view_costs','view_margins','team_performance','users','reports','rate_cards','procurement','mailer','templates','terms','pdf_documents','scheduling','follow_ups','appearance','languages','notifications','support_chat','workspace_chat','smtp','smtp_personal','email_analytics','sampforce','samptrek','sampconnect','client_onboarding','vendor_onboarding','onboarding_connections','industry_studio','catalog','feasibility','client_portal','change_orders','contracts','workflows','log_archive','storage','audit','rfq_override','bulk_operations','vendor_coordination','costing','submissions','follow_up_tasks','workload','client_history','vendor_rate_history','lost_analysis','branding'])) k)
  WHERE u.role IN ('ADMIN', 'MEMBER') AND u."workspaceId" IS NULL;
UPDATE "User" SET "workspaceId" = NULL WHERE role = 'SUPER_ADMIN' AND "workspaceId" IS NOT NULL;

-- Numbers inside each organisation, oldest account first.
UPDATE "User" u SET "userNo" = n.no FROM (SELECT id, row_number() OVER (PARTITION BY "tenantId" ORDER BY "createdAt", id) AS no FROM "User" WHERE NOT "isPlatform") n WHERE n.id = u.id;
UPDATE "Tenant" t SET "userSeq" = COALESCE((SELECT max("userNo") FROM "User" u WHERE u."tenantId" = t.id), 0);

-- The first Super Admin of each organisation becomes its owner.
UPDATE "Tenant" t SET "primaryAdminId" = (SELECT u.id FROM "User" u WHERE u."tenantId" = t.id AND u.role = 'SUPER_ADMIN' ORDER BY (u.status = 'ACTIVE') DESC, u."createdAt", u.id LIMIT 1);

UPDATE "User" SET preferences = jsonb_set(preferences, '{dashboard}', (
    SELECT COALESCE(jsonb_object_agg(CASE key WHEN 'manager' THEN 'admin' WHEN 'executive' THEN 'member' ELSE key END, value), '{}'::jsonb) FROM jsonb_each(preferences->'dashboard')))
  WHERE jsonb_typeof(preferences->'dashboard') = 'object';

-- ---------------------------------------------------------------- 4. Old structure removed
DROP INDEX "Workspace_tenantId_type_idx";
ALTER TABLE "Workspace" DROP COLUMN "type", DROP COLUMN "grants";
DROP TYPE "WorkspaceType";
ALTER TABLE "User" DROP COLUMN "tenantRole";
DROP INDEX "User_tenantId_idx";
CREATE INDEX "Workspace_tenantId_idx" ON "Workspace"("tenantId");
CREATE INDEX "User_tenantId_status_idx" ON "User"("tenantId", "status");
CREATE INDEX "User_tenantId_role_idx" ON "User"("tenantId", "role");
CREATE UNIQUE INDEX "User_tenantId_userNo_key" ON "User"("tenantId", "userNo");
CREATE UNIQUE INDEX "Tenant_primaryAdminId_key" ON "Tenant"("primaryAdminId");

-- Capacity is one number: total active users.
UPDATE "Plan" SET limits = limits - 'managerWorkspaces' - 'executiveWorkspaces';
UPDATE "Tenant" SET "limitOverrides" = "limitOverrides" - 'managerWorkspaces' - 'executiveWorkspaces';

-- ---------------------------------------------------------------- 5. Settings that named the old levels
-- The Console no longer decides which role may get a capability; built-in features follow the application at start-up.
UPDATE "Feature" SET levels = CASE WHEN "isSystem" THEN array_replace(array_replace(levels, 'manager', 'admin'), 'executive', 'member') ELSE ARRAY['super', 'admin', 'member'] END;
UPDATE "Feature" f SET name = v.name, description = v.description FROM (VALUES
  ('rfq_assignment', 'RFQ Allocation', 'RFQ Allocation', 'Assign RFQs to Bid Executive workspaces and people.', 'Assign RFQs to people and teams.'),
  ('team_performance', 'Team Performance', 'Team Performance', 'Workload and performance of executives.', 'Workload and performance of people.'),
  ('support_chat', 'Help and Support', 'Help and Support', 'Support tickets and chat between the Super Workspace and the SampBidX Console.', 'Support tickets and chat between your organisation and the SampBidX Console.'),
  ('workspace_chat', 'Workspace Chat', 'Team Chat', 'Direct, group and bid conversations between Super, Manager and Executive workspaces.', 'Direct, group and bid conversations inside your organisation.'),
  ('smtp_personal', 'Personal SMTP Connections', 'Personal SMTP Connections', 'Lets the Super Workspace allow Bid Managers and Bid Executives to connect their own mail servers.', 'Lets Super Admins allow Admins and Members to connect their own mail servers.'),
  ('email_analytics', 'Email Analytics', 'Email Analytics', 'Delivery, failure, bounce and usage reports for every workspace, user and provider.', 'Delivery, failure, bounce and usage reports for every team, user and provider.'),
  ('workload', 'Workload Balancing', 'Workload Balancing', 'Load per executive and rule-based suggestions for who should take an RFQ.', 'Load per person and rule-based suggestions for who should take an RFQ.'),
  ('branding', 'Branding and Themes', 'Branding and Themes', 'Workspace logo, name, theme and colours.', 'Organisation logo, name, theme and colours.')
) AS v(key, old_name, name, old_description, description) WHERE f.key = v.key AND f.name = v.old_name AND f.description = v.old_description;
UPDATE "FeatureModule" SET name = 'Users and Teams' WHERE key = 'team' AND name = 'Team and Workspaces';

ALTER TABLE "EmailPolicy" RENAME COLUMN "managerMode" TO "adminMode";
ALTER TABLE "EmailPolicy" RENAME COLUMN "executiveMode" TO "memberMode";
ALTER TABLE "EmailPolicy" RENAME COLUMN "managerCanEdit" TO "adminCanEdit";
ALTER TABLE "EmailPolicy" RENAME COLUMN "managerCanDelete" TO "adminCanDelete";
ALTER TABLE "EmailPolicy" RENAME COLUMN "executiveCanEdit" TO "memberCanEdit";
ALTER TABLE "EmailPolicy" RENAME COLUMN "executiveCanDelete" TO "memberCanDelete";
UPDATE "EmailPolicy" SET features = (features - 'manager' - 'executive')
  || CASE WHEN features ? 'manager' THEN jsonb_build_object('admin', features->'manager') ELSE '{}'::jsonb END
  || CASE WHEN features ? 'executive' THEN jsonb_build_object('member', features->'executive') ELSE '{}'::jsonb END;
UPDATE "MailTemplate" SET "sharedWith" = array_replace(array_replace("sharedWith", 'manager', 'admin'), 'executive', 'member');
UPDATE "Invitation" SET level = CASE level WHEN 'manager' THEN 'admin' WHEN 'executive' THEN 'member' ELSE level END;
UPDATE "Registration" SET "requestedLevel" = CASE "requestedLevel" WHEN 'manager' THEN 'admin' WHEN 'executive' THEN 'member' ELSE "requestedLevel" END;
ALTER TABLE "Approval" ALTER COLUMN "level" SET DEFAULT 'ADMIN';
ALTER TABLE "ReviewRequest" ALTER COLUMN "level" SET DEFAULT 'ADMIN';
UPDATE "Approval" SET level = 'ADMIN' WHERE level = 'MANAGER';
UPDATE "ReviewRequest" SET level = 'ADMIN' WHERE level = 'MANAGER';

UPDATE "Tenant" SET settings = jsonb_set(settings, '{bidOps,approval}', (settings#>'{bidOps,approval}') - 'managerLimit' || jsonb_build_object('adminLimit', settings#>'{bidOps,approval,managerLimit}'))
  WHERE settings#>'{bidOps,approval}' ? 'managerLimit';
UPDATE "Tenant" SET settings = jsonb_set(settings, '{chatPolicy}', jsonb_strip_nulls(jsonb_build_object(
    'memberCanMessageSuper', settings#>'{chatPolicy,execCanMessageSuper}', 'memberCanCreateGroups', settings#>'{chatPolicy,execCanCreateGroups}',
    'adminCanCreateGroups', settings#>'{chatPolicy,managerCanCreateGroups}', 'crossTeamMembers', settings#>'{chatPolicy,crossDeskExecutives}')))
  WHERE jsonb_typeof(settings->'chatPolicy') = 'object';

-- Welcome messages: the old built-in texts give way to the new ones, texts someone wrote are kept.
UPDATE "SystemState" SET settings = jsonb_set(settings, '{greeting,messages}', (
    SELECT COALESCE(jsonb_object_agg(CASE key WHEN 'manager' THEN 'admin' WHEN 'executive' THEN 'member' ELSE key END, value), '{}'::jsonb)
    FROM jsonb_each(settings#>'{greeting,messages}')
    WHERE value #>> '{}' NOT IN ('Welcome back to your Super Workspace. Your bidding operations and workspace management are ready.',
      'Welcome back to your Bid Manager Workspace. Your team activities and bidding operations are ready.',
      'Welcome back to your Bid Executive Workspace. Let''s make today productive!')))
  WHERE jsonb_typeof(settings#>'{greeting,messages}') = 'object';

-- ---------------------------------------------------------------- 6. Rules the database itself keeps
ALTER TABLE "User" ADD CONSTRAINT "User_role_matches_account" CHECK (("isPlatform" AND role IS NULL) OR (NOT "isPlatform" AND role IS NOT NULL));
ALTER TABLE "User" ADD CONSTRAINT "User_manageScope_known" CHECK ("manageScope" IN ('TEAMS', 'ORG'));
-- Management rights belong to Admins only.
ALTER TABLE "User" ADD CONSTRAINT "User_admin_rights_only_for_admins" CHECK (role = 'ADMIN' OR ("manageScope" = 'TEAMS' AND NOT "mayManageAdmins" AND NOT "mayManageSuperAdmins"));

-- Every organisation account gets the next number of its organisation.
CREATE FUNCTION user_number() RETURNS trigger AS $$
BEGIN
  IF NEW."tenantId" IS NOT NULL AND NEW."userNo" IS NULL THEN
    UPDATE "Tenant" SET "userSeq" = "userSeq" + 1 WHERE id = NEW."tenantId" RETURNING "userSeq" INTO NEW."userNo";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER user_number_on_insert BEFORE INSERT ON "User" FOR EACH ROW EXECUTE FUNCTION user_number();

-- A person never moves to another organisation, and is only placed in a team of their own organisation.
CREATE FUNCTION user_stays_in_organisation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."tenantId" IS DISTINCT FROM NEW."tenantId" THEN
    RAISE EXCEPTION 'A user cannot move to another organisation';
  END IF;
  IF NEW."workspaceId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Workspace" w WHERE w.id = NEW."workspaceId" AND w."tenantId" = NEW."tenantId") THEN
    RAISE EXCEPTION 'The team belongs to another organisation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER user_organisation_check BEFORE INSERT OR UPDATE OF "tenantId", "workspaceId" ON "User" FOR EACH ROW EXECUTE FUNCTION user_stays_in_organisation();

-- The owner of an organisation cannot be demoted, deactivated or removed. Ownership has to be transferred first.
CREATE FUNCTION primary_admin_protected() RETURNS trigger AS $$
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
CREATE TRIGGER primary_admin_guard BEFORE UPDATE OF role, status OR DELETE ON "User" FOR EACH ROW EXECUTE FUNCTION primary_admin_protected();

CREATE FUNCTION primary_admin_valid() RETURNS trigger AS $$
BEGIN
  IF NEW."primaryAdminId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id = NEW."primaryAdminId" AND u."tenantId" = NEW.id AND u.role = 'SUPER_ADMIN' AND u.status = 'ACTIVE') THEN
    RAISE EXCEPTION 'The primary Super Admin must be an active Super Admin of this organisation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER primary_admin_check BEFORE INSERT OR UPDATE OF "primaryAdminId" ON "Tenant" FOR EACH ROW EXECUTE FUNCTION primary_admin_valid();

-- History stays append-only. The one exception is the confirmed permanent deletion of an archived organisation,
-- which sets this flag inside its own transaction.
CREATE OR REPLACE FUNCTION bid_history_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('sbx.purge', true) = 'confirmed' THEN RETURN OLD; END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION archive_deletion_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('sbx.purge', true) = 'confirmed' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'ArchiveDeletion is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND (current_setting('sbx.archive', true) = 'verified' OR current_setting('sbx.purge', true) = 'confirmed') THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AuditLog is append-only';
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------- 7. On record
INSERT INTO "AuditLog" ("tenantId", action, "entityType", "entityId", details)
  SELECT t.id, 'organisation.roles_migrated', 'tenant', t.id, jsonb_build_object(
    'superAdmins', (SELECT count(*) FROM "User" u WHERE u."tenantId" = t.id AND u.role = 'SUPER_ADMIN'),
    'admins', (SELECT count(*) FROM "User" u WHERE u."tenantId" = t.id AND u.role = 'ADMIN'),
    'members', (SELECT count(*) FROM "User" u WHERE u."tenantId" = t.id AND u.role = 'MEMBER'))
  FROM "Tenant" t;
