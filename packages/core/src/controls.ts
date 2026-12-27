import type { AccessAction } from "./accessActions";
import { actionsAt } from "./accessActions";
import { minLevel, type AccessLevel, type ConsoleFeature, type RoleLevel } from "./permissions";

/**
 * The Console Admin's rules for everything in the application.
 *
 * The feature registry (registry.generated.ts, written from the source code) says what there is. A rule says what happens
 * with one thing for somebody: everyone, the companies on a plan, one company, one workspace, one role or one person.
 * This file works out what applies; apps/api/src/controls keeps the rules and enforces them. docs/FEATURE-CONTROL.md
 */
export const NODE_KINDS = ["module", "feature", "section", "entry", "page", "form", "field", "widget", "list", "operation"] as const;
export type NodeKind = (typeof NODE_KINDS)[number];
/** From the widest to the narrowest. */
export const CONTROL_SCOPES = ["GLOBAL", "PLAN", "TENANT", "WORKSPACE", "ROLE", "USER"] as const;
export type ControlScope = (typeof CONTROL_SCOPES)[number];
/** on: allowed. off: not there. locked: seen with a lock, cannot be used. readonly: can be looked at, not changed. */
export const CONTROL_STATES = ["on", "readonly", "locked", "off"] as const;
export type ControlState = (typeof CONTROL_STATES)[number];

/** What a rule can say. Not every part fits every kind, see `allowedParts`. */
export interface Effect {
  state?: ControlState;
  label?: string; hint?: string; order?: number;
  required?: boolean; default?: string; min?: number; max?: number; minLength?: number; maxLength?: number; pattern?: string; patternText?: string;
  /** Features: how far it goes at most, or how far a person gets it when the Console gives it to them */
  level?: AccessLevel; actions?: AccessAction[];
}
export interface ControlRule {
  id: string; node: string; scope: ControlScope; tenantId: string | null; target: string | null; effect: Effect;
  /** Narrower rules cannot open again what this rule closes */
  strict: boolean; startsAt: Date | string | null; until: Date | string | null;
}
/** For whom the rules are worked out. `workspaces`: the person's own workspace and those above it. */
export interface ControlViewer { tenantId: string | null; planId: string | null; workspaces: string[]; role: RoleLevel; userId: string | null }

export interface ManifestOperation { method: string; path: string; kind: "app" | "console" | "public"; feature?: string; area: string; body?: string[]; /** The pages that use it, when nothing else does */ pages?: string[] }
export interface ManifestField { id: string; label: string; prop?: string; list?: string; must?: boolean; control?: string; /** "PATCH /companies/:id taxId": where the value is saved, and under which name */ saves?: string[] }
export interface Manifest {
  menu: { key: string; kind: "section" | "entry"; name: string; parent: string | null }[];
  pages: { path: string; name: string; entry: string | null; features: string[]; needs: string[]; also: string[]; deep: boolean; under?: string | null }[];
  forms: { key: string; name: string; pages: string[]; outside: boolean; shell: boolean; sends?: string[]; fields: ManifestField[] }[];
  widgets: { key: string; id: string; name: string }[];
  operations: ManifestOperation[];
}

