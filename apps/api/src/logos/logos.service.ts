import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma, type Company, type CompanyLogo } from "@prisma/client";
import { companyNameKey, isFreeMailDomain, logoSite, type LogoState } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds } from "../common/organisation";
import { findLogo, suggestSite, webGet, type Found, type Get } from "./find";

const HOUR = 3600_000, DAY = 24 * HOUR;
/** Pauses after a website did not answer; then it is left alone until somebody asks. */
const AGAIN = [HOUR, DAY, 7 * DAY];
const AT_ONCE = 4, BATCH = 40, MAX_ASKED = 12;
export const logoPath = (attachmentId: string) => `/api/public/assets/${attachmentId}`;
/** The logo on show was read from the website, not added by a person. */
export const isAutomatic = (logoUrl: string | null, l?: Pick<CompanyLogo, "attachmentId"> | null) => !!logoUrl && !!l?.attachmentId && logoUrl === logoPath(l.attachmentId);
/** A company in the words of the screens, whatever is or is not recorded yet. */
export const stateOf = (logoUrl: string | null, l?: CompanyLogo | null): LogoState => (logoUrl ? (isAutomatic(logoUrl, l) ? "FOUND" : "UPLOADED") : !l || l.nextAt && l.state === "WAITING" ? "WAITING" : l.state === "FOUND" ? "REMOVED" : (l.state as LogoState));

/**
 * Gives every client and vendor the logo of its own website. The job looks for companies without a logo, so it does not
 * matter whether they were typed in, imported, sent by SampForce or approved from a form.
 */
