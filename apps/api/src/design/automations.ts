import { BadRequestException, Body, Controller, Delete, Get, Injectable, Logger, NotFoundException, Param, Post, Put } from "@nestjs/common";
import type { MailAutomation, MailAutomationRun } from "@prisma/client";
import { BID_STATUS_LABELS, checkCondition, emailActivity, renderMailTemplate, type BidStatus } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { closedTenantIds, teamAdmins } from "../common/organisation";
import { decryptSecret } from "../common/crypto";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { SmtpService } from "../smtp/smtp.service";
import { portalUrl } from "../procurement/procurement.service";
import { DesignService } from "./design.service";
import { MailDataService, type Vars } from "./mail-data";

/** Things that happen in SampBidX and can send an e-mail, with the people such a message may go to. */
export const AUTOMATION_TRIGGERS: Record<string, { name: string; to: string[] }> = {
  "bid.created": { name: "A bid is created", to: ["CLIENT", "OWNER", "MANAGERS", "SUPER_ADMINS", "ADDRESS"] }, "bid.assigned": { name: "A bid is handed to someone", to: ["OWNER", "MANAGERS", "SUPER_ADMINS", "ADDRESS"] },
  "bid.status_changed": { name: "A bid changes its status", to: ["CLIENT", "OWNER", "MANAGERS", "SUPER_ADMINS", "ADDRESS"] }, "approval.requested": { name: "Approval is requested", to: ["OWNER", "MANAGERS", "SUPER_ADMINS", "ADDRESS"] },
  "quotation.sent": { name: "A quotation is sent", to: ["CLIENT", "OWNER", "MANAGERS", "SUPER_ADMINS", "ADDRESS"] }, "client.replied": { name: "A client answers", to: ["OWNER", "MANAGERS", "SUPER_ADMINS", "ADDRESS"] },
  "bid.won": { name: "A bid is won", to: ["CLIENT", "OWNER", "MANAGERS", "SUPER_ADMINS", "ADDRESS"] }, "bid.lost": { name: "A bid is lost", to: ["CLIENT", "OWNER", "MANAGERS", "SUPER_ADMINS", "ADDRESS"] },
  "vendor.costing_received": { name: "A vendor sends a costing", to: ["VENDOR", "OWNER", "MANAGERS", "ADDRESS"] }, "vendor.selected": { name: "A vendor is selected", to: ["VENDOR", "OWNER", "MANAGERS", "ADDRESS"] },
};
export const AUTOMATION_RECIPIENTS = { CLIENT: "The client's contact", VENDOR: "The vendor", OWNER: "The person responsible for the bid", MANAGERS: "Admins of the team", SUPER_ADMINS: "Super Admins", ADDRESS: "A fixed address" } as const;
export const AUTOMATION_FIELDS = { status: "Bid status", category: "Study type", client: "Client", industry: "Industry", currency: "Currency", quotedValue: "Quotation amount", countryCount: "Number of countries" } as const;
const OPS = ["equals", "not_equals", "contains", "gt", "lt", "in"] as const;
type Ctx = { bidId?: string; inviteId?: string; [k: string]: unknown };
type Person = { email: string; name?: string | null; type: "client" | "vendor" | "employee" };

/** Sends templates by themselves, but only where a Super Admin wrote a rule for it and switched the rule on. */
@Injectable()
export class MailAutomationService {
  private log = new Logger("MailAutomation"); private busy = false;
  constructor(private prisma: PrismaService, private design: DesignService, private data: MailDataService, private smtp: SmtpService) {}

