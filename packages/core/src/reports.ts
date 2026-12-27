/**
 * Reporting: periods, the report library, column definitions with sensitivity, metric rules and aggregation.
 * Metric definitions (denominators) are written down here so every screen and export uses the same rules.
 */
import Decimal from "decimal.js";
import { evaluateFormula } from "./formula";

export const PERIODS = ["today", "yesterday", "this_week", "last_week", "last_7_days", "fortnight", "last_30_days", "this_month", "last_month", "this_quarter", "last_quarter", "half_year", "this_year", "last_year", "financial_year", "last_financial_year", "all", "custom"] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_LABEL: Record<Period, string> = { today: "Today", yesterday: "Yesterday", this_week: "This week", last_week: "Last week", last_7_days: "Last 7 days", fortnight: "Last 14 days", last_30_days: "Last 30 days", this_month: "This month", last_month: "Last month", this_quarter: "This quarter", last_quarter: "Last quarter", half_year: "Last 6 months", this_year: "Calendar year to date", last_year: "Previous calendar year", financial_year: "Financial year to date", last_financial_year: "Last financial year", all: "All-time history", custom: "Custom range" };
export type DateBasis = "received" | "created" | "sent" | "decided";
export const BASIS_LABEL: Record<DateBasis, string> = { received: "Request received date", created: "Bid created date", sent: "Quotation sent date", decided: "Award or closure date" };

const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
/** Resolves a period to [from, to) in UTC, plus the equally long previous period for comparison. fyStartMonth is 1-12 (April = 4), weekStart 0 for Sunday. */
export function resolvePeriod(p: Period, now = new Date(), fyStartMonth = 4, custom?: { from?: string | null; to?: string | null }, weekStart = 1) {
  const today = startOfDay(now);
  const add = (d: Date, days: number) => new Date(d.getTime() + days * 86400000);
  const month = (y: number, m: number) => new Date(Date.UTC(y, m, 1));
  const y = today.getUTCFullYear(), m = today.getUTCMonth();
  let from: Date | null, to: Date | null;
  switch (p) {
    case "today": from = today; to = add(today, 1); break;
    case "yesterday": from = add(today, -1); to = today; break;
    case "this_week": from = add(today, -((today.getUTCDay() + 7 - weekStart) % 7)); to = add(today, 1); break;
    case "last_week": { const mon = add(today, -((today.getUTCDay() + 7 - weekStart) % 7)); from = add(mon, -7); to = mon; break; }
    case "last_7_days": from = add(today, -6); to = add(today, 1); break;
    case "last_30_days": from = add(today, -29); to = add(today, 1); break;
    case "fortnight": from = add(today, -13); to = add(today, 1); break;
    case "this_month": from = month(y, m); to = add(today, 1); break;
    case "last_month": from = month(y, m - 1); to = month(y, m); break;
    case "this_quarter": from = month(y, m - (m % 3)); to = add(today, 1); break;
    case "last_quarter": from = month(y, m - (m % 3) - 3); to = month(y, m - (m % 3)); break;
    case "half_year": from = month(y, m - 5); to = add(today, 1); break;
    case "this_year": from = month(y, 0); to = add(today, 1); break;
    case "last_year": from = month(y - 1, 0); to = month(y, 0); break;
    case "financial_year": { const fy = m >= fyStartMonth - 1 ? y : y - 1; from = month(fy, fyStartMonth - 1); to = add(today, 1); break; }
    case "last_financial_year": { const fy = (m >= fyStartMonth - 1 ? y : y - 1) - 1; from = month(fy, fyStartMonth - 1); to = month(fy + 1, fyStartMonth - 1); break; }
    case "custom": from = custom?.from ? startOfDay(new Date(custom.from)) : null; to = custom?.to ? add(startOfDay(new Date(custom.to)), 1) : null; break;
    default: from = null; to = null;
  }
  const previous = from && to ? { from: new Date(from.getTime() - (to.getTime() - from.getTime())), to: from } : null;
  return { from, to, previous };
}

export type Sensitivity = "selling" | "cost" | "margin";
export type ColType = "text" | "number" | "money" | "percent" | "date" | "hours";
export interface ColumnDef { key: string; label: string; type: ColType; sensitivity?: Sensitivity }
export type Source = "bids" | "rfqs" | "components" | "vendor_quotes" | "purchase_orders" | "negotiations" | "schedules" | "audit" | "followups" | "remarks";

