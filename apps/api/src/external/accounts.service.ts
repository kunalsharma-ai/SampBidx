import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { randomInt } from "crypto";
import type { ExternalUser, ExternalWorkspace, Prisma } from "@prisma/client";
import { cleanModules, cleanPermissions, EXT_FEATURE, EXT_MODULES, EXT_PERMISSIONS, EXT_PRESETS, EXT_USERNAME, extPreset, extState, passwordProblems, slugPart, type ExtSide } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { mayDo, type AuthUser } from "../common/context";
import { nextRef } from "../common/counters";
import { newToken, temporaryPassword } from "../common/crypto";
import { PrismaService } from "../common/prisma.service";
import { hashPassword } from "../common/users";
import { parse, z } from "../common/zod";
import { CompaniesService } from "../directory/companies.service";
import { LogosService } from "../logos/logos.service";
import { ExternalAuth } from "./auth.service";
import { extActor, workspaceUrl, type ExtUser } from "./context";

const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const day = z.coerce.date().nullish().transform((v) => v ?? null);
export const PERSON = z.object({
  name: z.string().trim().min(2, "Enter the name").max(120), email: z.string().trim().toLowerCase().email("Enter a valid e-mail"), jobTitle: text(120), phone: text(40),
  username: z.string().trim().toLowerCase().regex(EXT_USERNAME, "Use 3 to 40 small letters, numbers, dots, dashes or underscores"),
  preset: z.enum(EXT_PRESETS.map((p) => p.key) as [string, ...string[]]).default("VIEWER"), permissions: z.array(z.string().max(40)).max(30).optional(),
});
const WORKSPACE = z.object({
  name: z.string().trim().min(2, "Give the workspace a name").max(120), contactName: text(120), contactEmail: z.string().trim().toLowerCase().email("Enter a valid e-mail").nullish().or(z.literal("").transform(() => null)), contactPhone: text(40),
  managerId: z.string().uuid().nullish(), startsAt: day, expiresAt: day, modules: z.array(z.string().max(40)).max(20), needsApproval: z.boolean().default(true), maxUsers: z.number().int().min(1).max(200).default(10), mfa: z.enum(["OFF", "OPTIONAL", "REQUIRED"]).default("OPTIONAL"),
});
const COMPANY = z.object({ name: z.string().trim().min(2, "Enter the company name").max(200), country: z.string().trim().length(2).toUpperCase().nullish().or(z.literal("").transform(() => null)), city: text(200), address: text(1000), industry: text(200), specializations: z.array(z.string().trim().min(1).max(120)).max(30).default([]) });
const CREATE = WORKSPACE.extend({
  companyId: z.string().uuid().nullish(), company: COMPANY.nullish(), confirmDuplicate: z.boolean().default(false), suspended: z.boolean().default(false),
  person: PERSON.partial({ name: true, email: true }).extend({ password: z.string().max(256).optional(), generate: z.boolean().default(false) }), invite: z.boolean().default(false),
});
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const random = (n: number) => Array.from({ length: n }, () => LETTERS[randomInt(LETTERS.length)]).join("");
const taken = (e: unknown, m: string) => ((e as { code?: string })?.code === "P2002" ? new ConflictException({ message: m, fields: [{ path: "username", message: m }] }) : (e as Error));

/** Who does something with an account: somebody of the organisation, or a person of the workspace who looks after colleagues. */
export type By = { us: AuthUser } | { ext: ExtUser };

/** External workspaces and the accounts in them. The same rules hold for the administration and for the own team page of a client or vendor. */
@Injectable()
export class ExternalAccounts {
  constructor(private prisma: PrismaService, private audit: AuditService, private auth: ExternalAuth, private companies: CompaniesService, private logos: LogosService) {}

  log(by: By, w: { id: string; code: string }, action: string, details: Record<string, unknown> = {}, more: { before?: unknown; after?: unknown } = {}) {
    return this.audit.log("us" in by ? by.us : extActor(by.ext), action, { entityType: "external_workspace", entityId: w.id, ...("ext" in by ? { ip: by.ext.ip } : {}), details: { workspace: w.code, ...details }, ...more });
  }

