import type { FileMeta } from "../../ops/bits";

export type RequestState = "DRAFT" | "READY" | "FAILED" | "SENT" | "DELIVERED" | "AWAITING" | "RESPONDED" | "QUOTED" | "CLARIFICATION" | "REVISED" | "ACCEPTED" | "REJECTED" | "WITHDRAWN" | "OVERDUE" | "CANCELLED";
export interface QuotePartView { id: string; label: string; country: string | null; quantity: string; rate: string }
export interface Quote {
  id: string; version: number; reference: string | null; currency: string; at: string; source: string; channel: string | null; by: string | null; parts: QuotePartView[]; net: string | null; additional: string | null; tax: string | null; gross: string | null; taxPercent: string | null; taxIncluded: boolean;
  inBid: { net: string | null; additional: string | null; tax: string | null; gross: string | null } | null; timelineDays: number | null; deliveryTimeline: string | null; paymentTerms: string | null; validUntil: string | null; notes: string | null; items: unknown; additionalCharges: string | null; totalCost: string | null; files: FileMeta[]; chosen: boolean;
}
export interface VendorCard { id: string; code: string; name: string; logoUrl: string | null; country: string | null; score: number | null; quality: number | null; contacts: { id: string; name: string; designation: string | null; email: string | null; phone: string | null; isPrimary: boolean }[] }
export interface Invite {
  id: string; requestId: string; vendor: VendorCard | null; email: string; contactName: string | null; countries: string[]; channel: string; state: RequestState; label: string; dueAt: string; sentAt: string | null; viewedAt: string | null; respondedAt: string | null; declineReason: string | null;
  mail: { id: string; status: string; error: string | null; subject: string; sentAt: string | null } | null; responseHours: number | null; chosen: boolean; quotes: Quote[]; history: { id: string; kind: string; note: string | null; at: string; by: string | null; amount: string | null; currency: string | null; files: FileMeta[] }[];
}
export interface Need { country: string; sampleSize: number; loi?: number | null; ir?: number | null; audience?: string; notes?: string }
export interface VendorRequest { id: string; ref: string; title: string; brief: string; deadline: string; status: string; requirements: Need[]; methodology: string | null; files: FileMeta[] }
export interface VendorRights { create: boolean; several: boolean; send: boolean; record: boolean; compare: boolean; choose: boolean; addVendor: boolean }
export interface VendorSpace { currency: string; open: boolean; canEdit: boolean; rights: VendorRights; requests: VendorRequest[]; invites: Invite[] }
export type MailKind = "REQUEST" | "REMINDER" | "REVISION" | "CLARIFICATION";
export const STATE_TONE: Record<RequestState, "neutral" | "ok" | "warn" | "bad" | "accent" | "info"> = { DRAFT: "neutral", READY: "accent", FAILED: "bad", SENT: "info", DELIVERED: "info", AWAITING: "info", RESPONDED: "accent", QUOTED: "ok", CLARIFICATION: "warn", REVISED: "ok", ACCEPTED: "ok", REJECTED: "bad", WITHDRAWN: "neutral", OVERDUE: "warn", CANCELLED: "neutral" };
export const nameOf = (i: Invite) => i.vendor?.name ?? i.email;