/** Columns each data source offers. Sensitive columns are removed server-side for people without that permission. */
export const SOURCE_COLUMNS: Record<Source, ColumnDef[]> = {
  bids: [
    { key: "ref", label: "Bid", type: "text" }, { key: "title", label: "Title", type: "text" }, { key: "client", label: "Client", type: "text" }, { key: "clientGroup", label: "Client group", type: "text" },
    { key: "category", label: "Category", type: "text" }, { key: "industry", label: "Industry", type: "text" }, { key: "countries", label: "Countries", type: "text" }, { key: "countryCount", label: "Country count", type: "number" },
    { key: "owner", label: "Owner", type: "text" }, { key: "workspace", label: "Team", type: "text" }, { key: "status", label: "Status", type: "text" }, { key: "outcome", label: "Outcome", type: "text" },
    { key: "revision", label: "Revisions", type: "number" }, { key: "currency", label: "Currency", type: "text" },
    { key: "quotedValue", label: "Quoted value", type: "money", sensitivity: "selling" }, { key: "awardedValue", label: "Awarded value", type: "money", sensitivity: "selling" },
    { key: "quotedValueBase", label: "Quoted value (reporting currency)", type: "money", sensitivity: "selling" }, { key: "awardedValueBase", label: "Awarded value (reporting currency)", type: "money", sensitivity: "selling" },
    { key: "lostValue", label: "Lost opportunity value", type: "money", sensitivity: "selling" }, { key: "discount", label: "Discount", type: "money", sensitivity: "selling" },
    { key: "cost", label: "Internal cost", type: "money", sensitivity: "cost" }, { key: "procurementCost", label: "Procurement cost (POs)", type: "money", sensitivity: "cost" },
    { key: "profit", label: "Expected profit", type: "money", sensitivity: "margin" }, { key: "marginPct", label: "Margin %", type: "percent", sensitivity: "margin" },
    { key: "receivedAt", label: "Request received", type: "date" }, { key: "createdAt", label: "Bid created", type: "date" }, { key: "sentAt", label: "Quotation sent", type: "date" }, { key: "decidedAt", label: "Decided", type: "date" },
    { key: "turnaroundHours", label: "Turnaround (h)", type: "hours" }, { key: "responseDays", label: "Client response (days)", type: "number" }, { key: "reason", label: "Won/lost reason", type: "text" },
    { key: "followUps", label: "Follow-ups sent", type: "number" }, { key: "lastRemark", label: "Latest remark", type: "text" }, { key: "projectConverted", label: "Converted to project", type: "text" },
  ],
  rfqs: [
    { key: "ref", label: "Bid", type: "text" }, { key: "title", label: "Title", type: "text" }, { key: "client", label: "Client", type: "text" }, { key: "source", label: "Source", type: "text" }, { key: "priority", label: "Priority", type: "text" },
    { key: "status", label: "Status", type: "text" }, { key: "assignee", label: "Assignee", type: "text" }, { key: "workspace", label: "Team", type: "text" }, { key: "receivedAt", label: "Received", type: "date" }, { key: "dueAt", label: "Due", type: "date" },
    { key: "bids", label: "Bids", type: "number" }, { key: "responseHours", label: "Time to first quotation (h)", type: "hours" },
  ],
  components: [
    { key: "ref", label: "Bid", type: "text" }, { key: "client", label: "Client", type: "text" }, { key: "masterCategory", label: "Master category", type: "text" }, { key: "component", label: "Component", type: "text" },
    { key: "status", label: "Status", type: "text" }, { key: "currency", label: "Currency", type: "text" }, { key: "subtotal", label: "Component subtotal", type: "money", sensitivity: "selling" }, { key: "net", label: "Component net", type: "money", sensitivity: "selling" },
  ],
  vendor_quotes: [
    { key: "rfq", label: "Vendor request", type: "text" }, { key: "bid", label: "Bid", type: "text" }, { key: "vendor", label: "Vendor", type: "text" }, { key: "country", label: "Country", type: "text" }, { key: "status", label: "Invite status", type: "text" },
    { key: "version", label: "Quote version", type: "number" }, { key: "currency", label: "Currency", type: "text" }, { key: "cpi", label: "Price per complete", type: "money", sensitivity: "cost" }, { key: "feasible", label: "Feasible", type: "number" },
    { key: "responseHours", label: "Response time (h)", type: "hours" }, { key: "submittedAt", label: "Submitted", type: "date" },
  ],
  purchase_orders: [
    { key: "ref", label: "PO", type: "text" }, { key: "vendor", label: "Vendor", type: "text" }, { key: "bid", label: "Bid", type: "text" }, { key: "status", label: "Status", type: "text" }, { key: "currency", label: "Currency", type: "text" },
    { key: "total", label: "PO total", type: "money", sensitivity: "cost" }, { key: "invoiced", label: "Invoiced", type: "money", sensitivity: "cost" }, { key: "paid", label: "Paid", type: "money", sensitivity: "cost" }, { key: "issuedAt", label: "Issued", type: "date" }, { key: "delivered", label: "Delivered", type: "number" },
  ],
  negotiations: [
    { key: "bid", label: "Bid", type: "text" }, { key: "scope", label: "With", type: "text" }, { key: "party", label: "Party", type: "text" }, { key: "kind", label: "Entry", type: "text" }, { key: "country", label: "Country", type: "text" },
    { key: "currency", label: "Currency", type: "text" }, { key: "amount", label: "Amount", type: "money", sensitivity: "selling" }, { key: "note", label: "Note", type: "text" }, { key: "createdAt", label: "Date", type: "date" },
  ],
  schedules: [
    { key: "bid", label: "Bid", type: "text" }, { key: "client", label: "Client", type: "text" }, { key: "subject", label: "Subject", type: "text" }, { key: "status", label: "Status", type: "text" }, { key: "sendAt", label: "Send at", type: "date" }, { key: "sentAt", label: "Sent", type: "date" }, { key: "lastError", label: "Problem", type: "text" },
  ],
  audit: [{ key: "at", label: "When", type: "date" }, { key: "user", label: "User", type: "text" }, { key: "action", label: "Action", type: "text" }, { key: "entity", label: "Record", type: "text" }, { key: "ip", label: "IP address", type: "text" }],
  followups: [
    { key: "bid", label: "Bid", type: "text" }, { key: "client", label: "Client", type: "text" }, { key: "step", label: "Step", type: "number" }, { key: "status", label: "Status", type: "text" }, { key: "dueAt", label: "Due", type: "date" }, { key: "sentAt", label: "Sent", type: "date" }, { key: "responded", label: "Client replied", type: "text" },
  ],
  remarks: [{ key: "bid", label: "Bid", type: "text" }, { key: "client", label: "Client", type: "text" }, { key: "kind", label: "Type", type: "text" }, { key: "text", label: "Remark", type: "text" }, { key: "by", label: "By", type: "text" }, { key: "at", label: "Date", type: "date" }],
};

