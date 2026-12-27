import { emptyAnswer, QUOTE_FIELDS, type DocumentKind, type PriceWay, type QuoteAnswer, type QuoteFormSetup } from "@sampbidx/core";
import type { UploadedFile } from "@/lib/upload";

export interface Need { country: string; sampleSize: number; loi?: number | null; ir?: number | null; audience?: string; notes?: string }
export interface SentQuote { id: string; code: string | null; version: number; currency: string; totalCost: string | null; discount: string | null; taxIncluded: boolean; reference: string | null; lines: { country: string; feasible?: number | null; cpi?: string | null; setupFee?: string | null; note?: string }[]; items: QuoteAnswer["items"]; details: { way?: PriceWay; fields?: Record<string, string>; files?: { id: string; kind: DocumentKind }[] } | null; timelineDays: number | null; paymentTerms: string | null; validUntil: string | null; notes: string | null; source: string; createdAt: string; attachments: UploadedFile[] }
export interface Profile { company: string; contact: string; email: string; phone: string; designation: string; country: string; city: string; website: string }
export interface Order { id: string; ref: string; status: string; currency: string; lines: { description: string; quantity: number; unitCost: string; total: string }[]; total: string; terms: string | null; dueDate: string | null; issuedAt: string; deliveries: { at: string; delivered: number; note: string | null }[]; invoices: { id: string; number: string; amount: string; currency: string; status: string; note: string | null; submittedAt: string; paidAt: string | null; paymentRef: string | null }[] }
/** What the API gives a vendor. Built by one function on the server, VendorSideService.view. */
export interface VendorView {
  organisation: string; logoUrl: string | null; vendor: string; vendorCode: string | null; pendingApproval: boolean; profile: Profile; confirmed: Profile | null; confirmedAt: string | null; form: QuoteFormSetup; draft: QuoteAnswer | null; draftAt: string | null; draftFiles: UploadedFile[]; problem: string | null; mayAskToRevise: boolean; revision: { until: string | null } | null; ownDeadline: string | null; acknowledged: boolean; open: boolean;
  rfq: { ref: string; title: string; brief: string; methodology: string | null; requestedCosting: string | null; deliverables: string | null; timeline: string | null; deadline: string; status: string; requirements: Need[]; attachments: UploadedFile[] };
  invite: { status: string; declineReason: string | null }; quotes: SentQuote[]; negotiation: { id: string; kind: string; amount: string | null; currency: string | null; country: string | null; note: string | null; byVendor: boolean; createdAt: string }[]; rank: { country: string; position: number; of: number }[] | null; purchaseOrders: Order[];
}

/** The form as it was when this version was sent */
export const answerOf = (last: SentQuote): QuoteAnswer => ({ ...emptyAnswer(last.currency), way: last.details?.way ?? (last.totalCost ? "TOTAL" : last.items?.length ? "LINES" : "COUNTRY"), lines: last.lines as QuoteAnswer["lines"], items: (last.items ?? []).map((i) => ({ ...i, quantity: text(i.quantity), unitRate: text(i.unitRate) })), total: text(last.totalCost), taxIncluded: last.taxIncluded, reference: last.reference ?? "", fields: last.details?.fields ?? { ...(last.timelineDays !== null ? { totalDays: String(last.timelineDays) } : {}), ...(last.paymentTerms ? { paymentTerms: last.paymentTerms } : {}) }, files: last.details?.files ?? [] });
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
/** Where the form starts: the draft, else the last version, else an empty form with a row for each country. */
export function firstAnswer(d: VendorView): QuoteAnswer {
  const needs = d.rfq.requirements; const row = (country: string, l?: Partial<QuoteAnswer["lines"][number]>) => ({ country, cpi: text(l?.cpi), setupFee: text(l?.setupFee), feasible: l?.feasible ?? null, note: l?.note ?? "" }); const last = d.quotes[0]; const way = d.form.ways.includes("COUNTRY") && !needs.length && d.form.ways.length > 1 ? d.form.ways.find((w) => w !== "COUNTRY")! : d.form.ways[0]; let a = emptyAnswer("USD", way);
  if (d.draft) a = { ...a, ...d.draft }; else if (last) a = answerOf(last);
  if (!d.form.ways.includes(a.way)) a.way = way; const known = new Set(QUOTE_FIELDS.map((f) => f.key));
  return { ...a, fields: Object.fromEntries(Object.entries(a.fields ?? {}).filter(([k]) => known.has(k))), lines: needs.map((n) => row(n.country, a.lines.find((l) => l.country === n.country))) };
}
