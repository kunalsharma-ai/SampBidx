import { BadRequestException, Body, Controller, ForbiddenException, Get, Headers, HttpCode, HttpException, NotFoundException, Param, Post, Put, Query, Req } from "@nestjs/common";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { Request } from "express";
import { BIG_LISTS, PLACE_LISTS, CLIENT_DOCS, CLIENT_FORM, VENDOR_DOCS, VENDOR_FORM, maskValue, onboardingFields, onboardingForm, onboardingDocs, sortMaster, type OnboardingKind } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, SuperOnly } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { decryptSecret, encryptSecret } from "../common/crypto";
import { MasterService } from "../master/master";
import { searchPlaces, type PlaceList } from "../master/places";
import { FilesService } from "../files/files.service";
import { featureFor, HubService, message } from "./hub.service";
import { OnboardingService } from "./onboarding.service";

const kindSchema = z.enum(["CLIENT", "VENDOR"]);
const docsSchema = z.record(z.string(), z.array(z.string()).max(5)).optional();
const definition = (kind: OnboardingKind) => ({ kind, sections: onboardingForm(kind), documents: onboardingDocs(kind) });

/** SampBidX's own onboarding forms: the internal form with drafts, the shareable link and its signed API. Submitted records are handled by HubController. */
@Controller("onboarding")
export class OnboardingController {
  constructor(private prisma: PrismaService, private audit: AuditService, private files: FilesService, private svc: OnboardingService, private hub: HubService) {}

  private need(u: AuthUser, kind: OnboardingKind, level: "view" | "edit" | "full") {
    if (u.isPlatform) throw new ForbiddenException("Console accounts cannot open client business data");
    if (!can(u, featureFor(kind), level)) throw new ForbiddenException("Your workspace does not have this level of access to onboarding");
  }

