import { CLAUSE_SEEDS, RULE_SEEDS, TEMPLATE_SEEDS, completeTermsSettings, type TermsSettings } from "@sampbidx/core";
import type { Prisma } from "@prisma/client";
import type { PrismaService } from "../common/prisma.service";

type Tx = Prisma.TransactionClient;
export const REF = { CLAUSE: ["terms_clause", "CL"], TEMPLATE: ["terms_template", "TT"], RULE: ["terms_rule", "TR"] } as const;
/** Numbers without gaps: CL-0001, TT-0001, TR-0001. */
export async function termsRef(tx: Tx, tenantId: string, kind: keyof typeof REF, n = 1): Promise<string[]> {
  const [name, prefix] = REF[kind];
  const c = await tx.counter.upsert({ where: { tenantId_name: { tenantId, name } }, create: { tenantId, name, value: n }, update: { value: { increment: n } } });
  return Array.from({ length: n }, (_, i) => `${prefix}-${String(c.value - n + 1 + i).padStart(4, "0")}`);
}

/**
 * Copies the first setup into the organisation's own library, once. An organisation that already published clauses of its own
 * gets everything as drafts, so nothing on its bids changes before somebody publishes it.
 */
export async function ensureTerms(prisma: PrismaService, tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { termsSeededAt: true } });
  if (!t || t.termsSeededAt) return;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
    const now = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { termsSeededAt: true, settings: true } }); if (now.termsSeededAt) return;
    const own = !!(await tx.termsDoc.count({ where: { tenantId, status: "APPROVED", archivedAt: null, audience: "CLIENT" } })); const at = new Date();
    const state = (review?: boolean) => (own || review ? { status: "DRAFT" } : { status: "APPROVED", approvedAt: at });
    const refs = await termsRef(tx, tenantId, "CLAUSE", CLAUSE_SEEDS.length), trefs = await termsRef(tx, tenantId, "TEMPLATE", TEMPLATE_SEEDS.length), rrefs = await termsRef(tx, tenantId, "RULE", RULE_SEEDS.length);
    const clauses = await tx.termsDoc.createManyAndReturn({ select: { id: true, seedKey: true }, data: CLAUSE_SEEDS.map((c, i) => ({ tenantId, ref: refs[i], category: "general", apply: "TEMPLATE", title: c.title, body: c.body, section: c.section, mandatory: !!c.mandatory, audience: c.audience ?? "CLIENT", when: (c.when ?? undefined) as object | undefined, topics: c.topics ?? {}, sortOrder: i, createdById: "system", seedKey: c.key, ...state(c.review) })) });
    const id = new Map(clauses.map((c) => [c.seedKey, c.id]));
    await tx.termsTemplate.createMany({ data: TEMPLATE_SEEDS.map((x, i) => ({ tenantId, ref: trefs[i], name: x.name, description: x.description, audience: x.audience ?? "CLIENT", when: x.when as object, priority: x.priority, fallback: !!x.fallback, clauses: x.clauses.map((k) => ({ id: id.get(k), on: true })) as object[], createdById: "system", seedKey: x.key, ...state(x.review) })) });
    await tx.termsRule.createMany({ data: RULE_SEEDS.map((x, i) => ({ tenantId, ref: rrefs[i], name: x.name, description: x.description, when: x.when as object, priority: x.priority, include: x.include.map((k) => id.get(k) as string), set: x.set ?? {}, createdById: "system", seedKey: x.key, ...state() })) });
    // Where the library was the organisation's own work, a bid without fitting terms stays possible until somebody asks for them.
    const settings = (now.settings ?? {}) as { terms?: Partial<TermsSettings> };
    await tx.tenant.update({ where: { id: tenantId }, data: { termsSeededAt: at, ...(own ? { settings: { ...settings, terms: { ...completeTermsSettings(settings.terms), required: false } } as object } : {}) } });
  }, { timeout: 20_000, maxWait: 10_000 });
}
