import type { SiteData } from "@sampbidx/core";

export interface EntryRow { id: string; kind: string; key: string; title: string; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; changed: boolean; hidden: boolean; builtin: boolean; edited: boolean; updatedAt: string; by: string | null; publishedAt: string | null; image: string; in: string; yes?: number; no?: number }
export interface Entry extends EntryRow { data: SiteData; live: SiteData | null; comments: { helpful: boolean; comment: string; createdAt: string }[] }
export interface Options {
  refs: { kind: string; key: string; title: string }[];
  features: { key: string; name: string; on: boolean }[];
  plans: { id: string; name: string; price: number; currency: string; cycle: string; signup: boolean }[];
}
export interface Picture { id: string; name: string; size: number; mime: string; createdAt: string; url: string }
export type EnquiryState = "NEW" | "OPEN" | "DONE" | "SPAM";
export interface Enquiry { id: string; ref: string; kind: string; name: string; email: string; company: string; phone: string; subject: string; message: string; page: string; country: string; industry: string; wishDate: string; wishTime: string; timeZone: string; landing: string; source: string; status: EnquiryState; note: string; sentTo: string | null; mailProblem: string | null; handledByName: string | null; handledAt: string | null; createdAt: string; files: { id: string; name: string; size: number }[]; mail: { status: string; error: string | null } | null }
export interface Overview { on: boolean; kinds: { key: string; published: number; drafts: number; archived: number; changed: number; hidden: number }[]; enquiries: Record<EnquiryState, number>; address: string | null; mailReady: boolean; media: number; /** Address of the website; the Console may have another one */ origin: string }
export const SITE_API = "/console/site";
