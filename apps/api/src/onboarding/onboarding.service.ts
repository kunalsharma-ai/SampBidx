import { BadRequestException, Injectable } from "@nestjs/common";
import { createHash } from "crypto";
import { splitSensitive, validateOnboarding, onboardingDocs, type OnboardingKind } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { encryptSecret } from "../common/crypto";
import { nextRef } from "../common/counters";
import { NotifyService } from "../notifications/notify.service";

export const featureFor = (k: OnboardingKind) => (k === "CLIENT" ? "client_onboarding" : "vendor_onboarding");
const taxHash = (v?: string) => (v ? createHash("sha256").update(`tax:${v.toUpperCase().replace(/\s/g, "")}`).digest("hex") : null);

@Injectable()
export class OnboardingService {
  constructor(private prisma: PrismaService, private notify: NotifyService) {}

  /** Validates, encrypts the sensitive part and computes duplicate keys. */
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

  /** Looks for an existing company or submission with the same name, tax id, email domain or website. */
  async duplicates(tenantId: string, kind: OnboardingKind, open: Record<string, unknown>, excludeId?: string) {
    const name = String(open.companyName ?? "");
    const hashes = (open._taxHashes as string[]) ?? [];
    const site = String(open.website ?? "").replace(/^https?:\/\/(www\.)?/, "").split("/")[0].toLowerCase();
    const companies = await this.prisma.company.findMany({
      where: { tenantId, archivedAt: null, type: kind === "CLIENT" ? { in: ["CLIENT", "BOTH", "PROSPECT"] } : { in: ["VENDOR", "BOTH"] }, OR: [{ name: { equals: name, mode: "insensitive" } }, ...(site ? [{ website: { contains: site, mode: "insensitive" as const } }] : [])] },
      select: { id: true, code: true, name: true }, take: 5,
    });
    const taxMatches = hashes.length ? await this.prisma.company.findMany({ where: { tenantId, OR: hashes.map((h) => ({ customFields: { path: ["_taxHashes"], array_contains: [h] } })) }, select: { id: true, code: true, name: true }, take: 5 }) : [];
    const subs = await this.prisma.onboardingSubmission.findMany({
      where: { tenantId, kind, id: excludeId ? { not: excludeId } : undefined, status: { in: ["SUBMITTED", "UNDER_REVIEW"] }, OR: [{ name: { equals: name, mode: "insensitive" } }, ...hashes.map((h) => ({ data: { path: ["_taxHashes"], array_contains: [h] } }))] },
      select: { id: true, ref: true, name: true }, take: 5,
    });
    const all = new Map([...companies, ...taxMatches].map((c) => [c.id, c]));
    return { companies: [...all.values()], submissions: subs };
  }

  async create(tenantId: string, kind: OnboardingKind, input: { data: Record<string, unknown>; documents?: Record<string, string[]>; submit: boolean; source: "INTERNAL" | "LINK" | "API"; createdById?: string | null }) {
    const p = this.prepare(kind, input.data, input.submit ? "submit" : "draft");
    const documents = this.documentsCheck(kind, input.documents);
    const dups = input.submit ? await this.duplicates(tenantId, kind, p.open) : { companies: [], submissions: [] };
    const now = new Date();
    const sub = await this.prisma.$transaction(async (tx) => {
      const ref = await nextRef(tx, tenantId, `onboarding_${kind}`, kind === "CLIENT" ? "OBC" : "OBV");
      return tx.onboardingSubmission.create({
        data: {
          tenantId, kind, ref, name: p.name, source: input.source, status: input.submit ? "SUBMITTED" : "DRAFT",
          data: { ...p.open, _documents: documents } as object, sensitiveEnc: p.sensitiveEnc, attachmentIds: Object.values(documents).flat(),
          duplicateOfCompanyId: dups.companies[0]?.id ?? null, createdById: input.createdById ?? null, submittedAt: input.submit ? now : null,
          history: [{ at: now, by: input.createdById ?? input.source, action: input.submit ? "submitted" : "draft_saved", source: input.source }] as object,
        },
      });
    });
    if (input.submit) await this.announce(tenantId, sub);
    return { submission: sub, duplicates: dups };
  }

  async announce(tenantId: string, sub: { id: string; kind: string; name: string; ref: string }) {
    const feature = featureFor(sub.kind as OnboardingKind);
    // Super admins plus anyone whose workspace was granted this onboarding form
    const users = await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, include: { workspace: true } });
    const ids = users.filter((u) => u.tenantRole === "SUPER_ADMIN" || ((u.workspace?.grants as Record<string, { level: string; visibility: string }> | undefined)?.[feature]?.level ?? "none") !== "none").map((u) => u.id);
    await this.notify.send(ids, { category: sub.kind === "CLIENT" ? "client_onboarding" : "vendor_onboarding", type: sub.kind === "CLIENT" ? "onboarding.client" : "onboarding.vendor", params: { name: sub.name, ref: sub.ref }, link: `/onboarding/${sub.id}`, tenantId });
  }
}
