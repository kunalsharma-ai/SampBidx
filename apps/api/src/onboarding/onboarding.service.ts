import { BadRequestException, Injectable } from "@nestjs/common";
import { splitSensitive, validateOnboarding, onboardingDocs, type OnboardingKind } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { encryptSecret } from "../common/crypto";
import { NotifyService } from "../notifications/notify.service";
import { featureFor, HubService, taxHash } from "./hub.service";

/** SampBidX's own client and vendor forms: the internal form with drafts, the shareable link and the signed API. Submitted records continue in the Onboarding Hub. */
@Injectable()
export class OnboardingService {
  constructor(private prisma: PrismaService, private notify: NotifyService, private hub: HubService) {}

  /** Validates and encrypts the sensitive part. */
  prepare(kind: OnboardingKind, data: Record<string, unknown>, mode: "draft" | "submit") {
    const v = validateOnboarding(kind, data, mode);
    if (!v.ok) throw new BadRequestException({ message: "Please check the highlighted fields", fields: v.errors });
    const { open, secret } = splitSensitive(kind, v.clean);
    const hashes = [taxHash(secret.gstin), taxHash(secret.pan)].filter(Boolean) as string[];
    return { open: { ...open, _taxHashes: hashes }, sensitiveEnc: Object.keys(secret).length ? encryptSecret(JSON.stringify(secret)) : null, name: v.clean.companyName };
  }

  documentsCheck(kind: OnboardingKind, docs: Record<string, string[]> | undefined) {
    const allowed = new Set(onboardingDocs(kind).map((d) => d.key));
    const out: Record<string, string[]> = {};
    for (const [k, ids] of Object.entries(docs ?? {})) {
      if (!allowed.has(k)) throw new BadRequestException(`Unknown document type ${k}`);
      if (ids.length > 5) throw new BadRequestException("At most 5 files per document type");
      if (ids.length) out[k] = ids;
    }
    return out;
  }

  /** Existing companies and Hub records with the same name, website or tax number. */
  async duplicates(tenantId: string, kind: OnboardingKind, open: Record<string, unknown>, sub?: { duplicates: unknown }) {
    const name = String(open.companyName ?? "");
    const hashes = (open._taxHashes as string[]) ?? [];
    const site = String(open.website ?? "").replace(/^https?:\/\/(www\.)?/, "").split("/")[0].toLowerCase();
    const companies = await this.prisma.company.findMany({
      where: { tenantId, archivedAt: null, type: kind === "CLIENT" ? { in: ["CLIENT", "BOTH", "PROSPECT"] } : { in: ["VENDOR", "BOTH"] }, OR: [{ name: { equals: name, mode: "insensitive" } }, ...(site ? [{ website: { contains: site, mode: "insensitive" as const } }] : [])] },
      select: { id: true, code: true, name: true }, take: 5,
    });
    const taxMatches = hashes.length ? await this.prisma.company.findMany({ where: { tenantId, OR: hashes.map((h) => ({ customFields: { path: ["_taxHashes"], array_contains: [h] } })) }, select: { id: true, code: true, name: true }, take: 5 }) : [];
    const ids = ((sub?.duplicates ?? []) as { id: string }[]).map((d) => d.id);
    const subs = ids.length ? await this.prisma.onboardingSubmission.findMany({ where: { tenantId, kind, id: { in: ids } }, select: { id: true, ref: true, name: true }, take: 5 }) : [];
    return { companies: [...new Map([...companies, ...taxMatches].map((c) => [c.id, c])).values()], submissions: subs };
  }

  async create(tenantId: string, kind: OnboardingKind, input: { data: Record<string, unknown>; documents?: Record<string, string[]>; submit: boolean; source: "INTERNAL" | "LINK" | "API"; createdById?: string | null; assigneeId?: string | null }) {
    const p = this.prepare(kind, input.data, input.submit ? "submit" : "draft");
    const documents = this.documentsCheck(kind, input.documents);
    const sub = await this.prisma.$transaction(async (tx) => {
      const s = await tx.onboardingSubmission.create({
        data: {
          tenantId, kind, ref: await this.hub.nextNumber(tx, tenantId, kind), name: p.name, source: input.source, status: "DRAFT", data: { ...p.open, _documents: documents } as object, sensitiveEnc: p.sensitiveEnc,
          attachmentIds: Object.values(documents).flat(), createdById: input.createdById ?? null, assigneeId: input.assigneeId ?? null,
        },
      });
      return input.submit ? this.hub.fromOwnForm(tx, s, documents, input.createdById ?? null) : s;
    }, { timeout: 60_000 });
    return this.submitted(sub, p.open, input.submit);
  }

  /** Saves a draft; submitting moves it into the Hub. */
  async update(s: { id: string; tenantId: string; kind: string }, data: Record<string, unknown>, docs: Record<string, string[]> | undefined, submit: boolean, actorId: string) {
    const kind = s.kind as OnboardingKind;
    const p = this.prepare(kind, data, submit ? "submit" : "draft");
    const documents = this.documentsCheck(kind, docs);
    const up = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.onboardingSubmission.updateMany({ where: { id: s.id, status: "DRAFT" }, data: { name: p.name, data: { ...p.open, _documents: documents } as object, sensitiveEnc: p.sensitiveEnc, attachmentIds: Object.values(documents).flat() } });
      if (!claim.count) throw new BadRequestException("This record was already submitted");
      const row = await tx.onboardingSubmission.findUniqueOrThrow({ where: { id: s.id } });
      return submit ? this.hub.fromOwnForm(tx, row, documents, actorId) : row;
    }, { timeout: 60_000 });
    return this.submitted(up, p.open, submit);
  }

  private async submitted(sub: { id: string }, open: Record<string, unknown>, submit: boolean) {
    let s = await this.prisma.onboardingSubmission.findUniqueOrThrow({ where: { id: sub.id } });
    if (!submit) return { submission: s, duplicates: { companies: [], submissions: [] } };
    const duplicates = await this.duplicates(s.tenantId, s.kind as OnboardingKind, open, s);
    if (duplicates.companies[0]) s = await this.prisma.onboardingSubmission.update({ where: { id: s.id }, data: { duplicateOfCompanyId: duplicates.companies[0].id } });
    await this.hub.announce(s, false);
    return { submission: s, duplicates };
  }
}
export { featureFor };