/** The part of a field's name behind its form. The build uses the same rule (packages/core/registry/fields.cjs). */
export const fieldSlug = (s: string) => s.normalize("NFKD").replace(/['’]/g, "").replace(/\s*(\*|\(optional\))$/i, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase().slice(0, 60);

export const PARTS: Record<NodeKind, { states: ControlState[]; parts: (keyof Effect)[] }> = {
  module: { states: ["on", "readonly", "locked", "off"], parts: [] },
  feature: { states: ["on", "readonly", "locked", "off"], parts: ["level", "actions"] },
  section: { states: ["on", "off"], parts: ["label", "order"] },
  entry: { states: ["on", "locked", "off"], parts: ["label", "order"] },
  page: { states: ["on", "readonly", "locked", "off"], parts: ["label", "order"] },
  form: { states: ["on", "readonly", "off"], parts: [] },
  field: { states: ["on", "readonly", "off"], parts: ["label", "hint", "required", "default", "min", "max", "minLength", "maxLength", "pattern", "patternText"] },
  widget: { states: ["on", "off"], parts: ["label"] },
  list: { states: ["on", "readonly", "off"], parts: ["label"] },
  operation: { states: ["on", "off"], parts: [] },
};

const at = (d: Date | string | null) => (d ? +new Date(d) : null);
export const ruleActive = (r: Pick<ControlRule, "startsAt" | "until">, now = Date.now()) => (at(r.startsAt) ?? 0) <= now && (at(r.until) ?? Infinity) > now;
export function ruleFits(r: Pick<ControlRule, "scope" | "tenantId" | "target">, v: ControlViewer): boolean {
  if (r.tenantId && r.tenantId !== v.tenantId) return false;
  switch (r.scope) {
    case "GLOBAL": case "TENANT": return true;
    case "PLAN": return !!v.planId && r.target === v.planId;
    case "WORKSPACE": return !!r.target && v.workspaces.includes(r.target);
    case "ROLE": return r.target === v.role;
    case "USER": return !!v.userId && r.target === v.userId;
  }
}
/** How narrow a rule is. A role in every company stands before one company; a role of one company behind its workspaces. */
export const narrowness = (r: Pick<ControlRule, "scope" | "tenantId">) => ({ GLOBAL: 0, PLAN: 1, ROLE: r.tenantId ? 5 : 2, TENANT: 3, WORKSPACE: 4, USER: 6 })[r.scope];
const RANK: Record<ControlState, number> = { on: 0, readonly: 1, locked: 2, off: 3 };
export const stricter = (a: ControlState = "on", b: ControlState = "on"): ControlState => (RANK[a] >= RANK[b] ? a : b);

export interface Resolved extends Effect { state: ControlState; /** The rule that decided the state */ by?: Pick<ControlRule, "id" | "scope" | "tenantId" | "target" | "until">; /** Opened for this workspace, role or person by a rule of its own */ given?: boolean }

/** The rules of one node put together: the narrowest one counts, except where a wider one is strict. */
export function settleRules(rules: ControlRule[], v: ControlViewer, now = Date.now()): Resolved | null {
  const fit = rules.filter((r) => ruleFits(r, v) && ruleActive(r, now)).sort((a, b) => narrowness(a) - narrowness(b));
  if (!fit.length) return null;
  const out: Resolved = { state: "on" }; let floor: ControlState = "on";
  for (const r of fit) {
    const { state, ...rest } = r.effect;
    for (const [k, x] of Object.entries(rest)) if (x !== undefined && x !== null) (out as unknown as Record<string, unknown>)[k] = x;
    if (!state) continue;
    const next = stricter(floor, state);
    if (next !== out.state || next === state) { out.state = next; if (next === state) out.by = { id: r.id, scope: r.scope, tenantId: r.tenantId, target: r.target, until: r.until }; }
    out.given = next === "on" && narrowness(r) >= 4;
    if (r.strict && state !== "on") floor = next;
  }
  return out;
}

export type RuleIndex = Map<string, ControlRule[]>;
export const indexRules = (rules: ControlRule[]): RuleIndex => { const m: RuleIndex = new Map(); for (const r of rules) { const l = m.get(r.node); if (l) l.push(r); else m.set(r.node, [r]); } return m; };

/** Why something is closed, for the person who meets it. */
const REASON: Record<ControlState, string> = { on: "", readonly: "Read only, set by the platform", locked: "Locked by the platform", off: "Switched off by the platform" };

export interface ControlledCatalog { catalog: ConsoleFeature[]; /** Features the Console opened for exactly this workspace, role or person */ given: Record<string, { level: AccessLevel; actions?: AccessAction[] }>; /** Features a rule adds to a company or plan, for a time for example */ opened: string[] }
/** The feature library as the Console's rules leave it for one viewer. */
export function controlledCatalog(catalog: ConsoleFeature[], index: RuleIndex, v: ControlViewer, now = Date.now()): ControlledCatalog {
  const given: ControlledCatalog["given"] = {}, opened: string[] = [];
  if (!index.size) return { catalog, given, opened };
  const modules = new Map<string, Resolved | null>();
  const out = catalog.map((f) => {
    if (!modules.has(f.module)) modules.set(f.module, settleRules(index.get(`module:${f.module}`) ?? [], v, now));
    const m = modules.get(f.module), own = settleRules(index.get(`feature:${f.key}`) ?? [], v, now);
    if (!m && !own) return f;
    const state = stricter(m?.state, own?.state); let next = f;
    if (state === "off") return { ...f, enabled: false };
    if (state === "locked") return { ...f, locked: true };
    if (state === "readonly") next = { ...next, maxLevel: minLevel(next.maxLevel, "view") };
    if (own?.level && !own.given) next = { ...next, maxLevel: minLevel(next.maxLevel, own.level) };
    if (own?.actions && !own.given) next = { ...next, only: own.actions.filter((a) => actionsAt(f.key, next.maxLevel).includes(a) && (!f.only || f.only.includes(a))) };
    if (own?.state === "on" && (own.by?.scope === "PLAN" || own.by?.scope === "TENANT")) opened.push(f.key);
    if (own?.given && f.enabled && !f.locked) given[f.key] = { level: minLevel(own.level ?? next.maxLevel, next.maxLevel), ...(own.actions ? { actions: own.actions } : {}) };
    return next;
  });
  return { catalog: out, given, opened };
}

/** What the web application needs to know: only what differs from the way it was built. */
export interface ControlView { menu: Record<string, Effect>; pages: Record<string, Effect>; forms: Record<string, Effect>; fields: Record<string, Effect>; widgets: Record<string, Effect>; lists: Record<string, Effect> }
export const EMPTY_VIEW: ControlView = { menu: {}, pages: {}, forms: {}, fields: {}, widgets: {}, lists: {} };
export interface ControlFieldRule { path: string[]; label: string; effect: Effect }
export interface OperationRules { off?: string; fields: ControlFieldRule[] }

/** Addresses that take a whole form with PUT and still leave alone what is not sent. Checked by reading their handlers. */
const KEEPS_REST = new Set(["PUT /company/profile"]);

/** Looks things up in the registry quickly. Built once when the server starts. */
export class ControlMap {
  readonly pages = new Map<string, Manifest["pages"][number]>();
  readonly operations = new Map<string, ManifestOperation>();
  readonly fields = new Map<string, { field: ManifestField; form: Manifest["forms"][number] }>();
  private savedBy = new Map<string, string[]>();
  private formsOf = new Map<string, Set<string>>();
  private menuParent = new Map<string, string | null>();
  constructor(readonly manifest: Manifest) {
    for (const p of manifest.pages) this.pages.set(p.path, p);
    for (const o of manifest.operations) this.operations.set(`${o.method} ${o.path}`, o);
    for (const m of manifest.menu) this.menuParent.set(m.key, m.parent);
    for (const form of manifest.forms) { for (const o of form.sends ?? []) this.formsOf.set(o, (this.formsOf.get(o) ?? new Set()).add(form.key)); for (const field of form.fields) if (!this.fields.has(field.id)) { this.fields.set(field.id, { field, form }); for (const s of field.saves ?? []) this.savedBy.set(s, [...(this.savedBy.get(s) ?? []), field.id]); } }
  }
  /** "" when it may be left out, "=" when a usual value is stored instead, "!" when the program needs it. */
  need(save: string): "" | "=" | "!" { const [m, p, k] = save.split(" "); const b = this.operations.get(`${m} ${p}`)?.body ?? []; return b.includes(`${k}?`) ? "" : b.includes(`${k}=`) ? "=" : "!"; }
  static changes = (save: string) => !save.startsWith("POST ") || save.split(" ")[1].includes(":");
  /** Whether leaving a value out keeps what is stored. A PUT replaces the whole thing, and so does a list of rows, unless we know better. */
  private keeps(save: string) { const [m, p, k] = save.split(" "); return this.need(save) === "" && (m === "POST" || (!k.includes(".") && (m === "PATCH" || KEEPS_REST.has(`${m} ${p}`)))); }
  /** Other fields through which the same value is saved. A rule about the value counts for them as well. */
  siblings(id: string): string[] { return [...new Set((this.fields.get(id)?.field.saves ?? []).flatMap((s) => this.savedBy.get(s) ?? []))].filter((x) => x !== id); }
  /**
   * Why a field cannot be hidden or locked alone: some details are always saved together with the rest of their form, so
   * leaving one out would empty it. The form as a whole can be made read-only instead.
   */
  fixed(id: string): string | null {
    const f = this.fields.get(id); if (!f) return null;
    const tied = (f.field.saves ?? []).find((s) => ControlMap.changes(s) && !this.keeps(s)); if (!tied) return null;
    return `"${f.field.label}" is always saved together with the rest of "${f.form.name}", so it cannot be hidden or locked alone. Make the whole form read only instead.`;
  }
  /** Needed when a new record is saved: hiding the field takes a usual value. */
  neededForNew = (id: string) => (this.fields.get(id)?.field.saves ?? []).some((s) => !ControlMap.changes(s) && this.need(s) === "!");

  view(index: RuleIndex, v: ControlViewer, now = Date.now()): ControlView {
    const out: ControlView = { menu: {}, pages: {}, forms: {}, fields: {}, widgets: {}, lists: {} };
    const into: Record<string, keyof ControlView> = { section: "menu", entry: "menu", page: "pages", form: "forms", field: "fields", widget: "widgets", list: "lists" };
    for (const [node, rules] of index) {
      const i = node.indexOf(":"), part = into[node.slice(0, i)]; if (!part) continue;
      const r = settleRules(rules, v, now); if (!r) continue; const { by: _b, given: _g, state, ...more } = r; const effect: Effect = state === "on" ? more : { state, ...more };
      if (Object.keys(effect).length) out[part][node.slice(i + 1)] = effect;
    }
    for (const [id, e] of Object.entries(out.fields)) {
      const { label: _l, hint: _h, order: _o, ...value } = e; if (!Object.keys(value).length) continue;
      for (const s of this.siblings(id)) if (!index.has(`field:${s}`)) out.fields[s] = { ...value, ...out.fields[s] };
    }
    return out;
  }
  /** The state of a page with that of its place in the menu, and of the page it lies below. */
  pageState(view: ControlView, path: string, depth = 0): ControlState {
    const p = this.pages.get(path); let s = view.pages[path]?.state ?? "on"; if (!p) return s;
    for (let k = p.entry; k; k = this.menuParent.get(k) ?? null) s = stricter(s, view.menu[k]?.state);
    return p.under && depth < 3 ? stricter(s, this.pageState(view, p.under, depth + 1)) : s;
  }
  /** What the rules mean for the API: operations that are closed and fields that are checked in what is sent. */
  operationsFor(index: RuleIndex, v: ControlViewer, view: ControlView, now = Date.now()): Map<string, OperationRules> {
    const out = new Map<string, OperationRules>(); const of = (o: string) => { const x = out.get(o) ?? { fields: [] }; out.set(o, x); return x; };
    if (!index.size) return out;
    for (const [node, rules] of index) if (node.startsWith("operation:")) { const r = settleRules(rules, v, now); if (r && r.state !== "on") of(node.slice(10)).off = "This action is switched off by the platform"; }
    if (Object.keys(view.pages).length || Object.keys(view.menu).length) {
      const states = new Map(this.manifest.pages.map((p) => [p.path, this.pageState(view, p.path)]));
      // An address stops when every page that uses it is closed, so a page that is still open keeps working
      for (const op of this.manifest.operations) {
        const at = op.pages?.map((p) => states.get(p) ?? "on"); if (!at?.length) continue; const least = at.reduce((a, b) => (RANK[a] <= RANK[b] ? a : b));
        if (least === "on" || (least === "readonly" && op.method === "GET")) continue; const page = this.pages.get(op.pages![at.indexOf(least)])!;
        of(`${op.method} ${op.path}`).off ??= `"${view.pages[page.path]?.label ?? page.name}" is ${least === "readonly" ? "read only" : least === "locked" ? "locked" : "switched off"}, set by the platform`;
      }
    }
    const closed = (key: string) => ["off", "locked", "readonly"].includes(view.forms[key]?.state ?? "on");
    for (const key of Object.keys(view.forms)) if (closed(key)) for (const o of this.manifest.forms.find((f) => f.key === key)?.sends ?? [])
      // Another open form may save at the same address; then only the fields of the closed one are refused
      if ([...(this.formsOf.get(o) ?? [])].every(closed)) of(o).off ??= `This form is ${view.forms[key].state === "readonly" ? "read only" : "switched off"}, set by the platform`;
    for (const [id, effect] of Object.entries(view.fields)) { const f = this.fields.get(id); for (const s of f?.field.saves ?? []) { const [m, p, k] = s.split(" "); of(`${m} ${p}`).fields.push({ path: k.split("."), label: effect.label ?? f!.field.label, effect }); } }
    return out;
  }
}

const blank = (x: unknown) => x === undefined || x === null || (typeof x === "string" && !x.trim()) || (Array.isArray(x) && !x.length);
const typed = (text: string, like: unknown): unknown => (typeof like === "number" ? Number(text) : typeof like === "boolean" ? text === "true" : Array.isArray(like) ? text.split(",").map((s) => s.trim()).filter(Boolean) : text);
/** A pattern the Console wrote. Long texts and patterns are refused before they can keep the server busy. */
export function patternProblem(p: string): string | null { if (p.length > 120) return "Use at most 120 characters"; if (/\([^)]*[+*}][^)]*\)\s*[+*{]/.test(p) || /\\\d/.test(p)) return "This pattern could take too long to check. Write it without repeated groups"; try { new RegExp(p, "u"); return null; } catch { return "This is not a valid pattern"; } }