@Injectable()
export class LogosService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Logos"); private timer: NodeJS.Timeout | null = null; private running = false; private busy = new Set<string>();
  /** Tests put their own website here */
  get: () => Get = webGet;
  constructor(private prisma: PrismaService, private audit: AuditService) {}
  private on() { return backgroundJobs() && process.env.LOGO_FETCH !== "false"; }
  onModuleInit() { if (this.on()) this.timer = setInterval(() => { this.run().catch((e) => this.log.warn(String(e))); }, 20_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Looks now, or as soon as there is room. */
  async ask(companyId: string) {
    const c = await this.prisma.company.findUnique({ where: { id: companyId }, select: { tenantId: true } }); if (!c) return;
    const now = { state: "WAITING", nextAt: new Date(), attempts: 0, basis: null, note: null };
    await this.prisma.companyLogo.upsert({ where: { companyId }, create: { companyId, tenantId: c.tenantId, ...now }, update: now });
    if (this.on() && this.busy.size < MAX_ASKED) void this.one(companyId).catch((e) => this.log.warn(String(e)));
  }
  /** Name, website or contacts changed: look again when that points to another website. */
  async changed(companyId: string) {
    await this.prisma.companyLogo.updateMany({ where: { companyId, state: { not: "REMOVED" } }, data: { nextAt: new Date() } });
    if (this.on() && this.busy.size < MAX_ASKED) void this.one(companyId).catch((e) => this.log.warn(String(e)));
  }
  /** A person added or removed the logo. Neither is ever undone by the job. */
  async byHand(c: Pick<Company, "id" | "tenantId">, logoUrl: string | null) {
    const v = { state: logoUrl ? "UPLOADED" : "REMOVED", nextAt: null, note: null, attachmentId: null, sourceUrl: null };
    await this.prisma.companyLogo.upsert({ where: { companyId: c.id }, create: { companyId: c.id, tenantId: c.tenantId, ...v }, update: v });
  }

  private async due(limit: number, tenantId?: string) {
    const closed = await closedTenantIds(this.prisma, "company_logos");
    return this.prisma.$queryRaw<{ id: string }[]>`
      SELECT c."id" FROM "Company" c LEFT JOIN "CompanyLogo" l ON l."companyId" = c."id"
      WHERE c."archivedAt" IS NULL ${closed.length ? Prisma.sql`AND c."tenantId" NOT IN (${Prisma.join(closed)})` : Prisma.empty} ${tenantId ? Prisma.sql`AND c."tenantId" = ${tenantId}` : Prisma.empty}
        AND (COALESCE(c."logoUrl", '') = '' OR c."logoUrl" = '/api/public/assets/' || l."attachmentId")
        AND (l."companyId" IS NULL OR l."nextAt" <= ${new Date()} OR (l."state" NOT IN ('REMOVED', 'UPLOADED') AND l."seenAt" IS NOT NULL AND c."updatedAt" > l."seenAt"))
      ORDER BY c."createdAt" DESC LIMIT ${limit}`;
  }

  /** Works through everything that is due, a few websites at a time. */
  async run(o: { tenantId?: string } = {}) {
    if (this.running) return 0; this.running = true; let done = 0;
    try {
      const seen = new Set<string>();
      for (;;) {
        const ids = (await this.due(BATCH + seen.size, o.tenantId)).map((x) => x.id).filter((id) => !seen.has(id)); if (!ids.length) return done;
        const queue = [...ids]; for (const id of ids) seen.add(id);
        await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let id = queue.shift(); id; id = queue.shift()) { await this.one(id).catch((e) => this.log.warn(`${id}: ${e}`)); done++; } }));
        if (seen.size > 2000) return done;
      }
    } finally { this.running = false; }
  }

  /** E-mail domains of the organisation itself. A colleague entered as a contact must not give a client our own logo. */
  private async own(tenantId: string) { const l = await this.prisma.user.findMany({ where: { tenantId, deletedAt: null }, select: { email: true } }); return [...new Set(l.map((x) => x.email.split("@")[1]?.toLowerCase()).filter((d): d is string => !!d && !isFreeMailDomain(d)))]; }

  async one(companyId: string) {
    if (this.busy.has(companyId)) return; this.busy.add(companyId);
    try {
      const c = await this.prisma.company.findUnique({ where: { id: companyId }, include: { logo: true, contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { email: true } } } });
      if (!c || c.archivedAt || (c.logoUrl && !isAutomatic(c.logoUrl, c.logo)) || c.logo?.state === "REMOVED") return;
      const from = logoSite({ name: c.name, website: c.website, emails: c.contacts.map((x) => x.email), own: await this.own(c.tenantId) });
      const basis = from?.url ?? `name:${companyNameKey(c.name)}:${c.country ?? ""}`; const old = c.logo; const same = old?.basis === basis; const seen = { seenAt: c.updatedAt };
      const again = same && !!old && ["FAILED", "NOT_FOUND"].includes(old.state) && !!old.nextAt && old.nextAt <= new Date();
      if (same && old && !again) {
        // Something else about the company changed. A planned second try keeps its time.
        await this.prisma.companyLogo.update({ where: { companyId }, data: { ...seen, ...(old.nextAt && old.nextAt <= new Date() ? { nextAt: null } : {}) } }); return;
      }
      if (!from) {
        const site = await suggestSite(c.name, c.country, this.get());
        await this.save(c, { state: site ? "SUGGESTED" : "NO_SITE", basis, site, siteFrom: site ? "NAME" : null, note: null, attempts: 0, nextAt: null, ...seen }); return;
      }
      const r = await findLogo(from.url, this.get()); const attempts = same ? old!.attempts + 1 : 1;
      const base = { basis, site: from.url, siteFrom: from.from, attempts, ...seen };
      if (r.state === "FOUND") return void (await this.save(c, { ...base, state: "FOUND", note: null, sourceUrl: r.from, nextAt: null }, r));
      await this.save(c, { ...base, state: r.state, note: r.note, sourceUrl: null, nextAt: r.state === "FAILED" ? (AGAIN[attempts - 1] ? new Date(Date.now() + AGAIN[attempts - 1]) : null) : attempts < 3 ? new Date(Date.now() + 30 * DAY) : null });
    } finally { this.busy.delete(companyId); }
  }

  private async save(c: Company & { logo: CompanyLogo | null }, v: Omit<Prisma.CompanyLogoUncheckedCreateInput, "companyId" | "tenantId">, r?: Extract<Found, { state: "FOUND" }>) {
    const companyId = c.id; const next = { ...v, checkedAt: new Date() };
    const put = (tx: Prisma.TransactionClient, data: typeof next & { attachmentId?: string | null }) => tx.companyLogo.upsert({ where: { companyId }, create: { companyId, tenantId: c.tenantId, ...data }, update: data });
    const saved = await this.prisma.$transaction(async (tx) => {
      // Whoever changed the logo while the website was read has the last word. updatedAt stays: the company itself did not change.
      const [now] = await tx.$queryRaw<{ logoUrl: string | null }[]>`SELECT "logoUrl" FROM "Company" WHERE "id" = ${companyId} FOR UPDATE`;
      if (!now || (now.logoUrl || null) !== (c.logoUrl || null)) return false;
      const state = (await tx.companyLogo.findUnique({ where: { companyId }, select: { state: true } }))?.state; if (state === "REMOVED" || state === "UPLOADED") return false;
      if (!r) {
        // The website stayed the same and only did not answer: the logo we have is still right
        if (c.logoUrl && c.logo?.site === v.site && v.site) { await put(tx, { ...next, state: "FOUND", nextAt: null, sourceUrl: c.logo?.sourceUrl ?? null, attachmentId: c.logo?.attachmentId }); return false; }
        if (c.logoUrl) await tx.$executeRaw`UPDATE "Company" SET "logoUrl" = NULL WHERE "id" = ${companyId}`;
        await put(tx, { ...next, attachmentId: null }); return false;
      }
      const had = c.logo?.attachmentId && c.logoUrl ? await tx.attachment.findUnique({ where: { id: c.logo.attachmentId }, select: { id: true, data: true } }) : null;
      if (had && Buffer.from(had.data).equals(r.picture.png)) { await put(tx, { ...next, attachmentId: had.id }); return false; }
      const a = await tx.attachment.create({ data: { tenantId: c.tenantId, ownerId: "website-logo", scope: "asset", name: "logo.png", mime: "image/png", size: r.picture.png.length, data: new Uint8Array(r.picture.png) } });
      await tx.$executeRaw`UPDATE "Company" SET "logoUrl" = ${logoPath(a.id)} WHERE "id" = ${companyId}`;
      await put(tx, { ...next, attachmentId: a.id }); return true;
    });
    if (saved) await this.audit.log(null, "company.logo_fetched", { tenantId: c.tenantId, entityType: "company", entityId: companyId, details: { site: v.site, kind: r?.kind } });
  }
}
