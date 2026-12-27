import { STANDARD_TERM, standardTerms, termsCategoriesFor } from "@sampbidx/core";
import type { PrismaService } from "../common/prisma.service";

export interface BidTerm { id: string; title: string; body: string; category: string; mandatory: boolean; clientId: string | null; topics: unknown; /** One of the built-in clauses, used until the organisation approves its own */ standard: boolean; /** The terms kept on the client itself */ uploaded?: boolean }

/** True when the bid says itself how it is paid, so that a general payment clause would contradict it. */
export const statesPayment = (bid: { quoteDetails: unknown; pricingResult: unknown }) => !!(bid.quoteDetails as { paymentTerms?: string } | null)?.paymentTerms?.trim() || !!(bid.pricingResult as { advance?: unknown } | null)?.advance;

/**
 * Only for quotations approved before the terms engine: the clauses such a quotation was printed with. New ones keep their terms with the approval (terms/engine.service.ts).
 * The clauses that fit a bid: the approved, current ones of the organisation, or the built-in ones while it has none.
 * `chosen` holds the clauses picked on the bid: without it every clause applies, and mandatory clauses always stay.
 */
export async function earlierTerms(prisma: PrismaService, tenantId: string, category: string, clientId: string | null, o: { chosen?: string[]; ownPayment?: boolean } = {}): Promise<BidTerm[]> {
  const now = new Date();
  const theirs = clientId ? await prisma.clientDocument.findFirst({ where: { tenantId, companyId: clientId, kind: "TERMS", archivedAt: null, text: { not: null } }, include: { company: { select: { name: true } } }, orderBy: { createdAt: "desc" } }) : null;
  const rows = await prisma.termsDoc.findMany({ where: { tenantId, status: "APPROVED", seedKey: null, archivedAt: null, category: { in: [...termsCategoriesFor(category), ...(clientId ? ["client"] : [])] }, OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: now } }], AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }] }] }, orderBy: [{ category: "asc" }, { sortOrder: "asc" }] });
  // Client-specific clauses replace a general clause with the same title
  const client = rows.filter((r) => r.clientId === clientId && clientId);
  const general = rows.filter((r) => !r.clientId && !client.some((c) => c.title.toLowerCase() === r.title.toLowerCase()));
  const own = [...general, ...client].map((r) => ({ id: r.id, title: r.title, body: r.body, category: r.category, mandatory: r.mandatory, clientId: r.clientId, topics: r.topics, standard: false }));
  // Terms uploaded for the client take the place of the general ones, so that the two never contradict each other. Mandatory clauses stay.
  const all: BidTerm[] = theirs ? [{ id: theirs.id, title: `Terms for ${theirs.company.name}`, body: theirs.text as string, category: "client", mandatory: true, clientId, topics: {}, standard: false, uploaded: true }, ...own.filter((r) => r.clientId || r.mandatory)]
    : own.length ? own : standardTerms(category, o.ownPayment).map((t) => ({ ...t, mandatory: false, clientId: null, standard: true }));
  // A choice among the built-in clauses says nothing about the organisation's own ones.
  const chosen = own.length && o.chosen?.length && o.chosen.every((id) => STANDARD_TERM.test(id)) ? undefined : o.chosen;
  return all.filter((r) => !chosen || r.mandatory || chosen.includes(r.id));
}
