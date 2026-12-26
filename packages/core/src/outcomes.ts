import Decimal from "decimal.js";

/** Structured won / lost / no-bid reasons (spec section 52). */
export const WON_REASONS = {
  competitive_pricing: "Competitive pricing", strong_feasibility: "Strong feasibility", fast_turnaround: "Fast turnaround",
  client_relationship: "Client relationship", service_quality: "Service quality", geographic_coverage: "Geographic coverage",
  technical_capabilities: "Technical capabilities", better_terms: "Better commercial terms", previous_performance: "Previous performance",
  client_preference: "Client preference",
} as const;
export const LOST_REASONS = {
  high_pricing: "Price too high", vendor_cost_high: "Vendor costing too expensive", competitor_selected: "Competitor selected", low_feasibility: "Insufficient feasibility", project_cancelled: "Client cancelled the project",
  budget_constraints: "Budget limitations", late_submission: "Delayed quotation submission", incomplete_requirements: "Incomplete requirements", timeline_mismatch: "Timeline mismatch", quality_concerns: "Quality concerns", country_limitations: "Country limitations",
  technical_limitations: "Technical limitations", payment_terms: "Payment terms", commercial_terms: "Commercial terms", client_preference: "Client preference",
  other: "Other",
} as const;
export const NO_BID_REASONS = {
  low_feasibility: "Low feasibility", timeline_mismatch: "Timeline mismatch", below_minimum: "Below our minimum value", country_limitations: "Country limitations",
  technical_limitations: "Technical limitations", capacity: "No capacity", commercial_terms: "Commercial terms", other: "Other",
} as const;

export type OutcomeKind = "won" | "lost" | "no_bid";
export const outcomeKind = (status: string): OutcomeKind | null =>
  ["won", "partially_won", "converted_to_project"].includes(status) ? "won" : status === "lost" ? "lost" : status === "no_bid" ? "no_bid" : null;
export const reasonList = (k: OutcomeKind): Record<string, string> => (k === "won" ? WON_REASONS : k === "lost" ? LOST_REASONS : NO_BID_REASONS);

export interface Outcome {
  primary: string | null;           // a key from the list, or "custom"
  secondary: string[];              // more keys from the same list
  custom: string | null;            // free text when primary is "custom" or extra custom reasons
  notDisclosed: boolean;            // client did not say why
  clientCommunication: string | null; // what the client said (pasted or summarised)
  internalAnalysis: string | null;
  competitor: string | null;
}

/** Validates and normalises an outcome. Returns the problems found, or the cleaned outcome. */
export function checkOutcome(kind: OutcomeKind, o: Partial<Outcome>): { ok: true; outcome: Outcome; label: string } | { ok: false; errors: { path: string; message: string }[] } {
  const list = reasonList(kind);
  const errors: { path: string; message: string }[] = [];
  const notDisclosed = !!o.notDisclosed;
  const primary = o.primary ?? null;
  const custom = o.custom?.trim() || null;
  if (!notDisclosed && !primary) errors.push({ path: "primary", message: "Choose the main reason, or tick 'Reason not disclosed'" });
  if (primary && primary !== "custom" && !(primary in list)) errors.push({ path: "primary", message: "Unknown reason" });
  if (primary === "custom" && !custom) errors.push({ path: "custom", message: "Describe the reason" });
  const secondary = [...new Set((o.secondary ?? []).filter((s) => s !== primary))];
  for (const s of secondary) if (!(s in list)) errors.push({ path: "secondary", message: `Unknown reason: ${s}` });
  if (errors.length) return { ok: false, errors };
  const outcome: Outcome = {
    primary: notDisclosed && !primary ? null : primary, secondary, custom, notDisclosed,
    clientCommunication: o.clientCommunication?.trim() || null, internalAnalysis: o.internalAnalysis?.trim() || null, competitor: o.competitor?.trim() || null,
  };
  return { ok: true, outcome, label: outcomeLabel(kind, outcome) };
}

export function outcomeLabel(kind: OutcomeKind, o: Outcome): string {
  const list = reasonList(kind);
  if (!o.primary) return "Reason not disclosed";
  return o.primary === "custom" ? o.custom ?? "Other" : list[o.primary] ?? o.primary;
}

/** One line of a partial award: a country (or other scope unit) with what was quoted and what was awarded. */
export interface AwardLine { scope: string; level: "country" | "line" | "quota" | "methodology"; quotedSample: number | null; awardedSample: number | null; quotedValue: string | null; awardedValue: string | null }

