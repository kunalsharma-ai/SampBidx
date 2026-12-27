import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Res } from "@nestjs/common";
import type { Response } from "express";
import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { accountStatus, LIMIT_KEYS, PAYMENT_STATUSES, usageThresholds, type LimitKey } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { nextRef } from "../common/counters";
import { CurrentUser, Platform } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { NotifyService } from "../notifications/notify.service";
import { SubscriptionAccess } from "../subscription/access";
import { COMPANY_REQUESTS, CompanyController, profileSchema, sendPaymentPdf } from "./company.controller";
import { CompanyService, paymentView, type Commercial } from "./company.service";

const money = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine((v) => /^\d{1,10}(\.\d{1,2})?$/.test(v), "Enter an amount like 499 or 499.00");
const currency = z.string().trim().length(3, "Choose a currency").toUpperCase();
export const optionalLimits = z.object({
  superAdmins: z.number().int().min(1, "A company needs at least one Super Admin").max(1_000_000).nullable(), admins: z.number().int().min(0).max(1_000_000).nullable(), rfqsPerMonth: z.number().int().min(0).max(10_000_000).nullable(), clients: z.number().int().min(0).max(10_000_000).nullable(), vendors: z.number().int().min(0).max(10_000_000).nullable(),
  uploadsPerMonth: z.number().int().min(0).max(10_000_000).nullable(), reportsPerMonth: z.number().int().min(0).max(10_000_000).nullable(), exportsPerMonth: z.number().int().min(0).max(10_000_000).nullable(),
}).partial();
const paymentSchema = z.object({
  planName: z.string().trim().min(1, "Enter what is paid for").max(120), description: z.string().trim().max(500).default(""), periodFrom: z.coerce.date().nullable().optional(), periodTo: z.coerce.date().nullable().optional(), amount: money, taxLabel: z.string().trim().max(60).default(""), taxAmount: money.default("0"), currency,
  issuedAt: z.coerce.date().optional(), dueAt: z.coerce.date().nullable().optional(), paid: z.boolean().default(false), paidAt: z.coerce.date().nullable().optional(), method: z.string().trim().max(60).nullable().optional(), reference: z.string().trim().max(120).nullable().optional(),
});