  /** Never throws into the work that caused the event. */
  async on(tenantId: string, trigger: string, ctx: Ctx) {
    try {
      const rules = await this.prisma.mailAutomation.findMany({ where: { tenantId, trigger, active: true } }); if (!rules.length || (await closedTenantIds(this.prisma, "design_studio")).includes(tenantId)) return;
      for (const r of rules) {
        const subject = `${trigger}:${ctx.inviteId ?? ctx.bidId ?? "-"}${trigger === "bid.status_changed" ? `:${String(ctx.to ?? ctx.status ?? "")}` : ""}`;
        if (r.once && (await this.prisma.mailAutomationRun.count({ where: { automationId: r.id, subject, status: { in: ["WAITING", "SENT", "QUEUED"] } } }))) continue;
        const run = await this.prisma.mailAutomationRun.create({ data: { tenantId, automationId: r.id, subject, context: ctx as object, status: "WAITING", runAt: new Date(Date.now() + r.delayMinutes * 60_000) } });
        if (!r.delayMinutes) await this.run(run, r);
      }
    } catch (e) { this.log.warn(`${trigger}: ${String(e)}`); }
  }
  /** Messages whose waiting time is over. */
  async due() {
    if (this.busy) return; this.busy = true;
    try { for (const run of await this.prisma.mailAutomationRun.findMany({ where: { status: "WAITING", runAt: { lte: new Date() }, tenantId: { notIn: await closedTenantIds(this.prisma, "design_studio") } }, orderBy: { runAt: "asc" }, take: 100 })) { const r = await this.prisma.mailAutomation.findUnique({ where: { id: run.automationId } }); if (r) await this.run(run, r).catch((e) => this.end(run.id, "FAILED", String(e).slice(0, 300))); } } finally { this.busy = false; }
  }
  private end(id: string, status: string, detail: string | null, more: { recipient?: string; emailLogId?: string } = {}) { return this.prisma.mailAutomationRun.update({ where: { id }, data: { status, detail, ...more } }); }

  private async run(run: MailAutomationRun, r: MailAutomation) {
    const claimed = await this.prisma.mailAutomationRun.updateMany({ where: { id: run.id, status: "WAITING" }, data: { status: "SKIPPED", detail: "Being worked on" } }); if (!claimed.count) return;
    if (!r.active) return this.end(run.id, "SKIPPED", "The rule was switched off");
    const c = run.context as Ctx; const t = await this.prisma.mailTemplate.findFirst({ where: { id: r.templateId, tenantId: r.tenantId, scope: "ORG", status: "PUBLISHED", active: true } }); if (!t) return this.end(run.id, "SKIPPED", "The template is not published");
    const bid = c.bidId ? await this.prisma.bid.findFirst({ where: { id: c.bidId, tenantId: r.tenantId }, include: { client: { include: { contacts: { where: { status: "ACTIVE" } } } }, _count: { select: { countries: true } } } }) : null; if (c.bidId && !bid) return this.end(run.id, "SKIPPED", "The bid no longer exists");
    const facts = bid ? { status: bid.status, category: bid.category, client: bid.client.name, industry: bid.industry, currency: bid.currency, quotedValue: bid.quotedValue?.toString() ?? null, countryCount: bid._count.countries } : {};
    for (const x of r.conditions as { field: string; op: string; value: string }[]) if (!checkCondition(facts, x)) return this.end(run.id, "SKIPPED", `Condition not met: ${AUTOMATION_FIELDS[x.field as keyof typeof AUTOMATION_FIELDS] ?? x.field}`);
    const people = await this.people(r, bid, c.inviteId); if (!people.length) return this.end(run.id, "SKIPPED", "No recipient with an e-mail address");
    const actor = await this.prisma.user.findFirst({ where: { id: bid?.ownerId ?? r.createdById, tenantId: r.tenantId, status: "ACTIVE" }, select: { id: true } }) ?? await this.prisma.user.findFirst({ where: { id: r.createdById, status: "ACTIVE" }, select: { id: true } }); if (!actor) return this.end(run.id, "SKIPPED", "Nobody is left who can send this message");
    // A vendor's message is filled from the vendor's own request only: no client name and no client price.
    const base: Vars = { ...(await this.data.organisation(r.tenantId)), ...(r.recipient === "VENDOR" || !bid ? {} : (await this.data.bid(r.tenantId, bid.id)).vars), ...(c.inviteId ? await this.vendor(r.tenantId, c.inviteId, r.recipient === "VENDOR") : {}), ...(await this.data.sender(actor.id)) };
    const signature = (await this.prisma.mailUserSettings.findUnique({ where: { userId: actor.id }, select: { signatureHtml: true } }))?.signatureHtml ?? null;
    const done: string[] = [], bad: string[] = []; let logId: string | undefined, queued = false;
    for (const p of people) {
      const m = renderMailTemplate(t.subject, t.html, { ...base, recipient_name: p.name, recipient_email: p.email, recipient_type: p.type }); const holes = [...m.unknown, ...m.missing]; if (holes.length) { bad.push(`${p.email}: no value for ${holes.map((k) => `{{${k}}}`).join(", ")}`); continue; }
      const s = await this.smtp.send(r.tenantId, actor.id, { to: [p.email], subject: m.subject, html: m.html, text: m.text }, { kind: "AUTOMATIC", templateId: t.id, bidId: bid?.id, signatureHtml: t.html.includes("sbx-sign") ? signature : null }); logId = s.log.id; if (s.ok) done.push(p.email); else { if (s.queued) queued = true; bad.push(`${p.email}: ${s.error}`); }
    }
    await this.prisma.mailAutomation.update({ where: { id: r.id }, data: { lastRunAt: new Date() } });
    return this.end(run.id, done.length ? "SENT" : queued ? "QUEUED" : "FAILED", bad.length ? bad.join("; ").slice(0, 600) : null, { recipient: (done.length ? done : people.map((p) => p.email)).join(", ").slice(0, 500), emailLogId: logId });
  }
  private async vendor(tenantId: string, inviteId: string, toVendor: boolean): Promise<Vars> {
    const i = await this.prisma.vendorInvite.findFirst({ where: { id: inviteId, tenantId }, select: { tokenEnc: true } }); const v = await this.data.invite(tenantId, inviteId, toVendor && i ? portalUrl(decryptSecret(i.tokenEnc)) : undefined);
    return toVendor ? v : { vendor_name: v.vendor_name, vendor_reference: v.vendor_reference, vendor_deadline: v.vendor_deadline };
  }
  private async people(r: MailAutomation, bid: { ownerId: string; workspaceId: string | null; client: { contacts: { name: string; email: string | null; isPrimary: boolean; defaultTo: boolean }[] } } | null, inviteId?: string): Promise<Person[]> {
    const staff = async (ids: string[]) => (await this.prisma.user.findMany({ where: { id: { in: ids }, tenantId: r.tenantId, status: "ACTIVE" }, select: { email: true, name: true } })).map((u) => ({ ...u, type: "employee" as const }));
    switch (r.recipient) {
      case "CLIENT": { const all = (bid?.client.contacts ?? []).filter((x) => x.email); const to = all.filter((x) => x.defaultTo); return (to.length ? to : all.filter((x) => x.isPrimary).slice(0, 1)).map((x) => ({ email: x.email as string, name: x.name, type: "client" as const })); }
      case "VENDOR": { const i = inviteId ? await this.prisma.vendorInvite.findFirst({ where: { id: inviteId, tenantId: r.tenantId } }) : null; return i ? [{ email: i.email, name: i.contactName, type: "vendor" }] : []; }
      case "OWNER": return bid ? staff([bid.ownerId]) : [];
      case "MANAGERS": return staff(await teamAdmins(this.prisma, r.tenantId, bid?.workspaceId));
      case "SUPER_ADMINS": return staff((await this.prisma.user.findMany({ where: { tenantId: r.tenantId, role: "SUPER_ADMIN", status: "ACTIVE" }, select: { id: true } })).map((u) => u.id));
      default: return r.address ? [{ email: r.address, type: "employee" }] : [];
    }
  }
}