/**
 * Checks what was sent against the Console's rules for its fields, and changes it where the rules say so. A hidden or locked
 * field is taken out, so the stored value stays; a new record gets the usual value. Returns what is wrong.
 */
export function applyFieldRules(body: unknown, rules: ControlFieldRule[], creating: boolean): { path: string; message: string }[] {
  const bad: { path: string; message: string }[] = [];
  const visit = (box: unknown, path: string[], done: string[], r: ControlFieldRule) => {
    if (!box || typeof box !== "object") return; const [k, ...rest] = path;
    if (k === "*") { if (Array.isArray(box)) box.slice(0, 5000).forEach((x, i) => visit(x, rest, [...done, String(i)], r)); return; }
    const o = box as Record<string, unknown>; if (rest.length) { visit(o[k], rest, [...done, k], r); return; }
    const e = r.effect, where = [...done, k].join("."); const say = (message: string) => bad.push({ path: where, message });
    // Rows of a list with a number of their own exist already
    const fresh = creating && !(typeof o.id === "string" && o.id && done.length);
    if (e.state === "off" || e.state === "locked" || e.state === "readonly") { const like = o[k]; delete o[k]; if (fresh && e.default) o[k] = typed(e.default, like); return; }
    if (blank(o[k]) && fresh && e.default) o[k] = typed(e.default, o[k]);
    const v = o[k];
    if (blank(v)) { if (e.required && (fresh || k in o)) say(`${r.label} is needed`); return; }
    const texts = Array.isArray(v) ? v.filter((x) => typeof x === "string") as string[] : [String(v)];
    for (const t of texts) {
      if (e.minLength && t.trim().length < e.minLength) say(`${r.label} needs at least ${e.minLength} characters`);
      else if (e.maxLength && t.length > e.maxLength) say(`${r.label} can have at most ${e.maxLength} characters`);
      else if (e.pattern && !patternProblem(e.pattern) && !new RegExp(e.pattern, "u").test(t.slice(0, 2000))) say(e.patternText || `${r.label} does not have the expected form`);
    }
    if ((e.min !== undefined || e.max !== undefined) && !Array.isArray(v)) { const n = Number(v); if (isNaN(n)) say(`${r.label} must be a number`); else if (e.min !== undefined && n < e.min) say(`${r.label} must be at least ${e.min}`); else if (e.max !== undefined && n > e.max) say(`${r.label} can be at most ${e.max}`); }
  };
  for (const r of rules) visit(body, r.path, [], r);
  // The same value may stand in several forms with the same rule
  const seen = new Set<string>(); return bad.filter((b) => { const k = `${b.path} ${b.message}`; return !seen.has(k) && !!seen.add(k); });
}