/** What the SampBidx team decides and sees about a company: counts and the account, never bids, prices or names of its clients. */
@Platform()
@Controller("console/companies")
export class ConsoleCompanyController {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private company: CompanyService, private own: CompanyController, private access: SubscriptionAccess, private notify: NotifyService) {}

  private async org(id: string) { const t = await this.prisma.tenant.findUnique({ where: { id }, include: { plan: true } }); if (!t) throw new NotFoundException("Client not found"); return t; }

  /** All companies with their usage, the fullest first. */
  @Get()
  async all() {
    const [list, thresholds, sys, due] = await Promise.all([this.prisma.tenant.findMany({ where: { status: { not: "ARCHIVED" } }, include: { plan: true }, orderBy: { name: "asc" } }), this.company.thresholds(), this.prisma.systemState.findUnique({ where: { id: 1 } }), this.prisma.subscriptionPayment.findMany({ where: { status: "DUE" }, select: { tenantId: true, total: true, currency: true, dueAt: true } })]);
    const rows = await Promise.all(list.map(async (t) => {
      const [meters, { view }, progress] = await Promise.all([this.company.meters(t, thresholds), this.access.read(t), this.company.progress(t)]); const mine = due.filter((d) => d.tenantId === t.id);
      return { id: t.id, name: t.name, plan: t.plan?.name ?? null, category: t.plan?.category ?? "", status: accountStatus(t, view.phase), endsAt: view.endsAt, setup: progress.percent, meters, top: Math.max(0, ...meters.map((m) => m.percent ?? 0)), due: mine.length, overdue: mine.filter((d) => d.dueAt && d.dueAt < new Date()).length };
    }));
    const settings = (sys?.settings ?? {}) as { seller?: Record<string, string> };
    const open: Record<string, string> = {}; for (const d of due) open[d.currency] = new Decimal(open[d.currency] ?? 0).add(d.total.toString()).toFixed(2);
    return { companies: rows.sort((a, b) => b.top - a.top), thresholds, seller: { name: "", address: "", taxId: "", ...settings.seller }, open };
  }

  @Put("rules")
  async rules(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ thresholds: z.object({ info: z.number().int().min(1).max(97), warning: z.number().int().min(2).max(98), critical: z.number().int().min(3).max(99) }).refine((v) => v.info < v.warning && v.warning < v.critical, { path: ["warning"], message: "Each level must be higher than the one before" }).optional(), seller: z.object({ name: z.string().trim().max(160), address: z.string().trim().max(400), taxId: z.string().trim().max(60) }).optional() }), body);
    const s = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } }); const had = s.settings as { usageAlerts?: unknown; seller?: unknown };
    await this.prisma.systemState.update({ where: { id: 1 }, data: { settings: { ...(s.settings as object), ...(b.thresholds ? { usageAlerts: b.thresholds } : {}), ...(b.seller ? { seller: b.seller } : {}) } as object } });
    await this.audit.log(u, "platform.company_rules_updated", { tenantId: null, before: { thresholds: usageThresholds(had.usageAlerts), seller: had.seller ?? null }, after: b, details: { fields: Object.keys(b) } });
    return { ok: true };
  }

  @Get(":id")
  async one(@Param("id") id: string) {
    const t = await this.org(id); const meters = await this.company.meters(t);
    const [profile, plan, people, features, progress, row, tickets] = await Promise.all([this.company.profile(t), this.company.plan(t, true), this.company.people(t), this.company.entitlements(t, meters), this.company.progress(t), this.company.row(id),
      this.prisma.supportTicket.findMany({ where: { tenantId: id, category: "BILLING", subject: { in: Object.values(COMPANY_REQUESTS) } }, orderBy: { createdAt: "desc" }, take: 20, include: { messages: { orderBy: { createdAt: "asc" }, select: { body: true, fromConsole: true, createdAt: true } } } })]);
    return { profile, plan, people, meters, trend: await this.company.usageTrend(id), features, progress, commercial: row.commercial, regional: this.company.regional(t), limits: { plan: this.catalog.limitValues({ plan: t.plan, limitOverrides: {} }), own: t.limitOverrides, now: this.catalog.limitValues(t) }, requests: tickets.map((k) => ({ id: k.id, number: k.number, subject: k.subject, status: k.status, createdAt: k.createdAt, messages: k.messages.filter((m) => !m.body.startsWith("status:")) })) };
  }

  @Put(":id/profile")
  async profile(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { await this.org(id); return this.own.writeProfile(u, id, parse(profileSchema, body)); }

  /** The company's own limits on top of its plan. null lifts the limit of the plan, a missing one follows the plan. */
  @Put(":id/limits")
  async limits(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(optionalLimits.strict(), body); const t = await this.org(id); if (t.status === "ARCHIVED") throw new BadRequestException("This client is archived. Restore it first.");
    // The total number of users and the storage have their own form and stay as they are.
    const n = await this.prisma.$transaction((tx) => this.company.patchOrg(tx, id, (x) => { const { users, storageGb } = x.limitOverrides as Partial<Record<LimitKey, number>>; return { limitOverrides: { ...(users !== undefined ? { users } : {}), ...(storageGb !== undefined ? { storageGb } : {}), ...b } }; }));
    await this.audit.log(u, "platform.company_limits_updated", { tenantId: id, entityType: "tenant", entityId: id, before: this.catalog.limitValues(t), after: this.catalog.limitValues(n), details: { fields: LIMIT_KEYS.filter((k) => this.catalog.limitValues(t)[k] !== this.catalog.limitValues(n)[k]) } });
    await this.company.refresh(id); return { limits: this.catalog.limitValues(n) };
  }

  /** Price, purchase date and the agreement the company can read. Empty: the price of the plan. */
  @Put(":id/commercial")
  async commercial(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ price: money.nullable(), currency: currency.nullable(), note: z.string().trim().max(2000), purchasedAt: z.coerce.date().nullable() }), body); await this.org(id);
    if (b.price && !b.currency) throw new BadRequestException({ message: "Choose the currency of the price", fields: [{ path: "currency", message: "Choose a currency" }] });
    const before = (await this.company.row(id)).commercial; const next: Commercial = { price: b.price, currency: b.price ? b.currency : null, note: b.note, purchasedAt: b.purchasedAt?.toISOString() ?? null };
    await this.prisma.$transaction((tx) => this.company.saveRow(tx, id, "commercial", next));
    await this.audit.log(u, "platform.company_agreement_updated", { tenantId: id, entityType: "tenant", entityId: id, before, after: next }); return next;
  }

  // ------------------------------------------------------------------ payments
  @Post(":id/payments")
  async addPayment(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(paymentSchema.refine((v) => !v.periodFrom || !v.periodTo || v.periodFrom <= v.periodTo, { path: ["periodTo"], message: "Must be after the start" }), body); const t = await this.org(id); const p = await this.company.profile(t);
    const total = new Decimal(b.amount).add(b.taxAmount); const { paid, paidAt, ...data } = b;
    const row = await this.prisma.$transaction(async (tx) => tx.subscriptionPayment.create({ data: { ...data, tenantId: id, number: await nextRef(tx, "console", "subscription-payment", "SBI"), amount: b.amount, taxAmount: b.taxAmount, total: total.toFixed(2), status: paid ? "PAID" : "DUE", paidAt: paid ? paidAt ?? new Date() : null, billTo: { name: p.name, address: p.address, taxId: p.taxId, email: p.email }, createdById: u.id } }));
    await this.audit.log(u, "platform.company_payment_added", { tenantId: id, entityType: "payment", entityId: row.id, details: { number: row.number, total: row.total.toFixed(2), currency: row.currency, status: row.status } });
    await this.company.tell(t, paid ? "company.payment_paid" : "company.payment_due", { number: row.number, total: row.total.toFixed(2), currency: row.currency, dueAt: row.dueAt }, { high: !paid, link: "/company/plan", superOnly: true });
    return paymentView(row);
  }
  /** Marks a payment as arrived, cancelled or paid back. Amounts of an invoice are never changed afterwards: cancel it and write a new one. */
  @Patch(":id/payments/:payment")
  async setPayment(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("payment") payment: string, @Body() body: unknown) {
    const b = parse(z.object({ status: z.enum(PAYMENT_STATUSES), paidAt: z.coerce.date().nullable().optional(), method: z.string().trim().max(60).nullable().optional(), reference: z.string().trim().max(120).nullable().optional() }), body); const t = await this.org(id);
    const p = await this.prisma.subscriptionPayment.findFirst({ where: { id: payment, tenantId: id } }); if (!p) throw new NotFoundException("Payment not found");
    const may: Record<string, string[]> = { DUE: ["DUE", "PAID", "VOID"], PAID: ["PAID", "DUE", "REFUNDED"], VOID: ["VOID"], REFUNDED: ["REFUNDED"] };
    if (!may[p.status]?.includes(b.status)) throw new BadRequestException(p.status === "VOID" ? "This invoice was cancelled. Write a new one." : "This change is not possible");
    const data: Prisma.SubscriptionPaymentUpdateInput = { status: b.status, method: b.method, reference: b.reference, paidAt: b.status === "PAID" ? b.paidAt ?? p.paidAt ?? new Date() : b.status === "DUE" ? null : undefined };
    const n = await this.prisma.subscriptionPayment.update({ where: { id: payment }, data });
    await this.audit.log(u, "platform.company_payment_changed", { tenantId: id, entityType: "payment", entityId: payment, details: { number: p.number }, before: { status: p.status, paidAt: p.paidAt }, after: { status: n.status, paidAt: n.paidAt } });
    if (n.status !== p.status) await this.company.tell(t, n.status === "PAID" ? "company.payment_paid" : "company.payment_changed", { number: n.number, total: n.total.toFixed(2), currency: n.currency, status: n.status }, { link: "/company/plan", superOnly: true });
    return paymentView(n);
  }
  @Get(":id/payments/:payment/:paper")
  async paper(@Param("id") id: string, @Param("payment") payment: string, @Param("paper") paper: string, @Res() res: Response) {
    const p = await this.prisma.subscriptionPayment.findFirst({ where: { id: payment, tenantId: id } }); if (!p) throw new NotFoundException("Payment not found"); await sendPaymentPdf(this.prisma, p, paper, res);
  }

  // ------------------------------------------------------------------ requests
  @Post(":id/requests/:ticket/answer")
  @HttpCode(200)
  async answer(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("ticket") ticket: string, @Body() body: unknown) {
    const { text } = parse(z.object({ text: z.string().trim().min(2, "Write an answer").max(1500) }), body); await this.org(id);
    const k = await this.prisma.supportTicket.findFirst({ where: { id: ticket, tenantId: id, category: "BILLING", subject: { in: Object.values(COMPANY_REQUESTS) } } }); if (!k) throw new NotFoundException("Request not found");
    await this.prisma.supportTicket.update({ where: { id: ticket }, data: { status: "RESOLVED", resolvedAt: new Date(), lastMessageAt: new Date(), consoleReadAt: new Date(), messages: { create: { authorId: u.id, fromConsole: true, body: text } } } });
    await this.audit.log(u, "platform.company_request_answered", { tenantId: id, entityType: "ticket", entityId: ticket, details: { number: k.number } });
    await this.notify.send([k.createdById], { category: "company", type: "company.answer", params: { number: k.number, text: text.slice(0, 600) }, link: "/company/notices", tenantId: id, priority: "high" });
    return { ok: true };
  }
}
