/**
 * No-code building blocks: industry field definitions, catalog pricing, feasibility, contracts and workflows.
 * Everything here is data plus the safe formula engine: user-provided text is never executed as code.
 */
import Decimal from "decimal.js";
import { evaluateFormula, formulaVariables, parseFormula } from "./formula";

// ------------------------------------------------------------------ Industry configuration studio
export const FIELD_TYPES = ["text", "number", "date", "dropdown", "multiselect", "checkbox", "file", "currency", "percentage", "calculated", "table"] as const;
export type IndustryFieldType = (typeof FIELD_TYPES)[number];
export interface IndustryField {
  key: string; label: string; type: IndustryFieldType; required?: boolean; unit?: string; options?: string[]; min?: number; max?: number; help?: string;
  /** Show only when another field equals a value */
  showIf?: { field: string; equals: string | number | boolean } | null;
  /** Calculated fields */
  formula?: string;
  /** Repeating table columns */
  columns?: { key: string; label: string; type: "text" | "number" }[];
  subcategory?: string;
}
export interface IndustryDef { fields: IndustryField[]; subcategories?: string[]; pricingFormula?: string | null; quotationColumns?: string[]; units?: string[]; approvalThreshold?: number | null }
export type FieldValues = Record<string, unknown>;

const KEY = /^[a-z][a-z0-9_]{0,39}$/;
/** Checks an industry definition before it can be published. */
export function validateIndustryDef(d: IndustryDef): string[] {
  const errs: string[] = [];
  const keys = new Set<string>();
  for (const f of d.fields) {
    if (!KEY.test(f.key)) errs.push(`"${f.key}" is not a valid field key (lowercase letters, digits, underscore)`);
    if (keys.has(f.key)) errs.push(`Field key "${f.key}" is used twice`);
    keys.add(f.key);
    if (!FIELD_TYPES.includes(f.type)) errs.push(`${f.label}: unknown type`);
    if ((f.type === "dropdown" || f.type === "multiselect") && !f.options?.length) errs.push(`${f.label}: add at least one option`);
    if (f.type === "table" && !f.columns?.length) errs.push(`${f.label}: add table columns`);
  }
  const numeric = new Set(d.fields.filter((f) => ["number", "currency", "percentage", "calculated", "checkbox"].includes(f.type)).map((f) => f.key));
  const checkFormula = (label: string, src: string, allowed: Set<string>) => {
    try {
      for (const v of formulaVariables(parseFormula(src))) if (!allowed.has(v)) errs.push(`${label}: "${v}" is not a numeric field`);
    } catch (e) { errs.push(`${label}: ${(e as Error).message}`); }
  };
  for (const f of d.fields) {
    if (f.type === "calculated") { if (!f.formula) errs.push(`${f.label}: formula required`); else checkFormula(f.label, f.formula, new Set([...numeric].filter((k) => k !== f.key))); }
    if (f.showIf && !keys.has(f.showIf.field)) errs.push(`${f.label}: condition refers to unknown field "${f.showIf.field}"`);
  }
  if (d.pricingFormula) checkFormula("Pricing formula", d.pricingFormula, new Set([...numeric, "quantity"]));
  return errs;
}

export function fieldVisible(f: IndustryField, v: FieldValues) {
  return !f.showIf || String(v[f.showIf.field] ?? "") === String(f.showIf.equals);
}