/** Features that stop working when these stop, step by step, each with the one it needs. */
export function dependants(catalog: Pick<ConsoleFeature, "key" | "dependsOn">[], keys: string[]): { key: string; needs: string }[] {
  const out: { key: string; needs: string }[] = [], gone = new Set(keys);
  for (let grew = true; grew; ) { grew = false; for (const f of catalog) { if (gone.has(f.key)) continue; const needs = f.dependsOn.find((d) => gone.has(d)); if (needs) { gone.add(f.key); out.push({ key: f.key, needs }); grew = true; } } }
  return out;
}

/** Master Data entries under a rule are nodes of their own: "item:industries:retail". */
export const itemNode = (list: string, valueKey: string) => `item:${list}:${valueKey}`;

/** Fields the Console adds to a form. Their values are stored beside the record. */
export const CUSTOM_RECORDS = { client: "Client", vendor: "Vendor", bid: "Bid", contact: "Contact person" } as const;
export type CustomRecord = keyof typeof CUSTOM_RECORDS;
export const CUSTOM_TYPES = { text: "Text", long: "Long text", number: "Number", date: "Date", choice: "Choice from a list", check: "Yes or no" } as const;
export type CustomType = keyof typeof CUSTOM_TYPES;
export interface CustomFieldDef { id: string; record: CustomRecord; key: string; label: string; hint: string | null; type: CustomType; options: string[]; required: boolean; order: number }
/** The clean value, or what is wrong with it. */
export function customValue(f: CustomFieldDef, v: unknown): { value: string | null } | { problem: string } {
  const s = v === true ? "true" : v === false ? "false" : v === null || v === undefined ? "" : String(v).trim();
  if (!s) return f.required ? { problem: `${f.label} is needed` } : { value: null };
  if (s.length > (f.type === "long" ? 5000 : 500)) return { problem: `${f.label} is too long` };
  if (f.type === "number" && !/^-?\d{1,15}([.]\d{1,6})?$/.test(s)) return { problem: `${f.label} must be a number` };
  if (f.type === "date" && (!/^\d{4}-\d\d-\d\d$/.test(s) || isNaN(+new Date(s)))) return { problem: `${f.label} must be a date` };
  if (f.type === "choice" && !f.options.includes(s)) return { problem: `${f.label}: choose one of the entries` };
  if (f.type === "check" && s !== "true" && s !== "false") return { problem: `${f.label} must be yes or no` };
  return { value: s };
}
export { REASON as CONTROL_REASON };