export interface ReportDef { key: string; name: string; group: string; source: Source; description: string; columns?: string[]; preset?: Record<string, string | string[]>; groupBy?: string; basis?: DateBasis; needs?: Sensitivity[] }
const B = ["ref", "title", "client", "category", "owner", "status", "currency", "quotedValue", "awardedValue", "sentAt", "decidedAt"];
/** The report library. Every report runs a real server-side query on the source it names. */
export const REPORTS: ReportDef[] = [
  { key: "rfq_register", name: "Complete bid register", group: "Registers", source: "rfqs", description: "Every request received with assignment, status and response time.", basis: "received" },
  { key: "bid_register", name: "Complete bid register", group: "Registers", source: "bids", description: "One row per bid (revisions are not double counted; mixed-method bids count once)." },
  { key: "client_wise", name: "Client-wise bidding", group: "Performance", source: "bids", description: "Bids, wins and values grouped by client.", groupBy: "client" },
  { key: "weekly", name: "Weekly bidding performance", group: "Performance", source: "bids", description: "Last week's bids and outcomes.", preset: { period: "last_week" }, groupBy: "status" },
  { key: "monthly", name: "Monthly bidding performance", group: "Performance", source: "bids", description: "This month's bids and outcomes.", preset: { period: "this_month" }, groupBy: "status" },
  { key: "quarterly_annual", name: "Quarterly and annual performance", group: "Performance", source: "bids", description: "Financial-year performance by status.", preset: { period: "financial_year" }, groupBy: "status" },
  { key: "won", name: "Won bids", group: "Outcomes", source: "bids", description: "Bids won in full.", preset: { status: ["won"] }, basis: "decided", columns: [...B, "reason"] },
  { key: "lost", name: "Lost bids", group: "Outcomes", source: "bids", description: "Lost bids with reasons and lost value.", preset: { status: ["lost"] }, basis: "decided", columns: [...B, "lostValue", "reason"] },
  { key: "partial", name: "Partial awards", group: "Outcomes", source: "bids", description: "Partially won bids: quoted versus awarded.", preset: { status: ["partially_won"] }, basis: "decided", columns: [...B, "lostValue", "reason"] },
  { key: "reasons", name: "Win/loss reason analysis", group: "Outcomes", source: "bids", description: "Outcomes grouped by stated reason.", preset: { status: ["won", "lost", "partially_won"] }, groupBy: "reason", basis: "decided" },
  { key: "client_feedback", name: "Client feedback and remarks", group: "Outcomes", source: "remarks", description: "Every client remark and internal note recorded on bids." },
  { key: "pending", name: "Pending bids", group: "Pipeline", source: "bids", description: "Bids in progress or with the client.", preset: { status: ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "approval_pending", "approved", "scheduled", "quotation_sent", "awaiting_response", "negotiation", "revised"] } },
  { key: "unanswered", name: "Unanswered historical bids", group: "Pipeline", source: "bids", description: "Quotations sent more than 14 days ago with no client decision.", preset: { status: ["quotation_sent", "awaiting_response"], sentBefore: "14" }, basis: "sent" },
  { key: "followup_performance", name: "Follow-up performance", group: "Pipeline", source: "followups", description: "Follow-ups due, sent, paused by a reply or stopped." },
  { key: "scheduled", name: "Scheduled bids", group: "Pipeline", source: "schedules", description: "Scheduled quotation e-mails and their delivery." },
  { key: "negotiation", name: "Negotiation report", group: "Commercial", source: "negotiations", description: "Client and vendor negotiation entries." },
  { key: "revisions", name: "Quotation revision report", group: "Commercial", source: "bids", description: "Bids with more than one revision.", preset: { minRevision: "2" }, columns: [...B, "revision"] },
  { key: "country", name: "Country-wise performance", group: "Performance", source: "bids", description: "Bids grouped by number of markets and country list.", groupBy: "countries" },
  { key: "industry", name: "Industry-wise performance", group: "Performance", source: "bids", description: "Bids grouped by industry.", groupBy: "industry" },
  { key: "quantitative", name: "Quantitative report", group: "Categories", source: "bids", description: "Quantitative bids only.", preset: { category: ["quantitative"] } },
  { key: "qualitative", name: "Qualitative report", group: "Categories", source: "bids", description: "Qualitative bids only.", preset: { category: ["qualitative"] } },
  { key: "mixed", name: "Mixed-method report", group: "Categories", source: "bids", description: "Bids with both components, counted once.", preset: { category: ["mixed"] } },
  { key: "mixed_components", name: "Mixed-method component analysis", group: "Categories", source: "components", description: "Quantitative and qualitative component values of mixed bids (component level, not added to bid counts)." },
  { key: "other", name: "Other industries report", group: "Categories", source: "bids", description: "Universal industry bids.", preset: { category: ["other"] } },
  { key: "employee", name: "Employee performance", group: "People", source: "bids", description: "Bids, wins and turnaround per owner.", groupBy: "owner" },
  { key: "department", name: "Team performance", group: "People", source: "bids", description: "Bids and outcomes per team.", groupBy: "workspace" },
  { key: "vendor_quotes", name: "Vendor quotations", group: "Procurement", source: "vendor_quotes", description: "Every vendor price received.", needs: ["cost"] },
  { key: "vendor_performance", name: "Vendor performance", group: "Procurement", source: "vendor_quotes", description: "Response and pricing per vendor.", groupBy: "vendor", needs: ["cost"] },
  { key: "procurement_costs", name: "Procurement costs", group: "Procurement", source: "purchase_orders", description: "Purchase orders, invoices and payments.", needs: ["cost"] },
  { key: "pricing", name: "CPI and pricing analysis", group: "Commercial", source: "bids", description: "Quoted values against cost and margin.", needs: ["selling"], columns: ["ref", "client", "category", "countries", "currency", "quotedValue", "cost", "marginPct"] },
  { key: "discounts", name: "Discount analysis", group: "Commercial", source: "bids", description: "Discounts given per bid.", needs: ["selling"], preset: { hasDiscount: "1" }, columns: ["ref", "client", "category", "status", "currency", "quotedValue", "discount"] },
  { key: "margin", name: "Margin and profitability", group: "Commercial", source: "bids", description: "Expected profit and margin by bid.", needs: ["margin"], columns: ["ref", "client", "category", "status", "currency", "quotedValue", "cost", "profit", "marginPct"] },
  { key: "awarded_revenue", name: "Awarded revenue", group: "Commercial", source: "bids", description: "Awarded value by client (awarded, not invoiced or collected).", needs: ["selling"], preset: { status: ["won", "partially_won", "converted_to_project"] }, groupBy: "client", basis: "decided" },
  { key: "lost_value", name: "Lost opportunity value", group: "Commercial", source: "bids", description: "Value of lost quotations and the unawarded part of partial wins.", needs: ["selling"], preset: { status: ["lost", "partially_won"] }, groupBy: "client", basis: "decided" },
  { key: "client_revenue", name: "Client revenue contribution", group: "Commercial", source: "bids", description: "Share of awarded value per client.", needs: ["selling"], preset: { status: ["won", "partially_won", "converted_to_project"] }, groupBy: "client" },
  { key: "response_time", name: "Bid response time", group: "Performance", source: "rfqs", description: "Hours from receiving the request to first quotation sent.", basis: "received" },
  { key: "turnaround", name: "Quotation turnaround time", group: "Performance", source: "bids", description: "Turnaround per bid and owner.", groupBy: "owner", columns: ["ref", "client", "owner", "receivedAt", "sentAt", "turnaroundHours"] },
  { key: "conversion", name: "Bid-to-project conversion", group: "Performance", source: "bids", description: "Won bids and whether they became projects.", preset: { status: ["won", "partially_won", "converted_to_project"] }, columns: [...B, "projectConverted"] },
  { key: "user_activity", name: "User activity", group: "Governance", source: "audit", description: "Sign-ins, changes and exports by user." },
  { key: "executive_summary", name: "Management executive summary", group: "Governance", source: "bids", description: "Headline metrics for the period with comparison to the previous period." },
];