/** Validates values against a definition and computes calculated fields and the pricing formula. */
export function evaluateIndustry(d: IndustryDef, input: FieldValues, quantity = 1) {
  const errors: { field: string; message: string }[] = [];
  const out: FieldValues = {};
  const nums: Record<string, number> = { quantity };
  for (const f of d.fields) {
    if (f.type === "calculated" || !fieldVisible(f, input)) continue;
    const v = input[f.key];
    const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
    if (empty) { if (f.required) errors.push({ field: f.key, message: `${f.label} is required` }); continue; }
    if (["number", "currency", "percentage"].includes(f.type)) {
      const n = Number(v);
      if (!Number.isFinite(n)) { errors.push({ field: f.key, message: `${f.label} must be a number` }); continue; }
      if (f.min != null && n < f.min) errors.push({ field: f.key, message: `${f.label} must be at least ${f.min}` });
      if (f.max != null && n > f.max) errors.push({ field: f.key, message: `${f.label} must be at most ${f.max}` });
      if (f.type === "percentage" && (n < 0 || n > 100)) errors.push({ field: f.key, message: `${f.label} must be between 0 and 100` });
      out[f.key] = n; nums[f.key] = n;
    } else if (f.type === "checkbox") { out[f.key] = !!v; nums[f.key] = v ? 1 : 0; }
    else if (f.type === "dropdown") { if (!f.options?.includes(String(v))) errors.push({ field: f.key, message: `${f.label}: choose a listed option` }); out[f.key] = String(v); }
    else if (f.type === "multiselect") { const arr = (Array.isArray(v) ? v : [v]).map(String); if (arr.some((x) => !f.options?.includes(x))) errors.push({ field: f.key, message: `${f.label}: choose listed options` }); out[f.key] = arr; }
    else if (f.type === "date") { if (isNaN(Date.parse(String(v)))) errors.push({ field: f.key, message: `${f.label} must be a date` }); out[f.key] = String(v).slice(0, 10); }
    else if (f.type === "table") { out[f.key] = (Array.isArray(v) ? v : []).slice(0, 200).map((r) => Object.fromEntries((f.columns ?? []).map((c) => [c.key, c.type === "number" ? Number((r as FieldValues)[c.key]) || 0 : String((r as FieldValues)[c.key] ?? "").slice(0, 500)]))); }
    else out[f.key] = String(v).slice(0, 5000);
  }
  for (const f of d.fields.filter((x) => x.type === "calculated")) {
    try { const n = evaluateFormula(f.formula ?? "0", nums).toDecimalPlaces(4).toNumber(); out[f.key] = n; nums[f.key] = n; }
    catch (e) { errors.push({ field: f.key, message: `${f.label}: ${(e as Error).message}` }); }
  }
  let price: string | null = null;
  if (d.pricingFormula) { try { price = evaluateFormula(d.pricingFormula, nums).toDecimalPlaces(4).toFixed(2); } catch (e) { errors.push({ field: "pricing", message: (e as Error).message }); } }
  return { values: out, errors, price };
}

// ------------------------------------------------------------------ Product and service catalog
export const CATALOG_KINDS = ["PRODUCT", "SERVICE", "BUNDLE", "ADDON", "SUBSCRIPTION", "PACKAGE"] as const;
export interface PriceTier { minQty: number; price: string }
/** Unit selling price for a quantity: the highest tier whose minimum is met, otherwise the base price. */
export function tierPrice(base: string, tiers: PriceTier[], qty: number) {
  const t = [...tiers].filter((x) => qty >= x.minQty).sort((a, b) => b.minQty - a.minQty)[0];
  const unit = new Decimal(t ? t.price : base);
  return { unit: unit.toFixed(2), total: unit.times(qty).toFixed(2), tier: t ?? null };
}
/** Bundle price: sum of components (unit × qty) less a bundle discount percent. */
export function bundlePrice(items: { unit: string; qty: number }[], discountPct = 0) {
  const gross = items.reduce((s, i) => s.plus(new Decimal(i.unit).times(i.qty)), new Decimal(0));
  return gross.times(new Decimal(100).minus(discountPct)).div(100).toFixed(2);
}

// ------------------------------------------------------------------ Feasibility
export interface FeasibilityInput { country: string; required: number; internal: number; vendors: { name: string; feasible: number }[]; overlapPct: number }
/**
 * Hybrid feasibility: internal capacity plus vendor capacity, reduced for audience overlap.
 * Vendor feasibility is never simply added: the largest vendor counts in full, every other vendor is reduced by the overlap percentage.
 */
export function feasibility(r: FeasibilityInput) {
  const sorted = [...r.vendors].filter((v) => v.feasible > 0).sort((a, b) => b.feasible - a.feasible);
  const ov = Math.min(100, Math.max(0, r.overlapPct)) / 100;
  const vendorNet = sorted.reduce((s, v, i) => s + (i === 0 ? v.feasible : v.feasible * (1 - ov)), 0);
  const vendorGross = sorted.reduce((s, v) => s + v.feasible, 0);
  const total = Math.round(r.internal + vendorNet * (r.internal > 0 ? 1 - ov : 1));
  const coverage = r.required > 0 ? Math.round((total / r.required) * 1000) / 10 : null;
  const risk = coverage == null ? "unknown" : coverage >= 130 ? "low" : coverage >= 100 ? "medium" : "high";
  const recommendation = r.required <= 0 ? "Enter the required sample." : r.internal >= r.required * 1.2 ? "Internal supply is sufficient." : r.internal > 0 && total >= r.required ? "Hybrid: internal supply plus the top vendor(s)." : total >= r.required ? "External vendors are needed." : "Not feasible at this sample size: reduce the sample, relax quotas or add vendors.";
  return { country: r.country, required: r.required, internal: r.internal, vendorGross, vendorNet: Math.round(vendorNet), total, coverage, risk, recommendation };
}

