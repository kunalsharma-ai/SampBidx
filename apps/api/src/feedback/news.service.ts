import { Injectable, Logger } from "@nestjs/common";
import type { Feedback, Prisma } from "@prisma/client";
import { DEFAULT_FEEDBACK, FEEDBACK_EVENTS, escapeHtml, fillFeedback, mailButton, mailFacts, mailLayout, sanitizePreferences, statusOf, type FeedbackConfig, type FeedbackEvent } from "@sampbidx/core";
import { SystemMailer } from "../auth/mailer";
import { CatalogService } from "../common/catalog.service";
import { can, type AuthUser } from "../common/context";
import { teamAdmins } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { NotifyService } from "../notifications/notify.service";

const webOrigin = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";
/** What became of one e-mail. logId: its state is read from the e-mail history. */
export interface FeedbackMail { event: FeedbackEvent; to: "user" | "team"; logId?: string; problem?: string }
interface Target { id?: string; email?: string; name: string; where: "user" | "desk" | "console"; tenantId: string | null }

/** Tells people about a submission: in the notification centre and, where the Console switched it on, by e-mail through the connections of the platform. */
@Injectable()
export class FeedbackNews {
  private log = new Logger("Feedback");
  constructor(private prisma: PrismaService, private notify: NotifyService, private mailer: SystemMailer, private catalog: CatalogService) {}

  /** Never fails: the submission is saved already. What could not be sent is noted at the entry it belongs to. */
  async tell(event: FeedbackEvent, f: Feedback, x: FeedbackConfig, o: { entryId?: string; message?: string | null; only?: string | null; not?: string } = {}) {
    try {
      const t = x.events[event]; if (!t.inApp && !t.email) return; const targets = (FEEDBACK_EVENTS[event].to === "user" ? await this.author(f) : await this.team(f, x, o.only ?? null)).filter((p) => p.id !== o.not || !p.id);
      const words = { reference: f.ref, title: f.title, category: x.categories.find((c) => c.key === f.category)?.name ?? f.category, status: statusOf(x, f.status).name, message: o.message ?? "" }; const mails: FeedbackMail[] = [];
      const changed = t.text !== DEFAULT_FEEDBACK.events[event].text;
      for (const p of targets) {
        const link = p.where === "desk" ? `/feedback/desk/items/${f.id}` : p.where === "console" ? `/feedback/items/${f.id}` : `/feedback/${f.id}`; const named = { ...words, name: p.name };
        // The texts of the program are translated for each person; a text the Console wrote is shown as it is.
        if (t.inApp && p.id) await this.notify.send([p.id], { category: "feedback", type: changed ? "feedback.note" : `feedback.${event}`, params: changed ? { text: fillFeedback(t.text, named) } : { ref: f.ref, title: f.title, category: words.category, status: words.status }, link, tenantId: p.tenantId, priority: event === "info" ? "high" : "normal", email: false });
        if (t.email && p.email) mails.push(await this.mail(event, p, t.subject, t.body, named, `${webOrigin()}${p.where === "console" ? "/console" : "/app"}${link}`, f));
      }
      if (mails.length && o.entryId) { const e = await this.prisma.feedbackEntry.findUnique({ where: { id: o.entryId }, select: { mails: true } }); if (e) await this.prisma.feedbackEntry.update({ where: { id: o.entryId }, data: { mails: [...(e.mails as unknown as FeedbackMail[]), ...mails] as unknown as Prisma.InputJsonValue } }); }
    } catch (e) { this.log.warn(`${event} ${f.ref}: ${String(e)}`); }
  }

