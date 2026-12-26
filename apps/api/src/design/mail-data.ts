import type { RegionalFormat } from "@sampbidx/core";
import { stamp } from "../company/clock";
import { companyFormat } from "../company/limits";
import { Injectable } from "@nestjs/common";
import { BID_STATUS_LABELS, countryByCode, type BidStatus } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";

export type Vars = Record<string, string | null | undefined>;
const web = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";
const day = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : null);
const time = (d: Date | null | undefined, f?: RegionalFormat | null) => (d ? (f ? stamp(d, f) : `${day(d)}, ${d.toISOString().slice(11, 16)} UTC`) : null);
const money = (cur: string, v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : `${cur} ${Number(v).toLocaleString("en-US", { minimumFractionDigits: Number(v) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`);
const uniq = (v: unknown[]) => [...new Set(v.map((x) => (Array.isArray(x) ? x.join(", ") : String(x ?? "").trim())).filter(Boolean))].join(", ");

/** Values for the placeholders of a template, taken from the records it is about. A value that is not known stays empty. */
@Injectable()
export class MailDataService {
  constructor(private prisma: PrismaService) {}

  private async format(tenantId: string) { return companyFormat((await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } }))?.settings); }
  async organisation(tenantId: string): Promise<Vars> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, branding: true } }); const b = (t.branding ?? {}) as Record<string, string | undefined>; const name = b.displayName || t.name;
    return { organization_name: name, organization_logo: b.logoUrl ? (b.logoUrl.startsWith("/") ? `${web()}${b.logoUrl}` : b.logoUrl) : null, organization_website: b.website, organization_address: b.address, organization_phone: b.phone, organization_email: b.email, company_contact_details: [b.phone, b.email, b.website].filter(Boolean).join(" | ") || null, app_name: "SampBidX", login_url: `${web()}/login`, today: day(new Date()), period: new Date().toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) };
  }
  async sender(userId: string): Promise<Vars> {
    const s = await this.prisma.user.findUnique({ where: { id: userId }, include: { workspace: { select: { name: true } } } });
    return s ? { sender_name: s.name, sender_designation: s.title, sender_email: s.email, sender_phone: s.phone, workspace_name: s.workspace?.name } : {};
  }
  async client(tenantId: string, clientId: string): Promise<Vars> {
    const c = await this.prisma.company.findFirst({ where: { id: clientId, tenantId }, include: { contacts: { where: { status: "ACTIVE" } } } }); if (!c) return {}; const p = c.contacts.find((x) => x.defaultTo) ?? c.contacts.find((x) => x.isPrimary) ?? c.contacts[0]; const vendor = c.type === "VENDOR";
    return { [vendor ? "vendor_name" : "client_name"]: c.name, recipient_company: c.name, recipient_name: p?.name, recipient_email: p?.email, recipient_type: vendor ? "vendor" : "client", payment_terms: c.paymentTerms };
  }
  async bid(tenantId: string, bidId: string): Promise<{ vars: Vars; countries: string[][] }> {
    const b = await this.prisma.bid.findFirst({ where: { id: bidId, tenantId }, include: { client: { include: { contacts: { where: { status: "ACTIVE" } } } }, countries: { orderBy: { country: "asc" } }, rfq: { select: { ref: true } } } }); if (!b) return { vars: {}, countries: [] };
    const spec = (b.masterSpec ?? {}) as Record<string, unknown>, q = (b.quoteDetails ?? {}) as Record<string, unknown>; const at = (v: unknown, k: string) => (v as Record<string, unknown> | null)?.[k];
    const owner = await this.prisma.user.findUnique({ where: { id: b.ownerId }, select: { name: true, workspace: { select: { name: true } } } });
    const manager = b.workspaceId ? await this.prisma.user.findFirst({ where: { tenantId, role: "ADMIN", status: "ACTIVE", OR: [{ workspaceId: b.workspaceId }, { managedTeamIds: { has: b.workspaceId } }] }, select: { name: true } }) : null;
    const earlier = await this.prisma.quoteVersion.findMany({ where: { bidId: b.id }, orderBy: { number: "desc" }, take: 12, select: { grandTotal: true } });
    const last = earlier.find((v) => v.grandTotal !== null && b.quotedValue !== null && Number(v.grandTotal) !== Number(b.quotedValue));
    const contact = b.client.contacts.find((x) => x.defaultTo) ?? b.client.contacts.find((x) => x.isPrimary) ?? b.client.contacts[0];
    const mails = await this.prisma.emailLog.findMany({ where: { tenantId, bidId: b.id, purpose: { not: null }, status: { in: ["SENT", "DELIVERED"] } }, orderBy: { sentAt: "asc" }, select: { sentAt: true, purpose: true } });
    const task = await this.prisma.followUpTask.findFirst({ where: { bidId: b.id, sequenceId: { not: null }, status: { in: ["PENDING", "RESCHEDULED", "PAUSED"] } }, select: { dueAt: true, number: true } });
    const firstBid = mails.find((m) => m.purpose !== "FOLLOW_UP" && m.purpose !== "GENERAL")?.sentAt ?? b.submittedAt; const sentFollowUps = mails.filter((m) => m.purpose === "FOLLOW_UP").length;
    const names = b.countries.map((c) => countryByCode(c.country)?.name ?? c.country); const sample = b.countries.reduce((s, c) => s + (Number(at(c.values, "sampleSize")) || 0), 0) || Number(spec.sampleSize) || 0;
    const minutes = (v: unknown) => (Number(v) > 0 ? `${Number(v)} minutes` : ""); const study = { quantitative: "Quantitative", qualitative: "Qualitative", mixed: "Mixed method", other: "Services" }[b.category] ?? b.category;
    const one = (k: string) => uniq([...b.countries.map((c) => at(c.values, k)), spec[k]].filter((x) => x !== undefined && x !== null && x !== ""));
    return {
      vars: {
        original_bid_date: day(firstBid), previous_email_date: day(mails[mails.length - 1]?.sentAt ?? firstBid), follow_up_number: String(task?.number ?? sentFollowUps + 1), next_follow_up_date: day(task?.dueAt),
        bid_id: b.ref, bid_title: b.title, bid_status: BID_STATUS_LABELS[b.status as BidStatus] ?? b.status, client_name: b.client.name, recipient_company: b.client.name, rfq_id: b.rfq?.ref ?? null, recipient_name: contact?.name, recipient_email: contact?.email, recipient_type: "client", study_type: uniq([one("methodology") || study]), country: names.join(", "),
        sample_size: sample ? sample.toLocaleString("en-US") : null, target_audience: one("audience") || null, interview_length: uniq([...b.countries.map((c) => minutes(at(c.values, "loi"))), minutes(spec.loi)]) || null, submission_date: day(b.dueAt), deadline: time(b.dueAt, await this.format(tenantId)), assigned_executive: owner?.name, assigned_manager: manager?.name,
        workspace_name: owner?.workspace?.name, quotation_amount: money(b.currency, b.quotedValue), previous_amount: last ? money(b.currency, last.grandTotal) : null, currency: b.currency, valid_until: day(b.validUntil), payment_terms: (typeof q.paymentTerms === "string" && q.paymentTerms) || b.client.paymentTerms, link: `${web()}/bids/${b.id}`,
      },
      countries: b.countries.map((c, i) => [names[i], Number(at(c.values, "sampleSize")) ? Number(at(c.values, "sampleSize")).toLocaleString("en-US") : "", minutes(at(c.values, "loi")), String(at(c.values, "audience") ?? "")]),
    };
  }
  /** A vendor sees the request, never the client or the client's price. */
  async invite(tenantId: string, inviteId: string, portalLink?: string): Promise<Vars> {
    const i = await this.prisma.vendorInvite.findFirst({ where: { id: inviteId, tenantId }, include: { vendorRfq: true } }); if (!i) return {}; const v = await this.prisma.company.findUnique({ where: { id: i.vendorId }, select: { name: true } });
    const req = (i.vendorRfq.requirements as { country: string; sampleSize?: number; loi?: number | null; audience?: string }[]).filter((r) => !i.countries.length || i.countries.includes(r.country)); const n = req.reduce((s, r) => s + (Number(r.sampleSize) || 0), 0); const due = time(i.dueAt ?? i.vendorRfq.deadline, await this.format(tenantId));
    return {
      vendor_name: v?.name, recipient_company: v?.name, vendor_reference: i.vendorRfq.ref, reference: i.vendorRfq.ref, vendor_deadline: due, deadline: due, bid_title: i.vendorRfq.title, bid_id: i.vendorRfq.ref, recipient_name: i.contactName ?? v?.name, recipient_email: i.email, recipient_type: "vendor", study_type: i.vendorRfq.methodology,
      country: uniq(req.map((r) => countryByCode(r.country)?.name ?? r.country)) || null, sample_size: n ? n.toLocaleString("en-US") : null, target_audience: uniq(req.map((r) => r.audience ?? "")) || null, interview_length: uniq(req.map((r) => (r.loi ? `${r.loi} minutes` : ""))) || null, portal_link: portalLink, link: portalLink,
    };
  }
  async all(tenantId: string, userId: string, o: { bidId?: string | null; clientId?: string | null }): Promise<{ vars: Vars; countries: string[][] }> {
    const bid = o.bidId ? await this.bid(tenantId, o.bidId) : { vars: {}, countries: [] };
    return { vars: { ...(await this.organisation(tenantId)), ...bid.vars, ...(o.clientId ? await this.client(tenantId, o.clientId) : {}), ...(await this.sender(userId)) }, countries: bid.countries };
  }
}
