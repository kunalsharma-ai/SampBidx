import { BadRequestException, Body, Controller, ForbiddenException, Get, Headers, HttpCode, NotFoundException, Param, Post, Put, Query, Req } from "@nestjs/common";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { Request } from "express";
import { CLIENT_DOCS, CLIENT_FORM, VENDOR_DOCS, VENDOR_FORM, maskValue, onboardingForm, onboardingDocs, type OnboardingKind } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, SuperOnly } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { decryptSecret, encryptSecret } from "../common/crypto";
import { nextRef } from "../common/counters";
import { FilesService } from "../files/files.service";
import { NotifyService } from "../notifications/notify.service";
import { featureFor, OnboardingService } from "./onboarding.service";

const kindSchema = z.enum(["CLIENT", "VENDOR"]);
const docsSchema = z.record(z.string(), z.array(z.string()).max(5)).optional();
const definition = (kind: OnboardingKind) => ({ kind, sections: onboardingForm(kind), documents: onboardingDocs(kind) });

/** Onboarding > New Client, New Vendor and Onboarding Records. */
@Controller("onboarding")
export class OnboardingController {
  constructor(private prisma: PrismaService, private audit: AuditService, private files: FilesService, private svc: OnboardingService, private notify: NotifyService) {}

  private need(u: AuthUser, kind: OnboardingKind, level: "view" | "edit" | "full") {
    if (u.isPlatform) throw new ForbiddenException("Console accounts cannot open client business data");
    if (!can(u, featureFor(kind), level)) throw new ForbiddenException("Your workspace does not have this level of access to onboarding");
  }

  @Get("definitions")
  defs() {
    return { CLIENT: definition("CLIENT"), VENDOR: definition("VENDOR") };
  }