  private async find(u: AuthUser, id: string) {
    const s = await this.prisma.onboardingSubmission.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!s) throw new NotFoundException("Record not found");
    return this.hub.find(u, s.kind as OnboardingKind, id);
  }

  @Get("definitions")
  defs() {
    return { CLIENT: definition("CLIENT"), VENDOR: definition("VENDOR") };
  }

  @Get("submissions/:id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("reveal") reveal?: string) {
    const s = await this.find(u, id);
    const kind = s.kind as OnboardingKind;
    this.need(u, kind, "view");
    const full = can(u, featureFor(kind), "full");
    let sensitive: Record<string, string> = {};
    if (s.sensitiveEnc) {
      const plain = JSON.parse(decryptSecret(s.sensitiveEnc)) as Record<string, string>;
      if (reveal === "1") {
        if (!full) throw new ForbiddenException("Only people with full onboarding access can see bank and tax details");
        sensitive = plain;
        await this.audit.log(u, "onboarding.sensitive_viewed", { entityType: "OnboardingSubmission", entityId: id, details: { fields: Object.keys(plain) } });
      } else sensitive = Object.fromEntries(Object.entries(plain).map(([k, v]) => [k, maskValue(v)]));
    }
    const { _taxHashes, _documents, ...open } = s.data as Record<string, unknown>;
    const docs = (_documents ?? {}) as Record<string, string[]>;
    const meta = new Map((await this.files.meta(s.attachmentIds)).map((f) => [f.id, f]));
    const dupCompany = s.duplicateOfCompanyId ? await this.prisma.company.findUnique({ where: { id: s.duplicateOfCompanyId }, select: { id: true, code: true, name: true } }) : null;
    const company = s.companyId ? await this.prisma.company.findUnique({ where: { id: s.companyId }, select: { id: true, code: true, name: true } }) : null;
    return {
      id: s.id, ref: s.ref, kind, name: s.name, status: s.status, source: s.source, submittedAt: s.submittedAt, createdAt: s.createdAt, data: open, sensitive, sensitiveRevealed: reveal === "1" && full, canReveal: full, canEdit: s.status === "DRAFT" && can(u, featureFor(kind), "edit"),
      documents: Object.fromEntries(Object.entries(docs).map(([k, ids]) => [k, ids.map((i) => meta.get(i)).filter(Boolean)])),
      duplicate: dupCompany, company, definition: definition(kind),
    };
  }

  @Post("submissions")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: kindSchema, data: z.record(z.string(), z.unknown()), documents: docsSchema, submit: z.boolean().default(false) }), body);
    this.need(u, b.kind, "edit");
    await this.files.ownIds(u, "onboarding", Object.values(b.documents ?? {}).flat());
    const r = await this.svc.create(u.tenantId as string, b.kind, { data: b.data, documents: b.documents, submit: b.submit, source: "INTERNAL", createdById: u.id, assigneeId: u.level === "member" ? u.id : null });
    await this.audit.log(u, b.submit ? "onboarding.submitted" : "onboarding.draft_saved", { entityType: "OnboardingSubmission", entityId: r.submission.id, details: { kind: b.kind, ref: r.submission.ref } });
    return { id: r.submission.id, ref: r.submission.ref, status: r.submission.status, duplicates: r.duplicates };
  }

  /** Drafts only. Submitted records are edited in the Onboarding Hub. */
  @Put("submissions/:id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ data: z.record(z.string(), z.unknown()), documents: docsSchema, submit: z.boolean().default(false) }), body);
    const s = await this.find(u, id);
    this.need(u, s.kind as OnboardingKind, "edit");
    if (s.status !== "DRAFT") throw new BadRequestException("This record was already submitted. Edit it in the Onboarding Hub.");
    await this.files.ownIds(u, "onboarding", Object.values(b.documents ?? {}).flat().filter((x) => !s.attachmentIds.includes(x)));
    // Masked values (••••1234) mean "unchanged": merge with what is stored
    const stored = s.sensitiveEnc ? (JSON.parse(decryptSecret(s.sensitiveEnc)) as Record<string, string>) : {};
    const data = { ...b.data };
    for (const [k, v] of Object.entries(stored)) if (data[k] === undefined || String(data[k]).includes("•")) data[k] = v;
    const r = await this.svc.update(s, data, b.documents ?? (s.data as { _documents?: Record<string, string[]> })._documents, b.submit, u.id);
    await this.audit.log(u, b.submit ? "onboarding.submitted" : "onboarding.draft_saved", { entityType: "OnboardingSubmission", entityId: id });
    return { id, ref: r.submission.ref, status: r.submission.status, duplicates: r.duplicates };
  }

  // ----- Shareable link and API intake configuration (Super Admin only)
  @SuperOnly()
  @Get("forms")
  async forms(@CurrentUser() u: AuthUser) {
    const out = [];
    for (const kind of ["CLIENT", "VENDOR"] as const) {
      if (!can(u, featureFor(kind), "view")) continue;
      const f = await this.form(u.tenantId as string, kind);
      const base = process.env.WEB_ORIGIN ?? "http://localhost:3000";
      out.push({ kind, enabled: f.enabled, url: `${base}/f/${f.token}`, embed: `<iframe src="${base}/f/${f.token}?embed=1" width="100%" height="900" style="border:0" title="${kind === "CLIENT" ? "Client" : "Vendor"} onboarding"></iframe>`, apiUrl: `${process.env.PUBLIC_API_URL ?? `${base}/api`}/public/onboarding/${f.token}/api`, hasSecret: !!f.secretEnc, mapping: f.mapping });
    }
    return out;
  }

  private async form(tenantId: string, kind: OnboardingKind) {
    return (await this.prisma.onboardingForm.findUnique({ where: { tenantId_kind: { tenantId, kind } } })) ?? this.prisma.onboardingForm.create({ data: { tenantId, kind, token: randomBytes(18).toString("base64url") } });
  }

  @SuperOnly()
  @Put("forms/:kind")
  async setForm(@CurrentUser() u: AuthUser, @Param("kind") k: string, @Body() body: unknown) {
    const kind = parse(kindSchema, k);
    this.need(u, kind, "full");
    const b = parse(z.object({ enabled: z.boolean(), mapping: z.record(z.string().max(100), z.string().max(60)).default({}) }), body);
    const valid = new Set(onboardingForm(kind).flatMap((s) => s.fields.map((f) => f.key)));
    const bad = Object.values(b.mapping).find((v) => !valid.has(v));
    if (bad) throw new BadRequestException(`Unknown SampBidX field "${bad}" in the mapping`);
    const f = await this.form(u.tenantId as string, kind);
    await this.prisma.onboardingForm.update({ where: { id: f.id }, data: { enabled: b.enabled, mapping: b.mapping } });
    await this.audit.log(u, "onboarding.form_updated", { entityType: "OnboardingForm", entityId: f.id, details: { kind, enabled: b.enabled, mappedFields: Object.keys(b.mapping).length } });
    return this.forms(u);
  }

  @SuperOnly()
  @Post("forms/:kind/rotate-link")
  async rotate(@CurrentUser() u: AuthUser, @Param("kind") k: string) {
    const kind = parse(kindSchema, k);
    this.need(u, kind, "full");
    const f = await this.form(u.tenantId as string, kind);
    await this.prisma.onboardingForm.update({ where: { id: f.id }, data: { token: randomBytes(18).toString("base64url") } });
    await this.audit.log(u, "onboarding.link_rotated", { entityType: "OnboardingForm", entityId: f.id, details: { kind } });
    return this.forms(u);
  }

  @SuperOnly()
  @Post("forms/:kind/secret")
  async secret(@CurrentUser() u: AuthUser, @Param("kind") k: string) {
    const kind = parse(kindSchema, k);
    this.need(u, kind, "full");
    const f = await this.form(u.tenantId as string, kind);
    const secret = `obsec_${randomBytes(24).toString("base64url")}`;
    await this.prisma.onboardingForm.update({ where: { id: f.id }, data: { secretEnc: encryptSecret(secret) } });
    await this.audit.log(u, "onboarding.api_secret_rotated", { entityType: "OnboardingForm", entityId: f.id, details: { kind } });
    return { secret };
  }

}