  /** A workspace of the organisation and side, whatever id was sent. */
  async load(u: AuthUser, side: ExtSide, id: string) {
    const w = await this.prisma.externalWorkspace.findFirst({ where: { id, side, tenantId: u.tenantId as string }, include: { company: { select: { id: true, name: true, code: true, logoUrl: true, country: true, city: true, registeredAddress: true, industry: true, specializations: true } } } });
    if (!w) throw new NotFoundException("Workspace not found"); return w;
  }
  async personOf(u: AuthUser, side: ExtSide, id: string) {
    const p = await this.prisma.externalUser.findFirst({ where: { id, tenantId: u.tenantId as string, status: { not: "REMOVED" }, workspace: { side } }, include: { workspace: true } });
    if (!p) throw new NotFoundException("Account not found"); return p;
  }
  private async checkManager(tenantId: string, id: string | null | undefined) {
    if (id && !(await this.prisma.user.count({ where: { id, tenantId, status: "ACTIVE" } }))) throw new BadRequestException({ message: "Choose an active colleague", fields: [{ path: "managerId", message: "Not found" }] });
  }
  private dates(b: { startsAt: Date | null; expiresAt: Date | null }) { if (b.startsAt && b.expiresAt && b.expiresAt <= b.startsAt) throw new BadRequestException({ message: "The expiry date must be after the activation date", fields: [{ path: "expiresAt", message: "Before the activation" }] }); }