export function awardSummary(lines: AwardLine[]) {
  let qv = new Decimal(0), av = new Decimal(0), qs = 0, as = 0;
  const errors: string[] = [];
  for (const l of lines) {
    if (l.awardedSample !== null && l.quotedSample !== null && l.awardedSample > l.quotedSample) errors.push(`${l.scope}: awarded sample is more than quoted`);
    if (l.awardedSample !== null && l.awardedSample < 0) errors.push(`${l.scope}: awarded sample cannot be negative`);
    if (l.awardedValue !== null && new Decimal(l.awardedValue).lt(0)) errors.push(`${l.scope}: awarded value cannot be negative`);
    if (l.quotedValue) qv = qv.add(l.quotedValue);
    if (l.awardedValue) av = av.add(l.awardedValue);
    qs += l.quotedSample ?? 0; as += l.awardedSample ?? 0;
  }
  const awardedScopes = lines.filter((l) => (l.awardedSample ?? 0) > 0 || new Decimal(l.awardedValue ?? 0).gt(0)).map((l) => l.scope);
  const unawardedScopes = lines.filter((l) => !awardedScopes.includes(l.scope)).map((l) => l.scope);
  return {
    errors, quotedValue: qv.toFixed(2), awardedValue: av.toFixed(2), unawardedValue: Decimal.max(qv.sub(av), 0).toFixed(2),
    quotedSample: qs, awardedSample: as, unawardedSample: Math.max(qs - as, 0), awardedScopes, unawardedScopes,
    awardRate: qv.gt(0) ? av.div(qv).mul(100).toDecimalPlaces(1).toNumber() : null,
  };
}

/** Rule-based reason suggestions from client text. Always shown as estimates; never saved without a person choosing them. */
const CUES: [OutcomeKind[], string, RegExp][] = [
  [["lost"], "high_pricing", /\b(too (expensive|high)|over (our )?budget|cheaper|lower (price|quote|cpi)|price (was|is) (high|higher)|costly)\b/i],
  [["lost"], "vendor_cost_high", /\b((vendor|supplier|fieldwork|purchase) (cost|costs|costing|price|prices) (was|were|is|are)? ?(too )?(high|expensive))\b/i],
  [["lost"], "incomplete_requirements", /\b((requirements?|brief|specifications?) (was|were|is|are) (incomplete|unclear|missing))\b/i],
  [["lost"], "budget_constraints", /\b(budget (cut|constraint|freeze|was reduced)|no budget|funding)\b/i],
  [["lost"], "competitor_selected", /\b(another (vendor|supplier|agency|partner)|went with|chose|selected (a|another)|competitor)\b/i],
  [["lost", "no_bid"], "timeline_mismatch", /\b(timeline|too late|deadline|turnaround|could not wait|needed it (sooner|earlier))\b/i],
  [["lost"], "late_submission", /\b(submitted late|after the deadline|received (it )?late)\b/i],
  [["lost", "no_bid"], "low_feasibility", /\b(feasib|incidence|could not (reach|deliver)|not enough (sample|respondents))\b/i],
  [["lost"], "quality_concerns", /\b(quality|data concerns|previous issues)\b/i],
  [["lost"], "project_cancelled", /\b(project (was )?(cancel|on hold|postponed|shelved)|no longer (going ahead|needed))\b/i],
  [["lost"], "payment_terms", /\bpayment terms?\b/i],
  [["won"], "competitive_pricing", /\b(best (price|value)|competitive|good price|within budget)\b/i],
  [["won"], "fast_turnaround", /\b(quick|fast) (turnaround|response|delivery)\b/i],
  [["won"], "geographic_coverage", /\b(coverage|all (the )?countries|markets you cover)\b/i],
  [["won"], "previous_performance", /\b(last (project|time)|worked well before|previous work)\b/i],
  [["won"], "strong_feasibility", /\b(feasibility|you can deliver|confident in (the )?sample)\b/i],
];
export function suggestOutcomeReasons(kind: OutcomeKind, texts: string[]): { reason: string; label: string; evidence: string }[] {
  const out: { reason: string; label: string; evidence: string }[] = [];
  const list = reasonList(kind);
  for (const [kinds, key, re] of CUES) {
    if (!kinds.includes(kind) || !(key in list)) continue;
    for (const t of texts) {
      const m = t.match(re);
      if (m) { const i = m.index ?? 0; out.push({ reason: key, label: list[key], evidence: t.slice(Math.max(0, i - 50), i + m[0].length + 50).replace(/\s+/g, " ").trim() }); break; }
    }
  }
  return out;
}