export interface BidMetricRow { status: string; quotedValue?: string | null; awardedValue?: string | null; currency: string; turnaroundHours?: number | null; sent: boolean; followUps?: number; responded?: boolean; projectConverted?: boolean }
/**
 * Headline metrics. Rules:
 * - Win rate = (won + partially won) / (won + partially won + lost). Pending, on hold, cancelled, expired and no-bid are excluded.
 * - Loss rate = lost / the same denominator.
 * - Client response rate = bids with a client decision or negotiation / quotations sent.
 * - Turnaround = average hours from RFQ receipt (or bid creation) to first quotation sent, for sent bids only.
 * - Values are summed per currency; no exchange rates are applied.
 * - Lost value = quoted value of lost bids + (quoted - awarded) of partial wins.
 * - Conversion rate = converted to project / (won + partially won + converted).
 */
export function bidMetrics(rows: BidMetricRow[]) {
  const n = (s: string[]) => rows.filter((r) => s.includes(r.status)).length;
  const won = n(["won"]), partial = n(["partially_won"]), lost = n(["lost"]), converted = n(["converted_to_project"]);
  const decided = won + partial + lost + converted;
  const sent = rows.filter((r) => r.sent).length;
  const responded = rows.filter((r) => r.sent && (r.responded || ["won", "partially_won", "lost", "negotiation", "revised", "converted_to_project"].includes(r.status))).length;
  const tat = rows.map((r) => r.turnaroundHours).filter((x): x is number => typeof x === "number");
  const sum = (pick: (r: BidMetricRow) => string | null | undefined, filter: (r: BidMetricRow) => boolean = () => true) => {
    const by: Record<string, Decimal> = {};
    for (const r of rows.filter(filter)) { const v = pick(r); if (v == null || v === "") continue; by[r.currency] = (by[r.currency] ?? new Decimal(0)).plus(v); }
    return Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.toFixed(2)]));
  };
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
  return {
    total: rows.length, sent, won, partiallyWon: partial, lost, converted,
    pending: n(["draft", "under_analysis", "procurement_pending", "quotation_prepared", "approval_pending", "approved", "scheduled", "quotation_sent", "awaiting_response", "negotiation", "revised"]),
    onHold: n(["on_hold"]), cancelled: n(["cancelled"]), expired: n(["expired"]), noBid: n(["no_bid"]),
    winRate: pct(won + partial + converted, decided), lossRate: pct(lost, decided), responseRate: pct(responded, sent),
    conversionRate: pct(converted, won + partial + converted),
    avgTurnaroundHours: tat.length ? Math.round((tat.reduce((a, b) => a + b, 0) / tat.length) * 10) / 10 : null,
    quoted: sum((r) => r.quotedValue, (r) => r.sent || !!r.quotedValue),
    awarded: sum((r) => r.awardedValue ?? (r.status === "won" || r.status === "converted_to_project" ? r.quotedValue : null), (r) => ["won", "partially_won", "converted_to_project"].includes(r.status)),
    lostValue: sum((r) => (r.status === "lost" ? r.quotedValue : r.status === "partially_won" && r.quotedValue && r.awardedValue ? new Decimal(r.quotedValue).minus(r.awardedValue).toFixed(2) : null), (r) => ["lost", "partially_won"].includes(r.status)),
  };
}