/** Public onboarding: the shareable link (with file uploads) and the signed API/webhook intake. */
@Public()
@Controller("public/onboarding")
export class PublicOnboardingController {
  constructor(private prisma: PrismaService, private files: FilesService, private svc: OnboardingService, private hub: HubService, private master: MasterService) {}

  private async form(token: string) {
    const f = await this.prisma.onboardingForm.findUnique({ where: { token } });
    if (!f || !f.enabled) throw new NotFoundException("This form is not available");
    const t = await this.prisma.tenant.findUnique({ where: { id: f.tenantId }, include: { plan: true } });
    if (!t || !["ACTIVE", "TRIAL"].includes(t.status)) throw new NotFoundException("This form is not available");
    const feats = new Set([...(t.plan?.features ?? []), ...t.extraFeatures].filter((x) => !t.removedFeatures.includes(x)));
    const feat = await this.prisma.feature.findUnique({ where: { key: featureFor(f.kind as OnboardingKind) } });
    if (!feat || !feat.enabled || feat.deletedAt || feat.locked || !feats.has(feat.key)) throw new NotFoundException("This form is not available");
    return { f, t };
  }

  @Get(":token")
  async get(@Param("token") token: string) {
    const { f, t } = await this.form(token);
    const br = t.branding as { displayName?: string; logoUrl?: string; accent?: string };
    return { organisation: br.displayName || t.name, logoUrl: br.logoUrl ?? null, accent: br.accent ?? null, ...definition(f.kind as OnboardingKind) };
  }

  /** Choices for the dropdowns of this form. Only general entries: what the organisation added itself or took from its records stays inside. */
  @Get(":token/lists/:list")
  async list(@Param("token") token: string, @Param("list") list: string, @Query("q") q?: string, @Query("department") department?: string, @Query("country") country?: string, @Query("state") state?: string) {
    const { f } = await this.form(token);
    if (!onboardingFields(f.kind as OnboardingKind).some((x) => x.list === list || x.also === list)) throw new NotFoundException("Unknown list");
    if (PLACE_LISTS.includes(list)) {
      const r = await searchPlaces(this.prisma, f.tenantId, list as PlaceList, { q: String(q ?? ""), country: String(country ?? "").slice(0, 2), state: String(state ?? "").slice(0, 200), shared: true });
      return { items: r.rows.map((x) => ({ value: x.value, fits: x.fits, data: { country: x.country, state: x.state, timeZone: x.timeZone } })) };
    }
    if (!BIG_LISTS.includes(list)) return { items: sortMaster(list, await this.master.rows(f.tenantId, { list, active: true, origin: { in: ["DEFAULT", "PREDEFINED"] } })).map((r) => ({ value: r.value, ...(list === "timeZones" ? { data: r.data } : {}) })) };
    const r = await this.master.search(f.tenantId, list, { q: String(q ?? ""), department: String(department ?? "").slice(0, 200), shared: true });
    return { items: r.rows.map((x) => ({ value: x.value, aka: (x.data as { aka?: string }).aka, fits: x.fits })) };
  }