  @Get("submissions")
  async list(@CurrentUser() u: AuthUser, @Query("kind") kind?: string, @Query("status") status?: string, @Query("q") q?: string) {
    const kinds = (["CLIENT", "VENDOR"] as const).filter((k) => (!kind || kind === k) && can(u, featureFor(k), "view"));
    if (!kinds.length) throw new ForbiddenException("Your workspace does not have access to onboarding");
    const rows = await this.prisma.onboardingSubmission.findMany({
      where: { tenantId: u.tenantId as string, kind: { in: kinds }, ...(status ? { status } : {}), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { ref: { contains: q, mode: "insensitive" } }] } : {}) },
      orderBy: { updatedAt: "desc" }, take: 300,
      select: { id: true, ref: true, kind: true, name: true, status: true, source: true, duplicateOfCompanyId: true, companyId: true, submittedAt: true, reviewedAt: true, createdAt: true, updatedAt: true, data: true },
    });
    const counts = await this.prisma.onboardingSubmission.groupBy({ by: ["kind", "status"], where: { tenantId: u.tenantId as string, kind: { in: kinds } }, _count: true });
    return {
      items: rows.map(({ data, ...r }) => ({ ...r, contact: (data as Record<string, string>).contactName ?? null, email: (data as Record<string, string>).officialEmail ?? null, country: (data as Record<string, string>).country ?? null })),
      counts: counts.map((c) => ({ kind: c.kind, status: c.status, count: c._count })),
    };
  }

  @Get("submissions/:id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("reveal") reveal?: string) {
    const s = await this.prisma.onboardingSubmission.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!s) throw new NotFoundException("Record not found");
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
      ...s, sensitiveEnc: undefined, data: open, sensitive, sensitiveRevealed: reveal === "1" && full, canReveal: full, canReview: full, canEdit: can(u, featureFor(kind), s.status === "DRAFT" ? "edit" : "full"),
      documents: Object.fromEntries(Object.entries(docs).map(([k, ids]) => [k, ids.map((i) => meta.get(i)).filter(Boolean)])),
      duplicate: dupCompany, company, definition: definition(kind),
    };
  }

  @Post("submissions")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: kindSchema, data: z.record(z.string(), z.unknown()), documents: docsSchema, submit: z.boolean().default(false) }), body);
    this.need(u, b.kind, "edit");
    await this.files.ownIds(u, "onboarding", Object.values(b.documents ?? {}).flat());
    const r = await this.svc.create(u.tenantId as string, b.kind, { data: b.data, documents: b.documents, submit: b.submit, source: "INTERNAL", createdById: u.id });
    await this.audit.log(u, b.submit ? "onboarding.submitted" : "onboarding.draft_saved", { entityType: "OnboardingSubmission", entityId: r.submission.id, details: { kind: b.kind, ref: r.submission.ref } });
    return { id: r.submission.id, ref: r.submission.ref, status: r.submission.status, duplicates: r.duplicates };
  }

  /** Drafts can be edited with edit access; submitted records need full access. Approved records are locked. */
  @Put("submissions/:id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ data: z.record(z.string(), z.unknown()), documents: docsSchema, submit: z.boolean().default(false), keepSensitive: z.boolean().default(true) }), body);
    const s = await this.prisma.onboardingSubmission.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!s) throw new NotFoundException("Record not found");
    const kind = s.kind as OnboardingKind;
    this.need(u, kind, s.status === "DRAFT" ? "edit" : "full");
    if (["APPROVED", "REJECTED"].includes(s.status)) throw new BadRequestException("Approved or rejected records cannot be edited");
    await this.files.ownIds(u, "onboarding", Object.values(b.documents ?? {}).flat().filter((x) => !s.attachmentIds.includes(x)));
    // Masked values (••••1234) mean "unchanged": merge with what is stored
    const stored = s.sensitiveEnc ? (JSON.parse(decryptSecret(s.sensitiveEnc)) as Record<string, string>) : {};
    const data = { ...b.data };
    for (const [k, v] of Object.entries(stored)) if (data[k] === undefined || String(data[k]).includes("•")) data[k] = v;
    const submit = b.submit || s.status !== "DRAFT";
    const p = this.svc.prepare(kind, data, submit ? "submit" : "draft");
    const documents = this.svc.documentsCheck(kind, b.documents ?? ((s.data as { _documents?: Record<string, string[]> })._documents ?? {}));
    const dups = submit ? await this.svc.duplicates(s.tenantId, kind, p.open, s.id) : { companies: [], submissions: [] };
    const now = new Date();
    const updated = await this.prisma.onboardingSubmission.update({
      where: { id },
      data: {
        name: p.name, data: { ...p.open, _documents: documents } as object, sensitiveEnc: p.sensitiveEnc, attachmentIds: Object.values(documents).flat(),
        duplicateOfCompanyId: dups.companies[0]?.id ?? null, status: s.status === "DRAFT" && b.submit ? "SUBMITTED" : s.status, submittedAt: s.status === "DRAFT" && b.submit ? now : s.submittedAt,
        history: [...((s.history as object[]) ?? []), { at: now, by: u.id, action: s.status === "DRAFT" && b.submit ? "submitted" : "edited" }] as object,
      },
    });
    await this.audit.log(u, "onboarding.updated", { entityType: "OnboardingSubmission", entityId: id, details: { submitted: b.submit } });
    if (s.status === "DRAFT" && b.submit) await this.svc.announce(s.tenantId, updated);
    return { id, status: updated.status, duplicates: dups };
  }

  /** Approve (creates the client or vendor with an automatic ID), reject, or mark under review / verified. */
  @Post("submissions/:id/review")
  async review(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ decision: z.enum(["UNDER_REVIEW", "APPROVE", "REJECT"]), note: z.string().trim().max(1000).optional(), linkToCompanyId: z.string().optional() }), body);
    const s = await this.prisma.onboardingSubmission.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!s) throw new NotFoundException("Record not found");
    const kind = s.kind as OnboardingKind;
    this.need(u, kind, "full");
    if (!["SUBMITTED", "UNDER_REVIEW"].includes(s.status)) throw new BadRequestException("Only submitted records can be reviewed");
    if (b.decision === "REJECT" && !b.note) throw new BadRequestException({ message: "Give a reason for rejecting", fields: [{ path: "note", message: "Required" }] });
    const now = new Date();
    const hist = [...((s.history as object[]) ?? []), { at: now, by: u.id, action: b.decision.toLowerCase(), note: b.note }];
    if (b.decision !== "APPROVE") {
      await this.prisma.onboardingSubmission.update({ where: { id }, data: { status: b.decision === "REJECT" ? "REJECTED" : "UNDER_REVIEW", reviewNote: b.note, reviewedById: u.id, reviewedAt: now, history: hist as object } });
      await this.audit.log(u, `onboarding.${b.decision.toLowerCase()}`, { entityType: "OnboardingSubmission", entityId: id, details: { note: b.note } });
    } else {
      const d = s.data as Record<string, unknown>;
      const str = (k: string) => (d[k] ? String(d[k]) : null);
      const company = await this.prisma.$transaction(async (tx) => {
        if (b.linkToCompanyId) {
          const existing = await tx.company.findFirst({ where: { id: b.linkToCompanyId, tenantId: s.tenantId } });
          if (!existing) throw new BadRequestException("Company to link not found");
          return tx.company.update({ where: { id: existing.id }, data: { profile: { ...(existing.profile as object), onboarding: d } as object, sensitiveEnc: s.sensitiveEnc ?? existing.sensitiveEnc, type: existing.type !== (kind === "CLIENT" ? "CLIENT" : "VENDOR") && existing.type !== "BOTH" ? "BOTH" : existing.type } });
        }
        const code = await nextRef(tx, s.tenantId, kind === "CLIENT" ? "company" : "vendor", kind === "CLIENT" ? "CL" : "VN");
        const c = await tx.company.create({
          data: {
            tenantId: s.tenantId, code, type: kind === "CLIENT" ? "CLIENT" : "VENDOR", name: s.name, website: str("website"), industry: str("industry"),
            country: str("country"), registeredAddress: str("registeredAddress"), billingAddress: str("billingAddress") ?? str("operatingAddress"),
            registrationNo: str("registrationNumber"), currency: str("currency") ?? "USD", paymentTerms: str("paymentTerms"),
            countriesCovered: kind === "VENDOR" ? String(d.geographicalCoverage ?? "").split(/[,;]/).map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z]{2}$/.test(x)) : [],
            services: kind === "VENDOR" ? String(d.servicesOffered ?? "").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 30) : [],
            profile: d as object, sensitiveEnc: s.sensitiveEnc, customFields: { _taxHashes: d._taxHashes ?? [] } as object, createdById: u.id,
          },
        });
        if (d.contactName) await tx.contact.create({ data: { tenantId: s.tenantId, companyId: c.id, name: String(d.contactName), designation: str("designation"), email: str("officialEmail"), phone: str("mobile"), isPrimary: true, defaultTo: true } });
        return c;
      });
      await this.prisma.onboardingSubmission.update({ where: { id }, data: { status: "APPROVED", companyId: company.id, reviewNote: b.note, reviewedById: u.id, reviewedAt: now, history: [...hist, { at: now, by: u.id, action: "company_created", code: company.code }] as object } });
      await this.audit.log(u, "onboarding.approved", { entityType: "OnboardingSubmission", entityId: id, details: { companyId: company.id, code: company.code, linked: !!b.linkToCompanyId } });
    }
    if (s.createdById) await this.notify.send([s.createdById], { category: kind === "CLIENT" ? "client_onboarding" : "vendor_onboarding", type: "onboarding.decided", params: { ref: s.ref, decision: b.decision.toLowerCase() }, link: `/onboarding/${s.id}`, tenantId: s.tenantId });
    return this.get(u, id);
  }

  // ----- Shareable link and API intake configuration (Super Workspace only)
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

  @Get("intake-log")
  async intakeLog(@CurrentUser() u: AuthUser) {
    if (u.level !== "super") throw new ForbiddenException("Only Super Workspace administrators can see intake errors");
    return this.prisma.integrationLog.findMany({ where: { tenantId: u.tenantId as string, provider: "onboarding" }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, action: true, status: true, message: true, createdAt: true } });
  }
}