export type Row = Record<string, string | number | null>;
export interface CalcField { key: string; label: string; formula: string }
/** Adds calculated fields to rows. Formulas use the safe formula engine (no code execution). */
export function applyCalculated(rows: Row[], calc: CalcField[]) {
  if (!calc.length) return rows;
  return rows.map((r) => {
    const out = { ...r };
    for (const c of calc) {
      try { out[c.key] = evaluateFormula(c.formula, Object.fromEntries(Object.entries(out).filter(([, v]) => typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v))).map(([k, v]) => [k, Number(v)]))).toDecimalPlaces(4).toNumber(); }
      catch { out[c.key] = null; }
    }
    return out;
  });
}

export function sortRows(rows: Row[], sort: { key: string; dir: "asc" | "desc" }[]) {
  if (!sort.length) return rows;
  return [...rows].sort((a, b) => {
    for (const s of sort) {
      const x = a[s.key], y = b[s.key];
      if (x === y) continue;
      if (x == null) return 1; if (y == null) return -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : !isNaN(Number(x)) && !isNaN(Number(y)) && x !== "" && y !== "" ? Number(x) - Number(y) : String(x).localeCompare(String(y));
      if (c) return s.dir === "desc" ? -c : c;
    }
    return 0;
  });
}

/** Groups rows: counts per group and sums of numeric/money columns per group and currency. */
export function groupRows(rows: Row[], by: string, cols: ColumnDef[]) {
  const groups = new Map<string, Row[]>();
  for (const r of rows) { const k = String(r[by] ?? "—"); groups.set(k, [...(groups.get(k) ?? []), r]); }
  const sumCols = cols.filter((c) => ["number", "money", "hours"].includes(c.type) && c.key !== by);
  return [...groups.entries()].map(([k, rs]) => {
    const out: Row = { [by]: k, count: rs.length };
    for (const c of sumCols) {
      if (c.type === "money") {
        const per: Record<string, Decimal> = {};
        for (const r of rs) if (r[c.key] != null && r[c.key] !== "") per[String(r.currency ?? "")] = (per[String(r.currency ?? "")] ?? new Decimal(0)).plus(String(r[c.key]));
        out[c.key] = Object.entries(per).map(([cur, v]) => `${cur} ${v.toFixed(2)}`.trim()).join(" · ") || null;
      } else if (c.type === "hours") {
        const v = rs.map((r) => r[c.key]).filter((x): x is number => typeof x === "number");
        out[c.key] = v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
      } else {
        out[c.key] = rs.reduce((a, r) => a + (Number(r[c.key]) || 0), 0);
      }
    }
    if (rs.some((r) => "status" in r)) {
      const won = rs.filter((r) => ["won", "partially_won", "converted_to_project"].includes(String(r.status))).length;
      const lost = rs.filter((r) => r.status === "lost").length;
      out.won = won; out.lost = lost; out.winRate = won + lost ? Math.round((won / (won + lost)) * 1000) / 10 : null;
    }
    return out;
  }).sort((a, b) => Number(b.count) - Number(a.count));
}

export const EXPORT_FORMATS = ["xlsx", "csv", "pdf", "html", "json", "zip"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const CATEGORY_KEYS = ["quantitative", "qualitative", "mixed", "other"] as const;
export const CATEGORY_LABEL: Record<string, string> = { quantitative: "Quantitative", qualitative: "Qualitative", mixed: "Both (mixed-method)", other: "Other industries" };
