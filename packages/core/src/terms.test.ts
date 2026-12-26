import { describe, expect, it } from "vitest";
import { CLAUSE_SEEDS, RULE_SEEDS, TEMPLATE_SEEDS } from "./termsSeeds";
import { advanceFrom, fillTerms, fitsWhen, hasPlaceholder, pickedValues, resolveTerms, scopeOf, termsDiffer, whenProblem, whenText, withPick, type Facts, type TermsClause, type TermsInput, type TermsRule, type TermsTemplate } from "./terms";

const clauses: TermsClause[] = CLAUSE_SEEDS.map((c, i) => ({ id: c.key, ref: `CL-${i}`, title: c.title, body: c.body, section: c.section, version: 1, mandatory: !!c.mandatory, priority: 100, order: i, apply: "TEMPLATE", when: c.when ?? null, topics: c.topics }));
const templates: TermsTemplate[] = TEMPLATE_SEEDS.filter((t) => t.audience !== "VENDOR").map((t) => ({ id: t.key, ref: t.key, name: t.name, version: 1, when: t.when, priority: t.priority, fallback: t.fallback, clauses: t.clauses.map((id) => ({ id, on: true })) }));
const rules: TermsRule[] = RULE_SEEDS.map((r) => ({ id: r.key, ref: r.key, name: r.name, version: 1, when: r.when, priority: r.priority, include: r.include, exclude: [], set: r.set }));
const run = (facts: Facts, o: Partial<TermsInput> = {}) => resolveTerms({ facts, clauses, templates, rules, values: { company_name: "Orbit", advance_percentage: "50%" }, ...o });
const ids = (r: ReturnType<typeof run>) => r.clauses.map((c) => c.id);
const mr = (studyType: string, ...methodology: string[]): Facts => ({ industry: ["market-research"], studyType: [studyType], methodology });
const own = (o: Partial<TermsClause>): TermsClause => ({ id: "x", ref: "CL-X", title: "X", body: "X text", section: "Pricing and Costing", version: 1, mandatory: false, priority: 100, order: 0, apply: "AUTO", when: null, ...o });
const GENERAL = ["mr-pricing", "mr-changes", "mr-feasibility", "mr-incentives", "mr-tax", "mr-timelines", "mr-cancellation", "mr-release", "mr-confidentiality", "mr-topup"];