/** Public onboarding: the shareable link (with file uploads) and the signed API/webhook intake. */
@Public()
@Controller("public/onboarding")
export class PublicOnboardingController {
  constructor(private prisma: PrismaService, private files: FilesService, private svc: OnboardingService) {}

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
    const log = (status: string, message: string) => this.prisma.integrationLog.create({ data: { tenantId: f.tenantId, provider: "onboarding", direction: "INBOUND", action: `api_${f.kind.toLowerCase()}`, status, message: message.slice(0, 1000) } });
    if (!f.secretEnc) throw new ForbiddenException("API intake is not set up for this form");
    const ts = Number(h["x-samp-timestamp"]);
    const sig = String(h["x-samp-signature"] ?? "").replace(/^sha256=/, "");
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const expected = createHmac("sha256", decryptSecret(f.secretEnc)).update(`${ts}.`).update(raw).digest("hex");
    if (!ts || Math.abs(Date.now() / 1000 - ts) > 300 || sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      await log("FAILED", "Invalid signature or timestamp");
      throw new ForbiddenException("Invalid signature");
    }
    const input = (req.body ?? {}) as Record<string, unknown>;
    const mapping = f.mapping as Record<string, string>;
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries((input.data as Record<string, unknown>) ?? input)) data[mapping[k] ?? k] = v;
    try {
      const r = await this.svc.create(f.tenantId, f.kind as OnboardingKind, { data, submit: true, source: "API" });
      await log("SUCCESS", `${r.submission.ref} created${r.duplicates.companies.length ? " (possible duplicate)" : ""}`);
      return { ref: r.submission.ref, status: r.submission.status, possibleDuplicate: r.duplicates.companies.length > 0 };
    } catch (e) {
      const resp = (e as { getResponse?: () => unknown }).getResponse?.();
      await log("FAILED", JSON.stringify(resp ?? (e as Error).message));
      throw e;
    }
  }
}

export const ONBOARDING_DEFS = { CLIENT_FORM, VENDOR_FORM, CLIENT_DOCS, VENDOR_DOCS };
