import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import * as argon2 from "argon2";
import { authenticator } from "otplib";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { ActivationService } from "../auth/activation.service";
import { isClosed } from "../common/organisation";
import { decryptSecret } from "../common/crypto";
import type { AuthUser } from "../common/context";

/** Archive, restore and permanent deletion of client organisations. */
@Injectable()
export class OrganisationLifecycle {
  constructor(private prisma: PrismaService, private audit: AuditService, private activation: ActivationService) {}

  private async find(id: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id } });
    if (!t) throw new NotFoundException("Client not found");
    return t;
  }

  /** "Delete" for a client: nobody can sign in any more, everything is kept, and it can be restored. */
  async archive(u: AuthUser, id: string, reason: string) {
    const t = await this.find(id);
    if (t.status === "ARCHIVED") throw new BadRequestException("This client is already archived");
    await this.prisma.$transaction([
      this.prisma.tenant.update({ where: { id }, data: { status: "ARCHIVED", statusBeforeArchive: t.status, archivedAt: new Date(), archivedById: u.id, archiveReason: reason } }),
      this.prisma.session.updateMany({ where: { user: { tenantId: id }, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log(u, "platform.client_archived", { tenantId: id, entityType: "tenant", entityId: id, before: { status: t.status }, after: { status: "ARCHIVED" }, details: { name: t.name, reason } });
    if (t.primaryAdminId && !isClosed(t.status)) await this.activation.tellStatus(t.primaryAdminId, false, "organisation");
  }

  /** Brings a client back in the state it was in: same people, subscription and data. */
  async restore(u: AuthUser, id: string) {
    const t = await this.find(id);
    if (t.status !== "ARCHIVED") throw new BadRequestException("This client is not archived");
    const status = t.statusBeforeArchive ?? "ACTIVE";
    await this.prisma.tenant.update({ where: { id }, data: { status, statusBeforeArchive: null, archivedAt: null, archivedById: null, archiveReason: null, restoredAt: new Date(), restoredById: u.id } });
    await this.audit.log(u, "platform.client_restored", { tenantId: id, entityType: "tenant", entityId: id, before: { status: "ARCHIVED", archivedAt: t.archivedAt, reason: t.archiveReason }, after: { status }, details: { name: t.name } });
    if (t.primaryAdminId && !isClosed(status)) await this.activation.tellStatus(t.primaryAdminId, true, "organisation");
    return { status };
  }

  /**
   * Permanent deletion. Only for an archived client, and only after the Console Admin proves who they are again,
   * types the client's address and gives a reason. Everything goes in one transaction or nothing does.
   */
  async purge(u: AuthUser, id: string, b: { slug: string; password: string; code?: string; reason: string }) {
    const t = await this.find(id);
    if (t.status !== "ARCHIVED") throw new ConflictException("Archive this client first. Only an archived client can be deleted permanently.");
    if (b.slug !== t.slug) throw new BadRequestException({ message: `Type ${t.slug} to confirm`, fields: [{ path: "slug", message: "Does not match" }] });
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    const denied = async (path: string, message: string) => {
      await this.audit.log(u, "platform.client_delete_refused", { tenantId: id, entityType: "tenant", entityId: id, details: { why: path } });
      return new UnauthorizedException({ message, fields: [{ path, message }] });
    };
    if (!(await argon2.verify(me.passwordHash, b.password))) throw await denied("password", "Your password is not correct");
    if (me.mfaEnabled && me.mfaSecretEnc && !authenticator.check((b.code ?? "").replace(/\s/g, ""), decryptSecret(me.mfaSecretEnc))) throw await denied("code", "Enter the current code from your authenticator app");

    const counts = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('sbx.purge', 'confirmed', true)`;
      return deleteOrganisation(tx, id);
    }, { timeout: 300_000, maxWait: 20_000 });
    await this.audit.log(u, "platform.client_deleted_permanently", { tenantId: id, entityType: "tenant", entityId: id, details: { name: t.name, slug: t.slug, reason: b.reason, archivedAt: t.archivedAt, records: counts } });
    return { deleted: counts };
  }
}

const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

/**
 * Deletes every row of one organisation. The tables and their order come from the database itself, so a table added
 * later is included without anyone having to remember this list.
 */
async function deleteOrganisation(tx: Prisma.TransactionClient, tenantId: string): Promise<Record<string, number>> {
  const tables = (await tx.$queryRaw<{ t: string }[]>`SELECT table_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'tenantId'`).map((x) => x.t).filter((x) => !["User", "AuditLog", "Plan", "ControlChange"].includes(x));
  const links = await tx.$queryRaw<{ child: string; parent: string; col: string; ref: string; rule: string }[]>`
    SELECT c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent, a.attname AS col, r.attname AS ref, c.confdeltype::text AS rule
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] JOIN pg_attribute r ON r.attrelid = c.confrelid AND r.attnum = c.confkey[1]
    WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`;
  const bare = (s: string) => s.replace(/"/g, "");
  const fks = links.map((l) => ({ ...l, child: bare(l.child), parent: bare(l.parent) }));
  const done: Record<string, number> = {};
  const run = async (table: string, where: string) => { const n = await tx.$executeRawUnsafe(`DELETE FROM ${quote(table)} WHERE ${where}`, tenantId); if (n) done[table] = (done[table] ?? 0) + n; };

  // Rows without an organisation of their own hang on a parent row: remove them through it, deepest first.
  const owned = new Set([...tables, "User"]);
  const orphans = new Map<string, string>();
  const reach = (table: string, seen: string[]): string | null => {
    const fk = fks.find((f) => f.child === table && f.parent !== table && !seen.includes(f.parent) && (owned.has(f.parent) || reach(f.parent, [...seen, table])));
    if (!fk) return null;
    return `${quote(fk.col)} IN (SELECT ${quote(fk.ref)} FROM ${quote(fk.parent)} WHERE ${owned.has(fk.parent) ? `"tenantId" = $1` : reach(fk.parent, [...seen, table])})`;
  };
  for (const child of new Set(fks.map((f) => f.child))) if (!owned.has(child) && child !== "Tenant") { const w = reach(child, []); if (w) orphans.set(child, w); }
  const all = [...orphans.keys(), ...tables];

  // Sign-in records point at people without a foreign key.
  for (const t of ["AuthCode", "LoginEvent"]) await run(t, `"userId" IN (SELECT id FROM "User" WHERE "tenantId" = $1) OR lower(email) IN (SELECT lower(email) FROM "User" WHERE "tenantId" = $1)`);

  // Children before parents.
  const left = new Set(all);
  while (left.size) {
    const free = [...left].filter((t) => !fks.some((f) => f.parent === t && f.child !== t && left.has(f.child)));
    if (!free.length) throw new Error(`Tables refer to each other in a circle: ${[...left].join(", ")}`);
    for (const t of free) { await run(t, orphans.get(t) ?? `"tenantId" = $1`); left.delete(t); }
  }
  // The organisation's own history goes with it. What the Console did, this deletion included, stays on record.
  await run("CatalogueEntry", `"ownerTenantId" = $1`);
  await run("AuditLog", `"tenantId" = $1 AND action NOT LIKE 'platform.%'`);
  await tx.$executeRaw`UPDATE "Tenant" SET "primaryAdminId" = NULL WHERE id = ${tenantId}`;
  await run("User", `"tenantId" = $1`);
  await run("Tenant", `id = $1`);
  await run("Plan", `"forTenantId" = $1 AND NOT EXISTS (SELECT 1 FROM "Tenant" t WHERE t."planId" = "Plan".id)`);
  return done;
}