describe("terms engine with the first setup", () => {
  it("gives a CAWI study the general and quantitative clauses and no advance payment", () => {
    const r = run(mr("quantitative", "Online survey (CAWI)")); expect(ids(r)).toEqual([...GENERAL, "quant-oe", "quant-ir", "quant-rejections"]); expect(r.advancePercent).toBeNull(); expect(r.issues.filter((i) => i.block)).toEqual([]);
    expect(r.clauses[9].body).toContain("for Orbit."); expect(ids(run(mr("quantitative", "CAWI")))).toContain("quant-oe");
  });
  it("asks for 50% in advance for qualitative, CATI, CAPI and PAPI only", () => {
    for (const f of [mr("qualitative", "Focus group (FGD)"), mr("quantitative", "Telephone survey (CATI)"), mr("quantitative", "Face-to-face survey (CAPI)"), mr("quantitative", "PAPI")]) { const r = run(f); expect(ids(r)).toContain("advance"); expect(ids(r)).not.toContain("quant-oe"); expect(r.advancePercent).toBe("50"); expect(advanceFrom(rules, f)).toBe("50"); }
    expect(ids(run(mr("qualitative", "Focus group (FGD)")))).not.toContain("quant-ir"); expect(run(mr("qualitative")).clauses.at(-1)!.body).toBe("50% advance payment is required prior to project commencement.");
  });
  it("keeps market research clauses out of other industries, and falls back to the general template", () => {
    const it1 = run({ industry: ["it-software-development"], studyType: ["other"] }); expect(it1.templates.map((t) => t.id)).toEqual(["it"]); expect(ids(it1)).not.toContain("mr-incentives"); expect(ids(it1)).toContain("it-ip");
    expect(run({ industry: ["digital-marketing"], studyType: ["other"] }).templates.map((t) => t.id)).toEqual(["dm"]); expect(run({ studyType: ["other"] }).templates.map((t) => t.id)).toEqual(["general"]);
  });
  it("checks that the advance payment in the price says the same", () => {
    const f = mr("qualitative"); expect(run(f, { advance: null }).issues.find((i) => i.code === "ADVANCE")?.block).toBe(true); expect(run(f, { advance: null, vars: {} }).issues.filter((i) => i.variables?.includes("advance_percentage"))).toEqual([]); expect(run(f, { advance: { type: "percent", value: "50.0" } }).issues.some((i) => i.code === "ADVANCE")).toBe(false); expect(run(f).issues.some((i) => i.code === "ADVANCE")).toBe(false);
    const e = [{ id: "e", clauseId: "advance", kind: "CHANGE" as const, body: "30% advance payment is required.", approvedBy: "Rita" }]; const r = run(f, { advance: { type: "percent", value: "30" }, exceptions: e }); expect(r.issues.filter((i) => i.block)).toEqual([]); expect(r.clauses.find((c) => c.id === "advance")).toMatchObject({ body: "30% advance payment is required.", exception: { by: "Rita", original: { title: "Advance payment" } } });
  });
});
describe("terms engine rules", () => {
  it("keeps mandatory clauses whatever is chosen, excluded or replaced by the client's own terms", () => {
    const f = mr("quantitative", "CAWI"); const chosen = run(f, { chosen: [] }); expect(chosen.clauses.filter((c) => c.on).map((c) => c.id)).toEqual(["mr-tax", "mr-cancellation", "mr-release", "mr-confidentiality"]);
    const no: TermsRule = { id: "no", ref: "no", name: "Leave out", version: 1, when: null, priority: 10, include: [], exclude: ["mr-tax", "mr-incentives"] }; const r = run(f, { rules: [...rules, no] }); expect(ids(r)).toContain("mr-tax"); expect(ids(r)).not.toContain("mr-incentives"); expect(r.issues.map((i) => i.code)).toContain("MANDATORY_KEPT");
    const c = run(f, { clientTerms: { id: "t", title: "Terms for Orbit", body: "Theirs {{x}}" } }); expect(c.clauses[0]).toMatchObject({ uploaded: true, body: "Theirs {{x}}", missing: [] }); expect(ids(c).slice(1)).toEqual(["mr-tax", "mr-cancellation", "mr-release", "mr-confidentiality"]);
  });
  it("prints the same text once and lets the narrower clause win", () => {
    const twin = own({ id: "twin", body: "ALL quoted costs are exclusive of GST, and other applicable taxes" }); expect(ids(run(mr("quantitative", "CAWI"), { clauses: [...clauses, twin] })).filter((x) => ["twin", "mr-tax"].includes(x))).toEqual(["mr-tax"]);
    const wide = own({ id: "w", title: "Payment", topics: { payment_days: "30" } }), narrow = own({ id: "n", title: "Client payment", body: "Other", topics: { payment_days: "60" }, when: { match: "all", items: [{ fact: "client", op: "is", values: ["c1"] }] } });
    const r = run({ client: ["c1"] }, { clauses: [wide, narrow], templates: [], rules: [] }); expect(ids(r)).toEqual(["n"]); expect(r.trace.some((t) => t.kind === "REPLACED" && t.id === "w")).toBe(true);
  });
  it("shows conflicts to a person instead of deciding", () => {
    const a = own({ id: "a", title: "Payment", topics: { payment_days: "30" } }), b = own({ id: "b", title: "Late payment", body: "Other", topics: { payment_days: "45" } }), o = { clauses: [a, b], templates: [], rules: [] };
    expect(run({}, o).issues[0]).toMatchObject({ code: "CONFLICT", block: true, clauses: ["a", "b"] }); expect(run({}, { ...o, chosen: ["a"] }).issues).toEqual([]);
    const special = { ...b, when: { match: "all" as const, items: [{ fact: "client", op: "is" as const, values: ["c"] }] } }; expect(run({ client: ["c"] }, { ...o, clauses: [{ ...a, mandatory: true }, special] }).issues[0].code).toBe("CONFLICT"); expect(run({ client: ["c"] }, { ...o, clauses: [{ ...a, mandatory: true }, { ...special, replaces: ["a"] }] }).issues).toEqual([]);
    const r1: TermsRule = { id: "1", ref: "1", name: "In", version: 1, when: null, priority: 5, include: ["a"], exclude: [] }, r2 = { ...r1, id: "2", name: "Out", include: [], exclude: ["a"] }; expect(run({}, { ...o, rules: [r1, r2] }).issues.some((i) => i.code === "RULE_CONFLICT")).toBe(true); expect(ids(run({}, { ...o, rules: [r1, { ...r2, priority: 9 }] }))).toEqual(["b"]);
  });
  it("combines templates in the order of their priority", () => { const r = run(mr("quantitative", "CAWI"), { extraTemplates: ["dm"] }); expect(r.templates.map((t) => t.id)).toEqual(["dm", "mr-general", "mr-quant"]); expect(new Set(ids(r)).size).toBe(ids(r).length); expect(r.templates[0].added).toBe(true); });
  it("never lets an open variable through", () => {
    const c = own({ body: "Starts on {{Project_Start_Date}} for {{ client_name }}." }); const r = run({}, { clauses: [c], templates: [], rules: [], values: { client_name: "Orbit" } }); expect(r.clauses[0]).toMatchObject({ body: "Starts on [Project start date] for Orbit.", missing: ["project_start_date"] }); expect(r.issues[0]).toMatchObject({ code: "MISSING_VALUE", block: true, variables: ["project_start_date"] });
    expect(fillTerms("{{a}}", { a: "0" }).text).toBe("0"); expect(hasPlaceholder("50% {{x")).toBe(true); expect(run({}, { clauses: [], templates: [], rules: [] }).issues[0].code).toBe("NO_TERMS");
  });
  it("reads nested conditions, numbers and scopes", () => {
    const g = { match: "any" as const, items: [{ fact: "ir", op: "below" as const, values: ["5"] }, { match: "all" as const, items: [{ fact: "country", op: "is" as const, values: ["IN"] }, { fact: "currency", op: "not" as const, values: ["USD"] }] }] };
    expect(fitsWhen(g, { ir: ["4.5"] })).toBe(true); expect(fitsWhen(g, { ir: ["5"], country: ["IN"], currency: ["INR"] })).toBe(true); expect(fitsWhen(g, { country: ["IN"], currency: ["USD"] })).toBe(false); expect(fitsWhen({ match: "all", items: [{ fact: "sampleType", op: "is", values: ["Top-up sample"] }] }, { sampleType: ["top up  sample"] })).toBe(true);
    expect(scopeOf(g)).toBe("COUNTRY"); expect(whenText(g)).toBe("Incidence rate (%) is below 5 or (Project country is IN and Currency is not USD)"); expect(whenProblem({ match: "all", items: [{ fact: "nope", op: "is", values: ["1"] }] })).toContain("Unknown"); expect(whenProblem({ match: "all", items: [{ fact: "ir", op: "below", values: ["x"] }] })).toContain("number");
    const p = withPick(g, "industry", ["a"]); expect(pickedValues(p, "industry")).toEqual(["a"]); expect(fitsWhen(p, { industry: ["a"], ir: ["1"] })).toBe(true); expect(fitsWhen(p, { ir: ["1"] })).toBe(false); expect(pickedValues(withPick(p, "industry", []), "industry")).toEqual([]);
  });
  it("compares wordings, not values", () => { expect(termsDiffer([{ id: "1", title: "A", raw: "{{x}} b", body: "1 b" }], [{ id: "1", title: "A", raw: "{{x}} b", body: "2 b" }])).toBe(false); expect(termsDiffer([{ id: "1", title: "A", body: "b" }], [{ id: "1", title: "A", body: "c" }])).toBe(true); });
});