// ------------------------------------------------------------------ Contracts
export const CONTRACT_TYPES = { NDA: "Non-disclosure agreement", MSA: "Master services agreement", CLIENT_AGREEMENT: "Client agreement", VENDOR_AGREEMENT: "Vendor agreement", RATE_AGREEMENT: "Rate agreement", SERVICE: "Service contract", SOW: "Statement of work" } as const;
export type ContractType = keyof typeof CONTRACT_TYPES;
export function contractState(c: { status: string; endDate?: string | Date | null; renewalDate?: string | Date | null }, now = new Date(), alertDays = 30) {
  if (["DRAFT", "PENDING_APPROVAL", "TERMINATED"].includes(c.status)) return c.status;
  const end = c.endDate ? new Date(c.endDate) : null;
  if (end && end < now) return "EXPIRED";
  const renew = c.renewalDate ? new Date(c.renewalDate) : end;
  if (renew && renew.getTime() - now.getTime() < alertDays * 86400_000) return "EXPIRING";
  return "ACTIVE";
}

// ------------------------------------------------------------------ Workflow automation
export const WORKFLOW_TRIGGERS = {
  "rfq.created": "New request received", "bid.created": "Bid created", "bid.status_changed": "Bid stage changed", "approval.requested": "Approval requested",
  "quotation.sent": "Quotation sent", "client.replied": "Client replied", "bid.won": "Bid won or partially won", "bid.lost": "Bid lost", "schedule.daily": "Every day at a set time",
} as const;
export type WorkflowTrigger = keyof typeof WORKFLOW_TRIGGERS;
export const WORKFLOW_ACTIONS = {
  condition: "If (condition)", notify: "Send notification", assign: "Assign owner", set_status: "Change stage", delay: "Wait",
  start_followup: "Start follow-up", request_approval: "Request approval", generate_report: "Generate report", add_remark: "Add remark",
} as const;
export type WorkflowActionType = keyof typeof WORKFLOW_ACTIONS;
export interface WorkflowStep { id: string; type: WorkflowActionType; config: Record<string, unknown> }
export const CONDITION_FIELDS = ["status", "category", "priority", "client", "industry", "countryCount", "quotedValue", "classification", "source"] as const;
export const CONDITION_OPS = ["equals", "not_equals", "contains", "gt", "lt", "in"] as const;

export function checkCondition(ctx: Record<string, unknown>, c: { field?: unknown; op?: unknown; value?: unknown }) {
  const v = ctx[String(c.field)];
  const want = c.value;
  switch (c.op) {
    case "equals": return String(v ?? "") === String(want ?? "");
    case "not_equals": return String(v ?? "") !== String(want ?? "");
    case "contains": return String(v ?? "").toLowerCase().includes(String(want ?? "").toLowerCase());
    case "gt": return Number(v) > Number(want);
    case "lt": return Number(v) < Number(want);
    case "in": return String(want ?? "").split(",").map((s) => s.trim()).includes(String(v ?? ""));
    default: return false;
  }
}

export function validateWorkflow(trigger: string, steps: WorkflowStep[], config: Record<string, unknown> = {}): string[] {
  const errs: string[] = [];
  if (!(trigger in WORKFLOW_TRIGGERS)) errs.push("Choose a trigger");
  if (trigger === "schedule.daily" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(config.time ?? ""))) errs.push("Daily workflows need a time (HH:MM)");
  if (!steps.length) errs.push("Add at least one step");
  if (steps.length > 25) errs.push("At most 25 steps");
  steps.forEach((s, i) => {
    const n = `Step ${i + 1}`;
    if (!(s.type in WORKFLOW_ACTIONS)) errs.push(`${n}: unknown action`);
    if (s.type === "condition" && (!CONDITION_FIELDS.includes(s.config.field as never) || !CONDITION_OPS.includes(s.config.op as never))) errs.push(`${n}: complete the condition`);
    if (s.type === "delay" && !(Number(s.config.hours) > 0 && Number(s.config.hours) <= 24 * 30)) errs.push(`${n}: wait between 1 hour and 30 days`);
    if (s.type === "notify" && !["owner", "managers", "super_admins", "user"].includes(String(s.config.to))) errs.push(`${n}: choose who to notify`);
    if (s.type === "notify" && !String(s.config.message ?? "").trim()) errs.push(`${n}: write the message`);
    if (s.type === "assign" && !s.config.userId) errs.push(`${n}: choose a person`);
    if (s.type === "set_status" && !s.config.to) errs.push(`${n}: choose a stage`);
    if (s.type === "generate_report" && !s.config.reportKey) errs.push(`${n}: choose a report`);
    if (s.type === "add_remark" && !String(s.config.text ?? "").trim()) errs.push(`${n}: write the remark`);
    if (["set_status", "assign", "start_followup", "request_approval", "add_remark"].includes(s.type) && trigger === "schedule.daily") errs.push(`${n}: needs a bid, so it cannot run on a daily schedule`);
  });
  return errs;
}
