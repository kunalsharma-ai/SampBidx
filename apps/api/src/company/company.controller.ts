import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { COMPANY_FILE_KINDS, COUNTRIES, DATE_FORMATS, isSetupStep, isTimeZone, LANGUAGES, limitDef, NUMBER_FORMATS, OFFICE_KINDS, SETUP_STEPS, type SetupState } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { AllowWhenLocked, CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { storeLogo } from "../documents/logo";
import { DesignService } from "../design/design.service";
import { FilesService } from "../files/files.service";
import { NotifyService } from "../notifications/notify.service";
import { SampConnectService } from "../sampconnect/sampconnect.service";
import { paymentPdf } from "./billing-pdf";
import { CompanyService, officeLine, paymentView, type CompanySettings, type ProfileData } from "./company.service";

const country = z.string().trim().toUpperCase().refine((v) => !v || COUNTRIES.some((c) => c.code === v), "Choose a country from the list");
const phone = z.string().trim().max(40).refine((v) => !v || /^\+?[\d\s().-]{5,40}$/.test(v), "Enter a phone number");
const email = z.string().trim().toLowerCase().max(200).email("Enter a valid e-mail address").or(z.literal(""));
const website = z.string().trim().max(200).refine((v) => !v || /^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}([/?#]\S*)?$/i.test(v), "Enter a website such as example.com");
const text = (n: number) => z.string().trim().max(n);
const thisYear = new Date().getUTCFullYear();
export const profileSchema = z.object({
  name: text(160).min(2, "Enter the company name"), displayName: text(120), tagline: text(160), website, email, phone, altPhone: phone, taxId: text(60), registrationNo: text(60), country,
  industry: text(80), description: text(2000), established: z.number().int().min(1600, "Enter a year such as 1998").max(thisYear, "This year has not come yet").nullable(), companySize: text(60), employees: z.number().int().min(0).max(10_000_000).nullable(),
  contactName: text(120), contactTitle: text(120), contactEmail: email, contactPhone: phone, repName: text(120), repTitle: text(120), repEmail: email, repPhone: phone,
  social: z.array(z.object({ network: text(30).min(1), url: z.string().trim().max(300).url("Enter full web addresses for social profiles").refine((v) => /^https?:/i.test(v), "Use a web address") })).max(10),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Choose a colour").or(z.literal("")), secondary: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Choose a colour").or(z.literal("")),
}).partial().strict();
type ProfileInput = z.infer<typeof profileSchema>;
const officeSchema = z.object({
  kind: z.enum(Object.keys(OFFICE_KINDS) as [keyof typeof OFFICE_KINDS, ...(keyof typeof OFFICE_KINDS)[]]), name: text(120).min(2, "Enter a name"), address: text(400).min(3, "Enter the address"), country: country.nullable(), state: text(80).nullable(), city: text(80).nullable(), postal: text(20).nullable(), phone: phone.nullable(),
  timeZone: z.string().refine((v) => !v || isTimeZone(v), "Choose a time zone from the list").nullable(),
});
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time such as 09:00");
const DAY = z.string().regex(/^\d{4}-\d\d-\d\d$/).refine((v) => !isNaN(+new Date(v)) && new Date(v).toISOString().startsWith(v), "Not a real day");
const regionalSchema = z.object({
  country: country.refine((v) => !!v, "Choose a country"), timeZone: z.string().refine(isTimeZone, "Choose a time zone from the list"), currency: z.string().trim().length(3, "Choose a currency").toUpperCase(), dateFormat: z.enum(DATE_FORMATS), timeFormat: z.enum(["12", "24"]),
  numberFormat: z.enum(NUMBER_FORMATS.map((n) => n.key) as [string, ...string[]]), weekStart: z.number().int().min(0).max(6), dialCode: z.string().regex(/^(\+\d{1,4})?$/, "Choose a country code"), language: z.string().refine((v) => !v || LANGUAGES.some((l) => l.code === v), "Choose a language"),
  financialYearStart: z.number().int().min(1).max(12), workingDays: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one working day").transform((v) => [...new Set(v)].sort()), start: HHMM, end: HHMM, holidays: z.array(DAY).max(200).transform((v) => [...new Set(v)].sort()),
}).refine((v) => v.start < v.end, { path: ["end"], message: "Working hours must end after they start" });
export const UPLOAD_KINDS = ["documents", "sheets", "images", "archives", "other"] as const;
export const START_PAGES = ["home", "company", "bid-dashboard", "vendor-dashboard", "pm-dashboard", "bids", "analytics", "my-work"] as const;
const preferencesSchema = z.object({
  startPage: z.object({ super: z.enum(START_PAGES), admin: z.enum(START_PAGES), member: z.enum(START_PAGES) }),
  uploads: z.object({ maxMb: z.number().int().min(1).max(8, "Files can be at most 8 MB"), kinds: z.array(z.enum(UPLOAD_KINDS)).min(1, "Choose at least one kind of file") }),
  companyNotices: z.object({ email: z.boolean(), admins: z.boolean() }),
});
export const COMPANY_REQUESTS = { UPGRADE: "Plan change request", LIMIT: "Higher limit request", FEATURE: "Feature request", QUESTION: "Question about our account" } as const;

/** What changed, in the words of the form, for the history. Values stay in the log only where they are harmless. */
export function changed(before: Record<string, unknown>, after: Record<string, unknown>) {
  return Object.keys(after).filter((k) => JSON.stringify(before[k] ?? "") !== JSON.stringify(after[k] ?? ""));
}

/** Company Setup of one organisation. Everything belongs to the organisation of the signed-in person; no address takes the id of another one. */
@Controller("company")
export class CompanyController {
  constructor(private prisma: PrismaService, private audit: AuditService, private company: CompanyService, private design: DesignService, private files: FilesService, private notify: NotifyService, private sampconnect: SampConnectService) {}

  private tid = (u: AuthUser) => u.tenantId as string;
  /** Amounts, invoices and agreements are for the people who answer for the account. */
  private money = (u: AuthUser) => can(u, "company_setup", "full");

  /** The overview: everything at a glance, from the live records. */
  @RequireFeature("company_setup", "view")
  @Get()
  async overview(@CurrentUser() u: AuthUser) {
    const t = await this.company.org(this.tid(u)); const meters = await this.company.meters(t);
    const [profile, plan, people, ent, progress, files, unread] = await Promise.all([
      this.company.profile(t), this.company.plan(t, this.money(u)), this.company.people(t), this.company.entitlements(t, meters), this.company.progress(t),
      this.prisma.companyFile.count({ where: { tenantId: t.id, archivedAt: null } }), this.prisma.notification.count({ where: { userId: u.id, category: "company", readAt: null } }),
    ]);
    const states = Object.fromEntries(["included", "additional", "restricted", "disabled", "upgrade", "soon"].map((s) => [s, ent.items.filter((i) => i.state === s).length]));
    return { profile, plan: { ...plan, payments: undefined }, people, meters, features: { ...states, near: ent.items.filter((i) => i.near).length }, regional: this.company.regional(t), progress, files, unread, canEdit: can(u, "company_setup", "edit"), canConfigure: this.money(u), serverNow: new Date() };
  }

  // ------------------------------------------------------------------ profile
  @RequireFeature("company_setup", "view")
  @Get("profile")
  async profile(@CurrentUser() u: AuthUser) { return this.company.profile(await this.company.org(this.tid(u))); }

  @RequireFeature("company_setup", "edit")
  @Put("profile")
  async saveProfile(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.writeProfile(u, this.tid(u), parse(profileSchema, body)); }

  /** One company has one profile: each detail is kept where the rest of SampBidx already reads it. */
  async writeProfile(u: AuthUser, tenantId: string, b: ProfileInput) {
    const before = await this.company.profile(await this.company.org(tenantId));
    const { name, displayName, tagline, website: web, email: mail, phone: tel, taxId, country: land, contactName, contactEmail, contactPhone, social, accent, secondary, ...data } = b;
    const given = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
    const branding = given({ displayName, tagline, website: web, email: mail, phone: tel, taxId, social, accent: accent || undefined, secondary });
    const saved = await this.prisma.$transaction(async (tx) => {
      const t = await this.company.patchOrg(tx, tenantId, (x) => ({
        ...given({ name, country: land === undefined ? undefined : land || null, contactName: contactName === undefined ? undefined : contactName || null, contactEmail: contactEmail === undefined ? undefined : contactEmail || null, phone: contactPhone === undefined ? undefined : contactPhone || null, website: web === undefined ? undefined : web || null, taxId: taxId === undefined ? undefined : taxId || null }),
        ...(Object.keys(branding).length ? { branding: { ...(x.branding as object), ...branding } } : {}),
      }));
      if (Object.keys(data).length) await this.company.saveRow(tx, tenantId, "data", data satisfies ProfileData, u.id);
      return t;
    });
    const after = await this.company.profile(saved); const fields = changed(before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>).filter((k) => !["completeness", "updatedAt"].includes(k));
    if (fields.length) {
      const pick = (p: object) => Object.fromEntries(fields.map((k) => [k, (p as Record<string, unknown>)[k]]));
      await this.audit.log(u, u.isPlatform ? "platform.company_profile_updated" : "company.profile_updated", { tenantId, entityType: "tenant", entityId: tenantId, details: { fields }, before: pick(before), after: pick(after) });
      if (Object.keys(branding).some((k) => fields.includes(k))) await this.design.brandingChanged(u, tenantId, saved.branding);
      if (!u.isPlatform) await this.company.tell(saved, "company.settings_changed", { by: u.name, what: "Company profile" }, { quiet: true, superOnly: true, not: u.id, link: "/company/profile" });
    }
    return after;
  }

  /** The wide picture at the top of the company page. The logo has its own address (PUT /org/logo). */
  @RequireFeature("company_setup", "edit")
  @Put("cover")
  async cover(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const { dataBase64 } = parse(z.object({ dataBase64: z.string().min(1).max(450_000).nullable() }), body); const tenantId = this.tid(u);
    const coverUrl = dataBase64 ? await storeLogo(this.prisma, tenantId, u.id, dataBase64) : "";
    await this.prisma.$transaction((tx) => this.company.saveRow(tx, tenantId, "data", { coverUrl }, u.id));
    await this.audit.log(u, coverUrl ? "company.cover_uploaded" : "company.cover_removed", { entityType: "tenant", entityId: tenantId });
    return { coverUrl };
  }

  // ------------------------------------------------------------------ offices
  /** The registered address is also the one on quotations, unless somebody wrote a different one there. */
  private async printAddress(u: AuthUser, before: string | null) {
    const tenantId = this.tid(u); const o = await this.prisma.companyOffice.findFirst({ where: { tenantId, kind: "REGISTERED", archivedAt: null }, orderBy: { createdAt: "asc" } }); if (!o) return;
    const line = officeLine(o); let touched: unknown = null;
    await this.prisma.$transaction((tx) => this.company.patchOrg(tx, tenantId, (t) => { const b = t.branding as { address?: string }; const follows = !b.address || b.address === before || b.address === t.address; if (follows && b.address !== line) touched = { ...b, address: line }; return { address: line, ...(touched ? { branding: touched } : {}) }; }));
    if (touched) await this.design.brandingChanged(u, tenantId, touched);
  }
  private async registered(tenantId: string) { const o = await this.prisma.companyOffice.findFirst({ where: { tenantId, kind: "REGISTERED", archivedAt: null }, orderBy: { createdAt: "asc" } }); return o ? officeLine(o) : null; }
  private async onlyOne(tenantId: string, kind: string, self?: string) {
    if (kind === "REGISTERED" && (await this.prisma.companyOffice.findFirst({ where: { tenantId, kind, archivedAt: null, ...(self ? { id: { not: self } } : {}) } }))) throw new BadRequestException({ message: "There is already a registered office. Change that one, or add this as an operational office or branch.", fields: [{ path: "kind", message: "Already there" }] });
  }

  @RequireFeature("company_setup", "edit")
  @Post("offices")
  async addOffice(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(officeSchema.partial({ country: true, state: true, city: true, postal: true, phone: true, timeZone: true }), body); const tenantId = this.tid(u);
    await this.onlyOne(tenantId, b.kind); const had = await this.registered(tenantId);
    const o = await this.prisma.companyOffice.create({ data: { ...b, country: b.country || null, tenantId } });
    await this.audit.log(u, "company.office_added", { entityType: "office", entityId: o.id, after: b, details: { name: b.name, kind: b.kind } });
    if (b.kind === "REGISTERED") await this.printAddress(u, had);
    return { id: o.id };
  }
  @RequireFeature("company_setup", "edit")
  @Patch("offices/:id")
  async editOffice(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(officeSchema.partial(), body); const tenantId = this.tid(u);
    const o = await this.prisma.companyOffice.findFirst({ where: { id, tenantId, archivedAt: null } }); if (!o) throw new NotFoundException("Office not found");
    if (b.kind) await this.onlyOne(tenantId, b.kind, id); const had = await this.registered(tenantId);
    const n = await this.prisma.companyOffice.update({ where: { id }, data: { ...b, ...(b.country === "" ? { country: null } : {}) } });
    await this.audit.log(u, "company.office_updated", { entityType: "office", entityId: id, before: Object.fromEntries(Object.keys(b).map((k) => [k, (o as Record<string, unknown>)[k]])), after: b, details: { name: n.name } });
    if (n.kind === "REGISTERED") await this.printAddress(u, had);
    return { id };
  }
  @RequireFeature("company_setup", "edit")
  @Post("offices/:id/remove")
  @HttpCode(200)
  async removeOffice(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const n = await this.prisma.companyOffice.updateMany({ where: { id, tenantId: this.tid(u), archivedAt: null }, data: { archivedAt: new Date() } }); if (!n.count) throw new NotFoundException("Office not found");
    await this.audit.log(u, "company.office_removed", { entityType: "office", entityId: id }); return { ok: true };
  }

  // ------------------------------------------------------------------ papers of the company
  @RequireFeature("company_setup", "view")
  @Get("files")
  async papers(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.companyFile.findMany({ where: { tenantId: this.tid(u), archivedAt: null }, orderBy: { createdAt: "desc" } });
    const [meta, names] = await Promise.all([this.files.meta(rows.map((r) => r.attachmentId)), this.design.names(rows.map((r) => r.uploadedById))]);
    return rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, note: r.note, expiresAt: r.expiresAt, createdAt: r.createdAt, by: names[r.uploadedById] ?? null, file: meta.find((m) => m.id === r.attachmentId) ?? null }));
  }
  @RequireFeature("company_setup", "edit")
  @Post("files")
  async addPaper(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(COMPANY_FILE_KINDS), title: text(160).min(2, "Enter a title"), note: text(500).optional(), expiresAt: z.coerce.date().nullable().optional(), name: z.string().min(1).max(200), mime: z.string().max(120), dataBase64: z.string().min(1, "Choose a file") }), body);
    const f = await this.files.store(u, "company_file", b);
    const r = await this.prisma.companyFile.create({ data: { tenantId: this.tid(u), attachmentId: f.id, kind: b.kind, title: b.title, note: b.note || null, expiresAt: b.expiresAt ?? null, uploadedById: u.id } });
    await this.audit.log(u, "company.file_added", { entityType: "company_file", entityId: r.id, details: { title: b.title, kind: b.kind, file: f.name } });
    return { id: r.id };
  }
  @RequireFeature("company_setup", "edit")
  @Post("files/:id/remove")
  @HttpCode(200)
  async removePaper(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.prisma.companyFile.findFirst({ where: { id, tenantId: this.tid(u), archivedAt: null } }); if (!r) throw new NotFoundException("File not found");
    // The file itself goes, so that its room is free again; what it was stays in the history.
    await this.prisma.$transaction([this.prisma.companyFile.delete({ where: { id } }), this.prisma.attachment.deleteMany({ where: { id: r.attachmentId, tenantId: r.tenantId } })]);
    await this.audit.log(u, "company.file_removed", { entityType: "company_file", entityId: id, details: { title: r.title, kind: r.kind } }); return { ok: true };
  }

  // ------------------------------------------------------------------ plan, features, usage, people
  @AllowWhenLocked()
  @RequireFeature("company_setup", "view")
  @Get("plan")
  async plan(@CurrentUser() u: AuthUser) {
    const t = await this.company.org(this.tid(u));
    const open = await this.prisma.supportTicket.findMany({ where: { tenantId: t.id, category: "BILLING", subject: { in: Object.values(COMPANY_REQUESTS) }, status: { notIn: ["RESOLVED", "CLOSED"] } }, orderBy: { createdAt: "desc" }, select: { id: true, number: true, subject: true, createdAt: true } });
    return { ...(await this.company.plan(t, this.money(u))), money: this.money(u), requests: open, serverNow: new Date() };
  }
  @AllowWhenLocked()
  @RequireFeature("company_setup", "full")
  @Get("payments/:id/:paper")
  async paper(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("paper") paper: string, @Res() res: Response) {
    const p = await this.prisma.subscriptionPayment.findFirst({ where: { id, tenantId: this.tid(u) } }); if (!p) throw new NotFoundException("Payment not found");
    await sendPaymentPdf(this.prisma, p, paper, res);
  }
  @RequireFeature("company_setup", "view")
  @Get("features")
  async features(@CurrentUser() u: AuthUser) { return this.company.entitlements(await this.company.org(this.tid(u))); }
  @RequireFeature("company_setup", "view")
  @Get("usage")
  async usage(@CurrentUser() u: AuthUser) { const t = await this.company.org(this.tid(u)); return { meters: await this.company.meters(t), trend: await this.company.usageTrend(t.id), thresholds: await this.company.thresholds() }; }
  @RequireFeature("company_setup", "view")
  @Get("people")
  async people(@CurrentUser() u: AuthUser) { return this.company.people(await this.company.org(this.tid(u))); }

  // ------------------------------------------------------------------ regional settings and preferences
  @RequireFeature("company_setup", "view")
  @Get("regional")
  async regional(@CurrentUser() u: AuthUser) { return this.company.regional(await this.company.org(this.tid(u))); }

  @RequireFeature("company_setup", "full")
  @Put("regional")
  async saveRegional(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(regionalSchema, body); const tenantId = this.tid(u); const old = await this.company.org(tenantId); const before = this.company.regional(old);
    const hour = (v: string, up: boolean) => Number(v.slice(0, 2)) + (up && v.slice(3) !== "00" ? 1 : 0);
    const t = await this.prisma.$transaction(async (tx) => {
      const n = await this.company.patchOrg(tx, tenantId, (x) => {
        const s = x.settings as CompanySettings;
        // Money already written keeps its currency; only new bids start with this one. Moments stay in UTC, only their display changes.
        return { country: b.country, settings: { ...s, defaultCurrency: b.currency, financialYearStart: b.financialYearStart, regional: { country: b.country, dateFormat: b.dateFormat, timeFormat: b.timeFormat, numberFormat: b.numberFormat, weekStart: b.weekStart, dialCode: b.dialCode, language: b.language, savedAt: new Date().toISOString() },
          scheduling: { weekendRule: "next_working_day", ...(s.scheduling ?? {}), timezone: b.timeZone, workingDays: b.workingDays, startHour: hour(b.start, false), endHour: Math.min(24, hour(b.end, true)), holidays: b.holidays },
          tat: { ...(s.tat ?? {}), timezone: b.timeZone, workingDays: b.workingDays, start: b.start, end: b.end, holidays: b.holidays } } as object };
      });
      // The design calendar follows, unless it was set to a different zone on purpose.
      const d = await tx.designSettings.findUnique({ where: { tenantId } }); const all = (d?.data ?? {}) as { seasonal?: { timezone?: string } }; const season = all.seasonal ?? {};
      if (d && (season.timezone ?? "UTC") === (before.timeZone || "UTC")) await tx.designSettings.update({ where: { tenantId }, data: { data: { ...all, seasonal: { ...season, timezone: b.timeZone } } as object } });
      return n;
    });
    const after = this.company.regional(t); const fields = changed(before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>).filter((k) => k !== "configured");
    if (fields.length || !before.configured) { await this.audit.log(u, "company.regional_updated", { entityType: "tenant", entityId: tenantId, details: { fields }, before, after }); await this.company.tell(t, "company.settings_changed", { by: u.name, what: "Regional settings" }, { quiet: true, superOnly: true, not: u.id, link: "/company/regional" }); }
    return after;
  }

  private prefs(settings: unknown) {
    const s = settings as CompanySettings;
    return { startPage: { super: s.startPage?.super ?? "home", admin: s.startPage?.admin ?? "home", member: s.startPage?.member ?? "home" }, uploads: { maxMb: s.uploads?.maxMb ?? 8, kinds: s.uploads?.kinds ?? [...UPLOAD_KINDS] }, companyNotices: { email: s.companyNotices?.email ?? true, admins: s.companyNotices?.admins ?? false } };
  }
  /** The choices made here, and the present values of settings that have their own page. */
  @RequireFeature("company_setup", "view")
  @Get("preferences")
  async preferences(@CurrentUser() u: AuthUser) {
    const t = await this.company.org(this.tid(u)); const s = t.settings as CompanySettings & { archive?: { retentionDays?: number }; minMarginPercent?: number; maxDiscountPercent?: number; quoteValidityDays?: number }; const b = t.branding as { displayName?: string; accent?: string; secondary?: string };
    const [design, mail] = await Promise.all([this.design.settings(t.id), this.prisma.smtpConfig.count({ where: { tenantId: t.id, active: true, status: "CONNECTED" } })]);
    return { ...this.prefs(s), now: { displayName: b.displayName || t.name, accent: b.accent ?? null, secondary: b.secondary ?? null, theme: design.theme.org, retentionDays: s.archive?.retentionDays ?? null, quoteValidityDays: s.quoteValidityDays ?? null, minMarginPercent: s.minMarginPercent ?? null, maxDiscountPercent: s.maxDiscountPercent ?? null, mailbox: mail > 0 } };
  }
  @RequireFeature("company_setup", "full")
  @Put("preferences")
  async savePreferences(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(preferencesSchema, body); const tenantId = this.tid(u); const before = this.prefs((await this.company.org(tenantId)).settings);
    const t = await this.prisma.$transaction((tx) => this.company.patchOrg(tx, tenantId, (x) => ({ settings: { ...(x.settings as object), ...b } as object })));
    const fields = changed(before, b);
    if (fields.length) { await this.audit.log(u, "company.preferences_updated", { entityType: "tenant", entityId: tenantId, details: { fields }, before, after: b }); await this.company.tell(t, "company.settings_changed", { by: u.name, what: "Workspace preferences" }, { quiet: true, superOnly: true, not: u.id, link: "/company/preferences" }); }
    return this.prefs(t.settings);
  }

  // ------------------------------------------------------------------ setup
  @RequireFeature("company_setup", "view")
  @Get("setup")
  async setup(@CurrentUser() u: AuthUser) { return this.company.progress(await this.company.org(this.tid(u))); }
  /** Confirms a step, remembers where to continue, hides the reminder or finishes. */
  @RequireFeature("company_setup", "full")
  @Put("setup")
  async saveSetup(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ confirm: z.string().refine(isSetupStep, "Unknown step").optional(), current: z.string().refine(isSetupStep, "Unknown step").optional(), hidden: z.boolean().optional(), finish: z.boolean().optional() }), body); const tenantId = this.tid(u); const t = await this.company.org(tenantId);
    if (b.finish) {
      const p = await this.company.progress(t); const gap = p.steps.find((x) => x.key !== "review" && x.missing.length);
      if (gap) throw new BadRequestException({ message: `Something is still missing in ${SETUP_STEPS.find((x) => x.key === gap.key)!.label}: ${gap.missing.join(", ")}`, step: gap.key });
    }
    const now = new Date().toISOString(); const { setup } = await this.company.row(tenantId); const first = b.finish && !setup.finishedAt;
    const all = b.finish ? Object.fromEntries(SETUP_STEPS.map((x) => [x.key, setup.confirmed?.[x.key] ?? now])) : b.confirm ? { [b.confirm]: now } : {};
    await this.prisma.$transaction((tx) => this.company.saveRow(tx, tenantId, "setup", { confirmed: { ...setup.confirmed, ...all }, ...(b.current ? { current: b.current } : {}), ...(b.hidden !== undefined ? { hidden: b.hidden } : {}), ...(first ? { finishedAt: now, finishedBy: u.id } : {}) } as SetupState, u.id));
    if (first) await this.audit.log(u, "company.setup_finished", { entityType: "tenant", entityId: tenantId });
    return this.company.progress(t);
  }

  // ------------------------------------------------------------------ notices, history, contact
  /** The person's own notices about the company account. */
  @AllowWhenLocked()
  @RequireFeature("company_setup", "view")
  @Get("notices")
  async notices(@CurrentUser() u: AuthUser, @Query("kind") kind?: string) {
    const kinds: Record<string, string[]> = { plan: ["company.plan_changed", "company.status_changed", "subscription.notice"], features: ["company.features_added", "company.features_removed"], limits: ["company.usage", "company.limit_reached", "company.limits_changed"], payments: ["company.payment_due", "company.payment_paid", "company.payment_changed"], settings: ["company.settings_changed"], answers: ["company.answer"] };
    const where = { userId: u.id, type: { in: kinds[kind ?? ""] ?? Object.values(kinds).flat() } };
    const [items, groups] = await Promise.all([this.prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, type: true, params: true, link: true, priority: true, readAt: true, createdAt: true } }), this.prisma.notification.groupBy({ by: ["type"], where: { userId: u.id, readAt: null, type: { in: Object.values(kinds).flat() } }, _count: true })]);
    return { items, unread: Object.fromEntries(Object.entries(kinds).map(([k, types]) => [k, groups.filter((g) => types.includes(g.type)).reduce((n, g) => n + g._count, 0)])) };
  }
  /** Who changed what on the company account. Steps of the SampBidx team appear without their internal notes. */
  @RequireFeature("company_setup", "full")
  @Get("history")
  async history(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u);
    const rows = await this.prisma.auditLog.findMany({ where: { tenantId, OR: [{ action: { startsWith: "company." } }, { action: { startsWith: "organisation." } }, { action: { startsWith: "platform.client_" } }, { action: { startsWith: "platform.company_" } }, { action: { startsWith: "platform.subscription_" } }] }, orderBy: { at: "desc" }, take: 200 });
    return rows.map((r) => { const ours = r.action.startsWith("platform."); const d = r.details as { fields?: unknown; name?: unknown; title?: unknown; number?: unknown }; return { id: r.id.toString(), at: r.at, action: r.action, by: ours ? null : r.actorName ?? r.actorEmail, team: ours, fields: Array.isArray(d.fields) ? d.fields : [], about: [d.name, d.title, d.number].find((x) => typeof x === "string") ?? null }; });
  }
  /** Writes to the SampBidx team. The request is a ticket there and shows as open here until it is answered. */
  @AllowWhenLocked()
  @RequireFeature("company_setup", "view")
  @Post("request")
  @HttpCode(200)
  async ask(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    if (!this.money(u)) throw new ForbiddenException("Only people who look after the company account can write to the SampBidx team here. Ask your Super Admin.");
    const b = parse(z.object({ kind: z.enum(Object.keys(COMPANY_REQUESTS) as [keyof typeof COMPANY_REQUESTS, ...(keyof typeof COMPANY_REQUESTS)[]]), text: text(1500).min(3, "Write what you need"), about: z.string().max(80).optional() }), body); const t = await this.company.org(this.tid(u)); const subject = COMPANY_REQUESTS[b.kind];
    const about = b.kind === "LIMIT" ? limitDef(b.about ?? "")?.label : b.kind === "UPGRADE" ? (await this.prisma.plan.findFirst({ where: { id: b.about ?? "", status: "ACTIVE", OR: [{ listed: true, forTenantId: null }, { forTenantId: t.id }] } }))?.name : b.kind === "FEATURE" ? (await this.prisma.feature.findUnique({ where: { key: b.about ?? "" } }))?.name : undefined;
    const message = `${about ? `${about}: ` : ""}${b.text}`; const lastDay = new Date(Date.now() - 86400_000);
    if ((await this.prisma.supportTicket.count({ where: { tenantId: t.id, category: "BILLING", createdAt: { gt: lastDay } } })) >= 20) throw new BadRequestException("Many requests were sent today. Please wait for an answer first.");
    const k = await this.prisma.supportTicket.create({ data: { tenantId: t.id, subject, category: "BILLING", priority: b.kind === "QUESTION" ? "NORMAL" : "HIGH", createdById: u.id, tenantReadAt: new Date(), messages: { create: { authorId: u.id, fromConsole: false, body: message } } } });
    await this.audit.log(u, "company.request_sent", { entityType: "ticket", entityId: k.id, details: { number: k.number, subject, about } });
    const team = await this.prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE" }, select: { id: true } });
    await this.notify.send(team.map((c) => c.id), { category: "support_message", type: "support.request", params: { number: k.number, tenant: t.name, subject }, link: `/console/clients/${t.id}`, tenantId: null, priority: "high" });
    this.sampconnect.sayInSupport(t.id, u.id, k.id, message);
    return { id: k.id, number: k.number };
  }
}

export async function sendPaymentPdf(prisma: PrismaService, p: Awaited<ReturnType<PrismaService["subscriptionPayment"]["findUniqueOrThrow"]>>, paper: string, res: Response) {
  if (paper !== "invoice" && paper !== "receipt") throw new NotFoundException("Paper not found");
  if (paper === "receipt" && p.status !== "PAID" && p.status !== "REFUNDED") throw new BadRequestException("There is a receipt once the payment has arrived");
  const s = await prisma.systemState.findUnique({ where: { id: 1 } });
  const data = await paymentPdf(paper, paymentView(p), p.billTo as Record<string, string>, { ...((s?.settings as { seller?: Record<string, string> } | null)?.seller ?? {}), email: (s?.settings as { supportEmail?: string } | null)?.supportEmail ?? "" });
  res.setHeader("Content-Type", "application/pdf"); res.setHeader("Content-Disposition", `attachment; filename="${paper}-${p.number}.pdf"`); res.send(data);
}
