import { BadRequestException, Injectable } from "@nestjs/common";
import type { Response } from "express";
import { countryByCode, PAPER_STATES, REPORT_SECTIONS, SIGNING, termText, TERM_FIELDS, type TermData } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/context";
import { sendTable, type TableSheet } from "../common/table";
import { Activity360 } from "./activity.service";
import { PapersService } from "./papers.service";
import { Profile360Service, type Kpi360 } from "./profile360.service";
import type { Facts360 } from "./facts";

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : ""); const word = (k: string) => k.charAt(0).toUpperCase() + k.slice(1).toLowerCase().replace(/_/g, " ");
/** A figure as text. A missing value says so: it is never printed as zero. */
export const kpiText = (k: Pick<Kpi360, "value" | "unit">, currency: string) => (k.value === null ? "No data" : k.unit === "money" ? `${currency} ${k.value.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : k.unit === "percent" ? `${k.value}%` : k.unit === "days" ? `${k.value} days` : k.unit === "hours" ? `${k.value} h` : String(k.value));

/** The Client 360 or Vendor 360 report as Excel or PDF. It holds what the page shows this person, and nothing more. */
@Injectable()
export class Report360 {
  constructor(private prisma: PrismaService, private p: Profile360Service, private papers: PapersService, private activity: Activity360) {}
  /** The sections a person may take along */
  sections(f: Facts360): Record<string, string> {
    const r = f.rights; const open: Record<string, boolean> = { contacts: r.contacts, deals: r.work, asks: r.work, orders: r.work, money: r.money && r.work, terms: r.terms, papers: r.papers, performance: r.intelligence }; return Object.fromEntries(Object.entries(REPORT_SECTIONS[f.side]).filter(([k]) => open[k] !== false));
  }
  async send(u: AuthUser, side: string, id: string, q: Record<string, string | undefined>, res: Response) {
    const { f } = await this.p.load(u, side, id, q); const c = f.firm, allowed = this.sections(f); const want = q.sections ? q.sections.split(",").filter(Boolean) : Object.keys(allowed); const bad = want.find((k) => !Object.hasOwn(allowed, k)); if (bad || !want.length) throw new BadRequestException(bad ? "This section is not available" : "Choose at least one section"); const on = (k: string) => want.includes(k); const client = f.side === "CLIENT"; const kpis = this.p.kpis(f); const sheets: TableSheet[] = [];
    if (on("profile")) {
      const owner = c.relationshipOwnerId ? await this.prisma.relationshipOwner.findFirst({ where: { id: c.relationshipOwnerId, tenantId: c.tenantId }, select: { name: true } }) : null; const main = c.contacts.find((x) => x.isPrimary);
      const rows: [string, unknown][] = [["Name", c.name], ["Code", c.code], ["Industry", c.industry], ["Category", c.clientCategory], ["Website", c.website], ["Country", c.country ? countryByCode(c.country)?.name ?? c.country : null], ["State", c.state], ["City", c.city], ["Main contact", f.rights.contacts ? main?.name : null], [client ? "Relationship Owner" : "Status", client ? owner?.name : word(c.vendorStatus)], ["In the list since", day(c.createdAt)], ...(client ? [] : [["Services", c.services.join(", ")], ["Countries covered", c.countriesCovered.map((x) => countryByCode(x)?.name ?? x).join(", ")]] as [string, unknown][])]; sheets.push({ name: allowed.profile, header: ["Detail", "Value"], rows: rows.filter(([, v]) => v) });
      sheets.push({ name: "Key figures", header: ["Figure", "Value", "What is counted"], rows: kpis.filter((k) => k.unit !== "money").map((k) => [k.label, kpiText(k, f.base), k.def]) });
    }
    if (on("contacts")) sheets.push({ name: allowed.contacts, header: ["Name", "Position", "Department", "E-mail", "Phone", "Category", "Status"], rows: c.contacts.map((x) => [x.name, x.designation, x.department, x.email, x.phone, word(x.category), word(x.status)]) });
    for (const [key, of, set] of client ? [["deals", "deals", "received"]] : [["asks", "asks", "sent"], ["orders", "orders", "issued"]]) if (on(key)) { const l = await this.p.records(u, side, id, { ...q, of, set, page: "1" }, true); sheets.push({ name: allowed[key], header: l.columns, rows: l.items.map((r) => r.cells.map((v) => (v instanceof Date ? day(v) : v && typeof v === "object" ? `${(v as { currency: string }).currency} ${Number((v as { amount: string }).amount).toLocaleString("en-US", { maximumFractionDigits: 2 })}` : v))) }); }
    if (on("money")) {
      sheets.push({ name: allowed.money, header: ["Figure", `Value in ${f.base}, latest exchange rate`, "In its own currency", "What is counted"], rows: kpis.filter((k) => k.unit === "money").map((k) => [k.label, k.value === null ? "No data" : k.value, (k.money?.by ?? []).map((x) => `${x.currency} ${Number(x.amount).toLocaleString("en-US", { maximumFractionDigits: 2 })}`).join(" + "), k.def]) });
      sheets.push({ name: "Payment history", header: ["Day", "Kind", client ? "Bid" : "Order", "Number", "Amount", "Currency", "Status"], rows: (client ? f.deals.flatMap((d) => (d.state === "won" ? d.ledger.filter((e) => inside(e.day, f)).map((e) => [day(e.day), e.kind === "INVOICED" ? "Invoice" : "Payment", d.ref, "", Number(e.amount), e.currency, ""]) : [])) : f.orders.flatMap((o) => o.invoices.filter((i) => inside(i.paidAt ?? i.submittedAt, f)).map((i) => [day(i.paidAt ?? i.submittedAt), i.paidAt ? "Payment" : "Invoice", o.ref, i.number, Number(i.amount), i.currency, word(i.status)]))).sort((a, b) => String(b[0]).localeCompare(String(a[0]))) });
    }
    if (on("terms")) { const t = await this.papers.terms(u, f); const rows = t.arrangements.flatMap((a) => (a.current && !a.ended ? TERM_FIELDS.flatMap((x) => { const v = (a.current!.data as TermData)[x.key]; return v === undefined ? [] : [[a.name, x.label, termText(x, v), a.current!.validFrom]]; }) : [])); sheets.push({ name: allowed.terms, header: ["Arrangement", "Term", "Agreed", "Valid from"], rows: [...([["Registered address", t.company.registeredAddress], ["Billing address", t.company.billingAddress], ["Tax number", t.company.taxId], ["Registration number", t.company.registrationNo], ["Payment terms", t.company.paymentTerms]] as [string, string | null][]).filter(([, v]) => v).map(([a, b]) => ["Company", a, b, ""]), ...rows] }); }
    if (on("papers")) sheets.push({ name: allowed.papers, header: ["Kind", "Title", "Status", "Signature", "Starts", "Ends", "Renewal", "Version", "Added by"], rows: (await this.papers.list(u, f.side, id)).map((p) => [p.label, p.title, PAPER_STATES[p.state as keyof typeof PAPER_STATES] ?? "Ended", p.signing ? SIGNING[p.signing as keyof typeof SIGNING] ?? p.signing : "Not set", p.effectiveAt, p.expiresAt, p.renewalAt, p.version, p.by]) });
    if (on("performance")) { const { k, snap } = await this.p.known(f); const cls = k ? snap.rules[f.side].classes.find((x) => x.key === k.standing.classKey) : null; const g = await this.p.growth(f); sheets.push({ name: allowed.performance, header: ["Figure", "Now", "Before", "Change"], rows: [["Class", cls?.label ?? "Not classified yet", "", ""], ...(!client ? [["Score", k?.standing.score ?? "Too little data", "", ""]] : []), ...g.rows.flatMap((r) => [...r.figures, ...(r.money ? [r.money] : [])].map((x) => [`${r.label}: ${x.label}`, x.now ?? "", x.before ?? "", x.change === null ? "" : `${x.change}%`]))] }); }
    if (on("timeline")) { const all = this.activity.filter(await this.activity.events(u, f), { from: f.span.from, to: f.span.to }); sheets.push({ name: allowed.timeline, header: ["Day", "What", "Details", "Record", "Contact", "Employee"], rows: all.slice(0, 5000).map((e) => [day(e.at), word(e.kind), e.text, e.ref, e.contact, e.person?.name]) }); }
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: c.tenantId }, select: { name: true } }); const [first, ...more] = sheets; const facts = kpis.filter((k) => k.value !== null && (k.unit !== "money" || on("money"))).slice(0, 12).map((k): [string, string] => [k.label, kpiText(k, f.base)]); const span = f.span.from ? `${day(f.span.from)} to ${day(new Date(+(f.span.to ?? f.now) - 1))}` : "all dates"; facts.unshift(["Dates", span]);
    return { sections: want, send: () => sendTable(res, q.format === "pdf" ? "pdf" : "xlsx", `${client ? "Client" : "Vendor"} 360 ${c.name.replace(/[^\p{L}\p{N} _-]/gu, " ").trim().slice(0, 60)} ${day(new Date())}`, first.header, first.rows, more, { company: t.name, by: u.name, facts, sheet: first.name }) };
  }
}
const inside = (d: Date, f: Facts360) => (!f.span.from || d >= f.span.from) && (!f.span.to || d < f.span.to);