  @Post(":token/files")
  async upload(@Param("token") token: string, @Body() body: unknown) {
    const { f } = await this.form(token);
    const b = parse(z.object({ name: z.string().min(1).max(200), mime: z.string().max(120), dataBase64: z.string().min(1) }), body);
    const recent = await this.prisma.attachment.count({ where: { ownerId: `public:${f.id}`, createdAt: { gte: new Date(Date.now() - 3600_000) } } });
    if (recent > 200) throw new BadRequestException("Too many uploads. Please try again later.");
    return this.files.store({ id: `public:${f.id}`, tenantId: f.tenantId }, "onboarding", b, f.tenantId);
  }

  @Post(":token")
  @HttpCode(201)
  async submit(@Param("token") token: string, @Body() body: unknown) {
    const { f } = await this.form(token);
    const b = parse(z.object({ data: z.record(z.string(), z.unknown()), documents: docsSchema, website: z.string().max(0).optional() }), body);
    const ids = Object.values(b.documents ?? {}).flat();
    if (ids.length) {
      const owned = await this.prisma.attachment.count({ where: { id: { in: ids }, ownerId: `public:${f.id}`, tenantId: f.tenantId, scope: "onboarding" } });
      if (owned !== new Set(ids).size) throw new BadRequestException("One or more documents were not found. Upload them again.");
    }
    const r = await this.svc.create(f.tenantId, f.kind as OnboardingKind, { data: b.data, documents: b.documents, submit: true, source: "LINK" });
    return { ref: r.submission.ref, status: r.submission.status };
  }

  /**
   * API / webhook intake. Same signing scheme as integration webhooks:
   * X-Samp-Timestamp, X-Samp-Signature: sha256=HMAC(secret, "<timestamp>.<raw body>"). Field names are mapped first.
   */
  @Post(":token/api")
  @HttpCode(201)
  async api(@Param("token") token: string, @Req() req: Request & { rawBody?: Buffer }, @Headers() h: Record<string, string>) {
    const { f } = await this.form(token);
    const log = async (state: string, httpStatus: number, o: { error?: string; submissionId?: string }) => { await this.hub.createDelivery(f, "api", null, { state, httpStatus, bytes: raw.length, attempts: 1, ...o, error: o.error?.slice(0, 500) }); };
    if (!f.secretEnc) throw new ForbiddenException("API intake is not set up for this form");
    const ts = Number(h["x-samp-timestamp"]);
    const sig = String(h["x-samp-signature"] ?? "").replace(/^sha256=/, "");
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const expected = createHmac("sha256", decryptSecret(f.secretEnc)).update(`${ts}.`).update(raw).digest("hex");
    if (!ts || Math.abs(Date.now() / 1000 - ts) > 300 || sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      await log("REJECTED", 403, { error: "The signature or timestamp is wrong" });
      throw new ForbiddenException("Invalid signature");
    }
    const input = (req.body ?? {}) as Record<string, unknown>;
    const mapping = f.mapping as Record<string, string>;
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries((input.data as Record<string, unknown>) ?? input)) data[mapping[k] ?? k] = v;
    try {
      const r = await this.svc.create(f.tenantId, f.kind as OnboardingKind, { data, submit: true, source: "API" });
      await log("STORED", 201, { submissionId: r.submission.id });
      return { ref: r.submission.ref, status: r.submission.status, possibleDuplicate: r.duplicates.companies.length > 0 };
    } catch (e) {
      const fields = ((e as { getResponse?: () => { fields?: { message: string }[] } }).getResponse?.()?.fields ?? []).map((x) => x.message).join("; ");
      await log("REJECTED", e instanceof HttpException ? e.getStatus() : 500, { error: `${message(e)}${fields ? `: ${fields}` : ""}` });
      throw e;
    }
  }
}

export const ONBOARDING_DEFS = { CLIENT_FORM, VENDOR_FORM, CLIENT_DOCS, VENDOR_DOCS };