const schema = z.object({
  name: z.string().trim().min(2, "Name the rule").max(80), trigger: z.string().refine((t) => t in AUTOMATION_TRIGGERS, "Choose when the e-mail is sent"), templateId: z.string().uuid("Choose a template"), recipient: z.enum(Object.keys(AUTOMATION_RECIPIENTS) as [string, ...string[]]), address: z.string().trim().toLowerCase().email("Enter a valid address").nullable().optional().or(z.literal("")),
  conditions: z.array(z.object({ field: z.enum(Object.keys(AUTOMATION_FIELDS) as [string, ...string[]]), op: z.enum(OPS), value: z.string().trim().min(1, "Enter a value").max(200) })).max(8).default([]), delayMinutes: z.number().int().min(0).max(60 * 24 * 60).default(0), once: z.boolean().default(true), active: z.boolean().default(false),
});

@RequireFeature("design_studio", "view")
@Controller("design/automations")
export class AutomationsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private design: DesignService) {}
  private tid = (u: AuthUser) => u.tenantId as string;
  @Get()
  async list(@CurrentUser() u: AuthUser) {
    this.design.needSuper(u, "Only Super Admins manage automatic e-mails"); const tenantId = this.tid(u); const [rows, runs, mails] = await Promise.all([this.prisma.mailAutomation.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" } }), this.prisma.mailAutomationRun.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 60 }), this.prisma.mailTemplate.findMany({ where: { tenantId, scope: "ORG", OR: [{ activity: { not: null } }, { design: { not: null } }] }, select: { id: true, name: true, activity: true, status: true } })]);
    const logs = new Map((await this.prisma.emailLog.findMany({ where: { id: { in: runs.map((r) => r.emailLogId).filter((x): x is string => !!x) } }, select: { id: true, status: true } })).map((l) => [l.id, l.status])); const bids = new Map((await this.prisma.bid.findMany({ where: { id: { in: runs.map((r) => (r.context as Ctx).bidId).filter((x): x is string => !!x) } }, select: { id: true, ref: true } })).map((b) => [b.id, b.ref]));
    const counts = await this.prisma.mailAutomationRun.groupBy({ by: ["automationId", "status"], where: { tenantId }, _count: true });
    return { rows: rows.map((r) => ({ ...r, template: mails.find((m) => m.id === r.templateId) ?? null, sent: counts.filter((c) => c.automationId === r.id && c.status === "SENT").reduce((s, c) => s + c._count, 0), problems: counts.filter((c) => c.automationId === r.id && c.status === "FAILED").reduce((s, c) => s + c._count, 0) })), runs: runs.map(({ context, ...r }) => ({ ...r, rule: rows.find((x) => x.id === r.automationId)?.name ?? null, bid: bids.get((context as Ctx).bidId ?? "") ?? null, delivery: r.emailLogId ? logs.get(r.emailLogId) ?? null : null })), templates: mails.filter((m) => m.status === "PUBLISHED"), triggers: AUTOMATION_TRIGGERS, recipients: AUTOMATION_RECIPIENTS, fields: AUTOMATION_FIELDS, statuses: BID_STATUS_LABELS satisfies Record<BidStatus, string> };
  }
  private async input(u: AuthUser, body: unknown) {
    this.design.needSuper(u, "Only Super Admins manage automatic e-mails"); const b = parse(schema, body); if (!AUTOMATION_TRIGGERS[b.trigger].to.includes(b.recipient)) throw new BadRequestException("This recipient does not fit the event"); if (b.recipient === "ADDRESS" && !b.address) throw new BadRequestException("Enter the address");
    const t = await this.prisma.mailTemplate.findFirst({ where: { id: b.templateId, tenantId: this.tid(u), scope: "ORG" } }); if (!t) throw new BadRequestException("Choose a template"); if (b.active && t.status !== "PUBLISHED") throw new BadRequestException("Publish the template before you switch the rule on");
    const a = emailActivity(t.activity); if (b.active && (b.recipient === "CLIENT" || b.recipient === "VENDOR") && (a?.audience === "internal" || a?.audience === "system")) throw new BadRequestException(`"${t.name}" is written for your own people. Choose a template for ${b.recipient === "CLIENT" ? "clients" : "vendors"}.`); if (b.active && b.recipient === "CLIENT" && a?.audience === "vendor") throw new BadRequestException("This template is written for vendors"); if (b.active && b.recipient === "VENDOR" && a?.audience === "client") throw new BadRequestException("This template is written for clients");
    return { ...b, address: b.address || null, activity: t.activity };
  }
  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = await this.input(u, body); const r = await this.prisma.mailAutomation.create({ data: { ...b, tenantId: this.tid(u), createdById: u.id } }); await this.audit.log(u, "design.automation_created", { entityType: "MailAutomation", entityId: r.id, details: { name: r.name, trigger: r.trigger, active: r.active } }); return { id: r.id }; }
  @Put(":id")
  async save(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { const b = await this.input(u, body); const r = await this.prisma.mailAutomation.updateMany({ where: { id, tenantId: this.tid(u) }, data: b }); if (!r.count) throw new NotFoundException("Rule not found"); await this.audit.log(u, "design.automation_saved", { entityType: "MailAutomation", entityId: id, details: { name: b.name, active: b.active } }); return { ok: true }; }
  @Delete(":id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) { this.design.needSuper(u, "Only Super Admins manage automatic e-mails"); const r = await this.prisma.mailAutomation.deleteMany({ where: { id, tenantId: this.tid(u) } }); if (!r.count) throw new NotFoundException("Rule not found"); await this.prisma.mailAutomationRun.updateMany({ where: { automationId: id, status: "WAITING" }, data: { status: "SKIPPED", detail: "The rule was removed" } }); await this.audit.log(u, "design.automation_removed", { entityType: "MailAutomation", entityId: id }); return { ok: true }; }
}