  async create(u: AuthUser, side: ExtSide, body: unknown) {
    const b = parse(CREATE, body), tenantId = u.tenantId as string, type = side === "CLIENT" ? "CLIENT" : "VENDOR";
    this.dates(b); await this.checkManager(tenantId, b.managerId);
    if (!b.companyId && !b.company) throw new BadRequestException({ message: "Choose or enter the company", fields: [{ path: "company", message: "Required" }] });
    const name = b.person.name || b.contactName, email = b.person.email || b.contactEmail;
    if (!name) throw new BadRequestException({ message: "Enter the contact person", fields: [{ path: "contactName", message: "Required" }] });
    if (!email) throw new BadRequestException({ message: "Enter the e-mail address", fields: [{ path: "contactEmail", message: "Required" }] });
    const password = b.person.generate ? temporaryPassword() : b.person.password;
    if (!password) throw new BadRequestException({ message: "Enter or generate a password", fields: [{ path: "password", message: "Required" }] });
    // Checked before anything is written, so a weak password neither leaves a company behind nor uses up a number.
    const weak = passwordProblems(password, undefined, [b.person.username, email.split("@")[0], ...name.split(/\s+/)]); if (weak.length) throw new BadRequestException({ message: weak[0], fields: weak.map((m) => ({ path: "password", message: m })) });
    const w = await this.prisma.$transaction(async (tx) => {
      let companyId = b.companyId as string;
      if (b.companyId) {
        const c = await tx.company.findFirst({ where: { id: b.companyId, tenantId, archivedAt: null } });
        if (!c || !(c.type === "BOTH" || (side === "VENDOR" ? c.type === "VENDOR" : c.type !== "VENDOR"))) throw new BadRequestException({ message: `Choose a ${side === "CLIENT" ? "client" : "vendor"} from the list`, fields: [{ path: "companyId", message: "Not found" }] });
        const had = await tx.externalWorkspace.findUnique({ where: { tenantId_companyId_side: { tenantId, companyId: c.id, side } }, select: { code: true } });
        if (had) throw new ConflictException({ message: `${c.name} already has the workspace ${had.code}. Add people there instead.`, fields: [{ path: "companyId", message: "Has a workspace" }] });
      } else {
        const c = b.company!;
        companyId = (await this.companies.create(u, { type, name: c.name, country: c.country, city: c.city, registeredAddress: c.address, industry: c.industry, specializations: c.specializations, confirmDuplicate: b.confirmDuplicate, contacts: [{ name, email, phone: b.contactPhone, isPrimary: true }] }, tx)).id;
      }
      const code = await nextRef(tx, tenantId, side === "CLIENT" ? "client_workspace" : "vendor_workspace", side === "CLIENT" ? "CW" : "VW");
      const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { name: true } });
      const made = await tx.externalWorkspace.create({ data: { tenantId, side, companyId, code, slug: `${slugPart(company.name)}-${random(10)}`, name: b.name, contactName: b.contactName ?? name, contactEmail: b.contactEmail ?? email, contactPhone: b.contactPhone, managerId: b.managerId ?? null, startsAt: b.startsAt, expiresAt: b.expiresAt, modules: cleanModules(side, b.modules), needsApproval: b.needsApproval, maxUsers: b.maxUsers, mfa: b.mfa, status: b.suspended ? "SUSPENDED" : "ACTIVE", createdById: u.id } });
      const person = await this.write(tx, made, { ...b.person, name, email, permissions: b.person.permissions ?? extPreset(b.person.preset)!.permissions[side] }, { createdById: u.id });
      return { ...made, person };
    }, { timeout: 20_000 });
    if (!b.companyId) await this.logos.ask(w.companyId).catch(() => undefined);
    // The rules for passwords know the name and address of the person, so they are checked on the finished account.
    try { await this.auth.setTemporary(w.person.id, password); } catch (e) { await this.prisma.externalWorkspace.delete({ where: { id: w.id } }); if (!b.companyId) await this.prisma.company.delete({ where: { id: w.companyId } }).catch(() => undefined); throw asPassword(e); }
    await this.log({ us: u }, w, "external.workspace_created", { side, name: w.name, username: w.person.username, modules: w.modules });
    const invitation = b.invite ? await this.invite({ us: u }, w.person.id) : null;
    return { id: w.id, code: w.code, url: workspaceUrl(w), username: w.person.username, personId: w.person.id, password: b.person.generate ? password : null, invitation };
  }

  /** What an existing workspace is changed to. People keep their permissions; a module that is closed cuts them on the next request. */
  async update(u: AuthUser, side: ExtSide, id: string, body: unknown) {
    const w = await this.load(u, side, id), b = parse(WORKSPACE.extend({ company: COMPANY.partial().nullish() }), body);
    this.dates(b); await this.checkManager(u.tenantId as string, b.managerId);
    const people = await this.prisma.externalUser.count({ where: { workspaceId: id, status: { not: "REMOVED" } } });
    if (b.maxUsers < people) throw new BadRequestException({ message: `${people} people have an account. Remove some before you lower the limit.`, fields: [{ path: "maxUsers", message: "Too low" }] });
    const { company, ...data } = b, next = { ...data, managerId: b.managerId ?? null, contactEmail: b.contactEmail ?? null, modules: cleanModules(side, b.modules) };
    const before = Object.fromEntries(Object.keys(next).filter((k) => JSON.stringify(w[k as keyof typeof w]) !== JSON.stringify(next[k as keyof typeof next])).map((k) => [k, w[k as keyof typeof w]]));
    await this.prisma.externalWorkspace.update({ where: { id }, data: next });
    // Master data of the company belongs to its own rights.
    const own = side === "CLIENT" ? "clients" : "vendors";
    if (company && mayDo(u, own, "edit")) await this.prisma.company.update({ where: { id: w.companyId }, data: { country: company.country, city: company.city, registeredAddress: company.address, industry: company.industry, ...(company.specializations ? { specializations: company.specializations } : {}) } });
    if (Object.keys(before).length) await this.log({ us: u }, w, "external.workspace_changed", { fields: Object.keys(before) }, { before, after: Object.fromEntries(Object.keys(before).map((k) => [k, next[k as keyof typeof next]])) });
    return { ok: true };
  }

  /** Suspend, reopen or end. Whoever is signed in is out with the next request; nothing is deleted. */
  async status(u: AuthUser, side: ExtSide, id: string, to: "ACTIVE" | "SUSPENDED" | "REVOKED", reason?: string | null) {
    const w = await this.load(u, side, id); if (w.status === to) return { ok: true };
    if (w.status === "REVOKED" && !mayDo(u, EXT_FEATURE[side], "delete")) throw new ForbiddenException("Access was ended for good. Only somebody who may revoke access can open it again.");
    await this.prisma.externalWorkspace.update({ where: { id }, data: { status: to, statusReason: to === "ACTIVE" ? null : reason ?? null } });
    if (to !== "ACTIVE") { const of = { user: { workspaceId: id } }, now = new Date(); await this.prisma.externalSession.updateMany({ where: { ...of, revokedAt: null }, data: { revokedAt: now } }); await this.prisma.externalToken.updateMany({ where: { ...of, usedAt: null }, data: { usedAt: now } }); }
    await this.log({ us: u }, w, `external.workspace_${to === "ACTIVE" ? "reactivated" : to === "SUSPENDED" ? "suspended" : "revoked"}`, { reason: reason ?? undefined }, { before: { status: w.status }, after: { status: to } });
    return { ok: true };
  }

  // ------------------------------------------------------------------ people
  private async write(tx: Prisma.TransactionClient, w: ExternalWorkspace, b: { name: string; email: string; username: string; preset: string; permissions: string[]; jobTitle?: string | null; phone?: string | null }, by: { createdById?: string; createdByExtId?: string }) {
    try { return await tx.externalUser.create({ data: { tenantId: w.tenantId, workspaceId: w.id, name: b.name, email: b.email, username: b.username, preset: b.preset, permissions: cleanPermissions(w.side as ExtSide, b.permissions), jobTitle: b.jobTitle, phone: b.phone, passwordHash: await hashPassword(newToken()), ...by } }); }
    catch (e) { throw taken(e, "This username or e-mail is already used in this workspace"); }
  }
  /** Nobody in a workspace can give a colleague more than they can do themselves. */
  private limit(by: By, side: ExtSide, permissions: string[], had: readonly string[] = []) {
    const clean = cleanPermissions(side, permissions);
    if ("ext" in by) { const over = clean.filter((p) => !by.ext.permissions.includes(p) && !had.includes(p)); if (over.length) throw new ForbiddenException("You can only give permissions that you have yourself"); }
    return clean;
  }
  private who(by: By) { return "us" in by ? { createdById: by.us.id } : { createdByExtId: by.ext.id }; }

  async addPerson(by: By, w: ExternalWorkspace, body: unknown) {
    const b = parse(PERSON.extend({ password: z.string().max(256).optional(), generate: z.boolean().default(false), invite: z.boolean().default(false) }), body), side = w.side as ExtSide;
    if (!b.invite && !b.password && !b.generate) throw new BadRequestException({ message: "Send an invitation, or enter or generate a password", fields: [{ path: "password", message: "Required" }] });
    const permissions = this.limit(by, side, b.permissions ?? extPreset(b.preset)!.permissions[side]);
    const p = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ExternalWorkspace" WHERE id = ${w.id} FOR UPDATE`;
      if ((await tx.externalUser.count({ where: { workspaceId: w.id, status: { not: "REMOVED" } } })) >= w.maxUsers) throw new ForbiddenException(`This workspace is limited to ${w.maxUsers} people`);
      return this.write(tx, w, { ...b, permissions }, this.who(by));
    });
    const password = b.generate ? temporaryPassword() : b.password;
    if (password) try { await this.auth.setTemporary(p.id, password); } catch (e) { await this.prisma.externalUser.delete({ where: { id: p.id } }); throw asPassword(e); }
    await this.log(by, w, "external.person_added", { person: p.id, username: p.username, name: p.name, permissions });
    return { id: p.id, username: p.username, url: workspaceUrl(w), password: b.generate ? password : null, invitation: b.invite ? await this.invite(by, p.id) : null };
  }

  /** Somebody who looks after colleagues cannot touch an account that can do more: a new address or password would hand it over. */
  private within(by: By, p: { permissions: string[] }) { if ("ext" in by && p.permissions.some((k) => !by.ext.permissions.includes(k) && by.ext.ws.modules.includes(EXT_PERMISSIONS[by.ext.side].find((x) => x.key === k)?.module ?? ""))) throw new ForbiddenException("This person can do more than you. Ask your account manager to change this account."); }
  private self(by: By, id: string) { if ("ext" in by && by.ext.id === id) throw new ForbiddenException("You cannot change your own access"); }
  /** At least one person keeps the right to look after the others, when there was one. */
  private async lastKeeper(w: ExternalWorkspace, id: string) {
    const p = await this.prisma.externalUser.findUniqueOrThrow({ where: { id }, select: { permissions: true, status: true } }); if (!p.permissions.includes("team.manage")) return;
    if (!(await this.prisma.externalUser.count({ where: { workspaceId: w.id, id: { not: id }, status: "ACTIVE", permissions: { has: "team.manage" } } }))) throw new ConflictException("This is the only person who manages the workspace. Give this permission to somebody else first.");
  }

  async changePerson(by: By, p: ExternalUser & { workspace: ExternalWorkspace }, body: unknown) {
    this.within(by, p); const b = parse(PERSON, body), w = p.workspace, side = w.side as ExtSide, permissions = this.limit(by, side, b.permissions ?? extPreset(b.preset)!.permissions[side], p.permissions);
    if ("ext" in by && JSON.stringify(permissions) !== JSON.stringify(cleanPermissions(side, p.permissions))) this.self(by, p.id);
    if ("ext" in by && !permissions.includes("team.manage") && p.permissions.includes("team.manage")) await this.lastKeeper(w, p.id);
    const next = { name: b.name, email: b.email, username: b.username, jobTitle: b.jobTitle, phone: b.phone, preset: b.preset, permissions };
    const before = Object.fromEntries(Object.keys(next).filter((k) => JSON.stringify(p[k as keyof typeof p] ?? null) !== JSON.stringify(next[k as keyof typeof next] ?? null)).map((k) => [k, p[k as keyof typeof p]]));
    if (!Object.keys(before).length) return { ok: true };
    // Another address could belong to another person: links that were sent to the old one stop working.
    try { await this.prisma.externalUser.update({ where: { id: p.id }, data: next }); } catch (e) { throw taken(e, "This username or e-mail is already used in this workspace"); }
    if ("email" in before) await this.prisma.externalToken.updateMany({ where: { userId: p.id, usedAt: null }, data: { usedAt: new Date() } });
    await this.log(by, w, "external.person_changed", { person: p.id, username: b.username, fields: Object.keys(before) }, { before, after: Object.fromEntries(Object.keys(before).map((k) => [k, next[k as keyof typeof next]])) });
    return { ok: true };
  }

  /** A new password for somebody. It is in the answer once and nowhere else. */
  async password(by: By, p: ExternalUser & { workspace: ExternalWorkspace }, body: unknown) {
    this.self(by, p.id); this.within(by, p); const b = parse(z.object({ generate: z.boolean().default(false), password: z.string().max(256).optional(), mustChange: z.boolean().default(true) }), body ?? {});
    const password = b.generate ? temporaryPassword() : b.password; if (!password) throw new BadRequestException({ message: "Enter or generate a password", fields: [{ path: "password", message: "Required" }] });
    try { await this.auth.setTemporary(p.id, password, b.mustChange); } catch (e) { throw asPassword(e); }
    await this.log(by, p.workspace, "external.password_set", { person: p.id, username: p.username, generated: b.generate, mustChange: b.mustChange });
    return { url: workspaceUrl(p.workspace), username: p.username, password: b.generate ? password : null };
  }

  async invite(by: By, id: string) {
    const p = await this.prisma.externalUser.findUniqueOrThrow({ where: { id }, include: { workspace: true } });
    this.within(by, p); if (p.status !== "ACTIVE") throw new ConflictException("Unlock the account first"); if (["SUSPENDED", "REVOKED", "EXPIRED"].includes(extState(p.workspace))) throw new ConflictException("The workspace is closed. Open it before you invite people.");
    if (p.invitedAt && +p.invitedAt > Date.now() - 30_000) throw new ConflictException("An invitation was sent a moment ago. Please wait half a minute.");
    const r = await this.auth.mail(id, p.activatedAt ? "RESET" : "INVITE");
    if (r.ok) await this.prisma.externalUser.update({ where: { id }, data: { invitedAt: new Date() } });
    await this.log(by, p.workspace, "external.invitation_sent", { person: id, username: p.username, ok: r.ok });
    return { sent: r.ok, to: p.email, expiresAt: r.expiresAt, error: r.ok ? null : r.error ?? "The e-mail could not be sent. Check the mail server settings." };
  }

  async act(by: By, p: ExternalUser & { workspace: ExternalWorkspace }, action: "lock" | "unlock" | "remove" | "signout" | "mfa-reset") {
    this.within(by, p); if (action !== "signout") this.self(by, p.id); if ("ext" in by && (action === "lock" || action === "remove")) await this.lastKeeper(p.workspace, p.id);
    const now = new Date(), end = () => this.prisma.externalSession.updateMany({ where: { userId: p.id, revokedAt: null }, data: { revokedAt: now } });
    if (action === "lock") { await this.prisma.externalUser.update({ where: { id: p.id }, data: { status: "LOCKED" } }); await end(); }
    if (action === "unlock") await this.prisma.externalUser.update({ where: { id: p.id }, data: { status: "ACTIVE", lockedUntil: null, failedLogins: 0 } });
    // The account stays for the history; the username and address are free again.
    if (action === "remove") { await this.prisma.externalUser.update({ where: { id: p.id }, data: { status: "REMOVED", username: `${p.username}~${p.id.slice(0, 8)}`, email: `${p.email}~${p.id.slice(0, 8)}`, passwordHash: await hashPassword(newToken()), mfaSecretEnc: null, mfaPendingEnc: null, mfaEnabled: false } }); await this.prisma.externalToken.updateMany({ where: { userId: p.id, usedAt: null }, data: { usedAt: now } }); await end(); }
    if (action === "signout") await end();
    if (action === "mfa-reset") { await this.prisma.externalUser.update({ where: { id: p.id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaPendingEnc: null } }); await end(); }
    await this.log(by, p.workspace, { lock: "external.person_locked", unlock: "external.person_unlocked", remove: "external.person_removed", signout: "external.sessions_ended", "mfa-reset": "external.mfa_reset" }[action], { person: p.id, username: p.username });
    return { ok: true };
  }

  /** People as others may see them: no hash, no secret. */
  async people(workspaceId: string) {
    const rows = await this.prisma.externalUser.findMany({ where: { workspaceId, status: { not: "REMOVED" } }, include: { sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } } }, orderBy: { createdAt: "asc" } });
    return rows.map((p) => ({ id: p.id, name: p.name, email: p.email, username: p.username, jobTitle: p.jobTitle, phone: p.phone, preset: p.preset, permissions: p.permissions, status: p.status, paused: !!p.lockedUntil && p.lockedUntil > new Date(), mustChangePassword: p.mustChangePassword, tempPasswordExpiresAt: p.mustChangePassword ? p.tempPasswordExpiresAt : null, mfaEnabled: p.mfaEnabled, invitedAt: p.invitedAt, inviteOpenedAt: p.inviteOpenedAt, activatedAt: p.activatedAt, lastLoginAt: p.lastLoginAt, sessions: p.sessions.length, createdAt: p.createdAt }));
  }
  modulesOf(side: ExtSide) { return EXT_MODULES[side]; }
}
/** The same message, at the field of the administration's form. */
function asPassword(e: unknown) {
  const r = (e as { getResponse?: () => { message?: string; fields?: { message: string }[] } })?.getResponse?.();
  return r?.fields ? new BadRequestException({ message: r.message, fields: r.fields.map((f) => ({ path: "password", message: f.message })) }) : (e as Error);
}