  private async mail(event: FeedbackEvent, p: Target, subject: string, body: string, words: Record<string, string>, url: string, f: Feedback): Promise<FeedbackMail> {
    const base = { event, to: p.where === "user" ? "user" as const : "team" as const };
    try {
      const platform = await this.mailer.platformConfigured(); if (!platform && !(p.tenantId && (await this.mailer.canDeliver(p.tenantId)))) return { ...base, problem: "No e-mail connection is set up" };
      const text = `Hello ${p.name},\n\n${fillFeedback(body, words).trim()}`; const title = fillFeedback(subject, words).replace(/[\r\n]+/g, " ").slice(0, 200);
      const html = mailLayout(`${text.split(/\n{2,}/).map((s) => `<p>${escapeHtml(s).replace(/\n/g, "<br>")}</p>`).join("")}${mailFacts([["Reference", escapeHtml(f.ref)], ["Title", escapeHtml(f.title)], ["Status", escapeHtml(words.status)]])}${mailButton(escapeHtml(url), "Open the feedback")}`, { look: { art: "chat", tone: "violet", eyebrow: "Feedback & Suggestions" }, title, preheader: title });
      const r = await this.mailer.send({ to: p.email!, subject: title, text: `${text}\n\n${url}`, html }, { tenantId: p.tenantId, userId: p.id ?? null, platform, queue: true });
      return r.ok ? { ...base, ...(r.logId ? { logId: r.logId } : {}) } : { ...base, ...(r.logId ? { logId: r.logId } : {}), problem: r.error ?? "Could not be sent" };
    } catch (e) { return { ...base, problem: String((e as Error).message ?? e).slice(0, 200) }; }
  }

  private quiet(preferences: unknown) { return sanitizePreferences(preferences as object).notifications.muted.includes("feedback"); }

  /** The person who sent it, when the Feedback Centre is still open to them. No e-mail about anonymous feedback: it would leave a trace of who it was. */
  private async author(f: Feedback): Promise<Target[]> {
    if (!f.userId) return []; const u = await this.prisma.user.findFirst({ where: { id: f.userId, status: "ACTIVE", deletedAt: null }, include: { tenant: { include: { plan: true } }, workspace: true } });
    if (!u?.tenant || !can(await this.catalog.principal(u, { id: "", stage: "FULL" }), "feedback")) return [];
    return [{ id: u.id, name: u.name, email: f.anonymous || this.quiet(u.preferences) || !u.activatedAt ? undefined : u.email, where: "user", tenantId: u.tenantId }];
  }

  /** The responsible person; without one, everybody who looks after feedback. */
  private async team(f: Feedback, x: FeedbackConfig, only: string | null): Promise<Target[]> {
    const [kind, id] = (only ?? "").split(":"); if (kind === "team") { const p = x.team.find((t) => t.key === id); return p?.email ? [{ name: p.name, email: p.email, where: "console", tenantId: null }] : []; }
    const out: Target[] = [];
    if (kind !== "user") for (const u of await this.prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE", ...(kind === "console" ? { id } : {}) }, select: { id: true, name: true, email: true, preferences: true } })) out.push({ id: u.id, name: u.name, email: this.quiet(u.preferences) ? undefined : u.email, where: "console", tenantId: null });
    if (kind !== "console") for (const h of await this.handlers(f)) if (!id || h.id === id) out.push({ id: h.id, name: h.name, email: this.quiet(h.preferences) ? undefined : h.email, where: "desk", tenantId: f.tenantId });
    return out;
  }

  /** People of the company to whom the Console gave the management of feedback, and who may see this one. */
  async handlers(f: Pick<Feedback, "tenantId" | "workspaceId" | "userId">, need: "view" | "edit" = "view") {
    const t = await this.prisma.tenant.findUnique({ where: { id: f.tenantId }, include: { plan: true } }); if (!t || !(await this.catalog.available(t, "feedback_manage"))) return [];
    const people = await this.prisma.user.findMany({ where: { tenantId: t.id, role: { in: ["SUPER_ADMIN", "ADMIN"] }, status: "ACTIVE", deletedAt: null, NOT: { id: f.userId ?? "" } }, include: { tenant: { include: { plan: true } }, workspace: true }, orderBy: { name: "asc" } }); const mine = new Set(await teamAdmins(this.prisma, t.id, f.workspaceId));
    const out: { id: string; name: string; email: string; preferences: unknown }[] = [];
    for (const p of people) if ((p.role === "SUPER_ADMIN" || mine.has(p.id)) && can((await this.catalog.principal(p, { id: "", stage: "FULL" })) as AuthUser, "feedback_manage", need)) out.push(p);
    return out;
  }
}
