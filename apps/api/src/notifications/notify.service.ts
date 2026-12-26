import { backgroundJobs } from "../common/jobs";
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { inQuietHours, notificationPriority, sanitizePreferences, type NotificationCategory, escapeHtml, mailAppLogo, mailCards, noteAppName } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { EventsService } from "../realtime/events.service";
import { SmtpService } from "../smtp/smtp.service";
import { renderNotification } from "./render";
import { CatalogService } from "../common/catalog.service";
import { closedTenantIds, isClosed, teamAdmins } from "../common/organisation";

export interface NotifyInput { category: NotificationCategory; type: string; params?: Record<string, unknown>; link?: string; tenantId?: string | null; priority?: "normal" | "high" | "urgent"; /** false: the sender e-mails the person itself */ email?: boolean }

/** Creates notifications, pushes them in real time and emails them where the person asked for email. */
@Injectable()
export class NotifyService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Notify");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private events: EventsService, private smtp: SmtpService, private catalog: CatalogService) {}

  /** Notifications must be authorised by the Console for the organisation. */
  private async tenantAllows(tenantId: string, cache: Map<string, boolean>) {
    if (!cache.has(tenantId)) {
      const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } });
      const f = (await this.catalog.features()).find((x) => x.key === "notifications");
      cache.set(tenantId, !!t && !isClosed(t.status) && !!f && f.enabled && this.catalog.allocation(t).includes("notifications"));
    }
    return cache.get(tenantId) as boolean;
  }

  onModuleInit() {
    if (!backgroundJobs()) return;
    // Deadline reminders and daily email digests run every 15 minutes.
    this.timer = setInterval(() => { this.tick().catch((e) => this.log.warn(String(e))); }, 15 * 60_000);
    setTimeout(() => { this.tick().catch((e) => this.log.warn(String(e))); }, 30_000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async send(userIds: string[], n: NotifyInput) {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (!ids.length) return;
    const users = await this.prisma.user.findMany({ where: { id: { in: ids }, status: "ACTIVE" }, select: { id: true, email: true, tenantId: true, preferences: true, activatedAt: true } });
    const allow = new Map<string, boolean>();
    for (const u of users) {
      if (u.tenantId && !(await this.tenantAllows(u.tenantId, allow))) continue;
      const prefs = sanitizePreferences(u.preferences as object).notifications;
      if (prefs.muted.includes(n.category)) continue;
      const priority = n.priority ?? notificationPriority(n.type);
      // Quiet hours: the notification is kept, but silent, and its e-mail waits until quiet hours end.
      const quiet = inQuietHours(prefs.quiet) && !(priority === "urgent" && prefs.quiet.allowUrgent);
      const row = await this.prisma.notification.create({ data: { userId: u.id, tenantId: n.tenantId ?? u.tenantId, category: n.category, type: n.type, params: (n.params ?? {}) as object, link: n.link, priority, emailedAt: n.email === false ? new Date() : null } });
      if (prefs.inApp) this.events.publish(u.id, "notification", { ...row, sound: prefs.sound && !quiet, quiet });
      if (n.email !== false && !quiet && prefs.email && prefs.frequency === "instant" && u.tenantId && u.activatedAt) await this.email(u.tenantId, u.id, u.email, [row]);
    }
  }

  /** Active Super Admins of an organisation. */
  async superAdmins(tenantId: string) {
    return (await this.prisma.user.findMany({ where: { tenantId, role: "SUPER_ADMIN", status: "ACTIVE" }, select: { id: true } })).map((u) => u.id);
  }

  /** Everyone of a team, the Admins who look after it and all Super Admins. */
  async workspaceAudience(tenantId: string, workspaceId: string | null | undefined) {
    const ids = new Set(await this.superAdmins(tenantId));
    for (const id of await teamAdmins(this.prisma, tenantId, workspaceId)) ids.add(id);
    if (workspaceId) for (const u of await this.prisma.user.findMany({ where: { tenantId, workspaceId, status: "ACTIVE" }, select: { id: true } })) ids.add(u.id);
    return [...ids];
  }

  private async email(tenantId: string, userId: string, to: string, rows: { type: string; params: unknown; link: string | null }[]) {
    if (!(await this.smtp.orgChain(tenantId)).some((c) => c.status === "CONNECTED" || c.status === "ERROR")) return;
    const lines = rows.map((r) => renderNotification(r.type, r.params as Record<string, unknown>));
    const base = process.env.WEB_ORIGIN ?? "http://localhost:3000";
    const r = await this.smtp.send(tenantId, userId, {
      to: [to], subject: rows.length === 1 ? `SampBidX: ${lines[0]}` : `SampBidX: ${rows.length} new notifications`,
      text: rows.map((r, i) => `- ${lines[i]}${r.link ? `\n  ${base}${r.link}` : ""}`).join("\n") + "\n\nYou can change notification emails under Account > Notifications.",
      html: `<p>${rows.length === 1 ? "There is something new for you in SampBidX." : `There are ${rows.length} new things for you in SampBidX.`}</p>${mailCards(rows.map((r, i) => ({ text: escapeHtml(lines[i]), href: r.link ? escapeHtml(`${base}${r.link}`) : undefined, action: "Open in SampBidX", logo: mailAppLogo(noteAppName(r.type, r.params as Record<string, unknown>)) })))}`,
    }, { kind: "NOTIFICATION" });
    if (r.ok) await this.prisma.notification.updateMany({ where: { userId, emailedAt: null, id: { in: (rows as { id?: string }[]).map((x) => x.id as string).filter(Boolean) } }, data: { emailedAt: new Date() } });
  }

  /** Deadline reminders (once per bid or RFQ per day) and daily digests. */
  async tick() {
    const now = new Date();
    const soon = new Date(now.getTime() + 48 * 3600_000);
    const dayKey = now.toISOString().slice(0, 10);
    const bids = await this.prisma.bid.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma) }, dueAt: { gte: now, lte: soon }, archivedAt: null, status: { in: ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "approval_pending", "approved", "scheduled", "revised", "negotiation"] } }, select: { id: true, tenantId: true, ref: true, title: true, dueAt: true, ownerId: true, workspaceId: true } });
    for (const b of bids) {
      const already = await this.prisma.notification.findFirst({ where: { type: "deadline.bid", link: `/bids/${b.id}`, createdAt: { gte: new Date(`${dayKey}T00:00:00Z`) } } });
      if (already) continue;
      const audience = new Set([b.ownerId, ...(await this.workspaceAudience(b.tenantId, b.workspaceId))]);
      await this.send([...audience], { category: "deadline", type: "deadline.bid", params: { ref: b.ref, title: b.title, dueAt: b.dueAt }, link: `/bids/${b.id}`, tenantId: b.tenantId });
    }
    // Instant e-mails held back by quiet hours go out once quiet hours end.
    const held = await this.prisma.notification.groupBy({ by: ["userId"], where: { emailedAt: null, createdAt: { gte: new Date(now.getTime() - 86400_000) } } });
    for (const h of held) {
      const u = await this.prisma.user.findUnique({ where: { id: h.userId }, select: { id: true, email: true, tenantId: true, preferences: true, status: true, activatedAt: true } });
      if (!u?.tenantId || u.status !== "ACTIVE" || !u.activatedAt) continue;
      const p = sanitizePreferences(u.preferences as object).notifications;
      if (!p.email || p.frequency !== "instant" || !p.quiet.enabled || inQuietHours(p.quiet, now)) continue;
      const rows = await this.prisma.notification.findMany({ where: { userId: u.id, emailedAt: null, createdAt: { gte: new Date(now.getTime() - 86400_000) } }, orderBy: { createdAt: "asc" }, take: 50 });
      if (rows.length) await this.email(u.tenantId, u.id, u.email, rows);
    }
    // Daily digests
    const digestUsers = await this.prisma.notification.groupBy({ by: ["userId"], where: { emailedAt: null, createdAt: { gte: new Date(now.getTime() - 86400_000) } } });
    if (now.getUTCHours() !== 7) return;
    for (const d of digestUsers) {
      const u = await this.prisma.user.findUnique({ where: { id: d.userId }, select: { id: true, email: true, tenantId: true, preferences: true } });
      if (!u?.tenantId) continue;
      const p = sanitizePreferences(u.preferences as object).notifications;
      if (!p.email || p.frequency !== "daily") continue;
      const rows = await this.prisma.notification.findMany({ where: { userId: u.id, emailedAt: null }, orderBy: { createdAt: "asc" }, take: 50 });
      if (rows.length) await this.email(u.tenantId, u.id, u.email, rows);
    }
  }
}
