import { describe, expect, it } from "vitest";
import { changeMethodology, fitsStudyType, formatColumns, formatFor, formatOf, formatQuantity, formatSummary, formatWording, countriesOfGroup, knownFormat, lineValues, listColumns, MASTER_LISTS, parseServiceList, priceQuery, priceService, qualitativeInText, quotedQuantity, quoteTables, quoteTablesHtml, serviceKey, specParts, targetGroups, withFeasibility, withGroupMeta, withGroupRows, type CardForResolve, type QuoteSnapshot } from "./index";

const list = (k: string) => MASTER_LISTS.find((x) => x.key === k)!.defaults;
describe("bid formats", () => {
  it("knows every methodology of the starting list, each by its own format", () => {
    const keys = list("methodologies").map((m) => knownFormat(m)?.key);
    expect(keys).toEqual(["cawi", "cati", "capi", "papi", "idi", "fgd", "community", "diary", "ethnography", "mystery", "ihut", "clt", "recruitment", "sample", "programming", "processing"]);
    expect(list("products").map((m) => knownFormat(m)?.key)).toEqual(["programming", "translation", "processing", "processing", "reporting", "management", "moderation", "transcription"]);
    expect(knownFormat("Online focus groups")?.key).toBe("fgd"); expect(knownFormat("TDIs")?.key).toBe("idi"); expect(knownFormat("Eye tracking")).toBeNull();
  });
  it("offers a study type only what belongs to it", () => {
    const of = (c: string) => list("methodologies").filter((m) => fitsStudyType(m, c));
    expect(of("qualitative")).toEqual(["In-depth interview (IDI)", "Focus group (FGD)", "Online community", "Diary study", "Ethnography", "Mystery shopping", "Recruitment only"]);
    expect(of("quantitative")).not.toContain("Focus group (FGD)"); expect(of("other")).toEqual(["Recruitment only", "Programming and hosting", "Data processing"]);
    expect(fitsStudyType("Eye tracking", "qualitative")).toBe(true);
  });
  it("gives each methodology its own columns", () => {
    const heads = (m: string, c = "qualitative") => formatColumns([{ methodology: m }], c).map((x) => x.label);
    expect(heads("Focus group (FGD)").slice(0, 8)).toEqual(["Methodology", "Groups", "People per group", "Duration (min)", "Setting", "Recruitment", "Incentive", "Deliverables"]);
    expect(heads("In-depth interview (IDI)")).toContain("Interviews"); expect(heads("In-depth interview (IDI)")).not.toContain("IR (%)");
    expect(heads("Online community")).toEqual(expect.arrayContaining(["Participants", "Days", "Tasks per person"]));
    expect(heads("Online survey (CAWI)", "quantitative")).toEqual(["Panel / Segment", "Sample (N)", "LOI (min)", "IR (%)", "Target audience", "Methodology", "Language", "Age", "Gender"]);
    // Two methodologies in one list
    const both = formatColumns([{ methodology: "Focus group (FGD)" }, { methodology: "In-depth interview (IDI)" }], "qualitative").map((x) => x.k);
    expect(both).toEqual(expect.arrayContaining(["sessions", "sampleSize", "perSession"]));
    // An old bid without a methodology keeps showing what it has
    expect(formatColumns([{ segment: "B2B / IT", loi: 30 }], "qualitative").map((x) => x.k)).toEqual(expect.arrayContaining(["segment", "loi"]));
  });
  it("counts groups for focus groups and never turns completes into groups", () => {
    expect(formatQuantity({ methodology: "Focus group (FGD)", sessions: 4, perSession: 8 }, "qualitative")).toBe(4);
    expect(quotedQuantity({ methodology: "Focus group (FGD)", sessions: 4, feasibility: "Pass" }, "qualitative")).toBe(0);
    // Bids from before the formats
    expect(formatQuantity({ methodology: "Focus group (FGD)", sampleSize: 32 }, "qualitative")).toBe(32); expect(formatOf({ methodology: "FGD", sampleSize: 32 }, "qualitative").key).toBe("qualitative");
    const v = changeMethodology({ methodology: "Online survey (CAWI)", sampleSize: 500, loi: 15, ir: 30, audience: "Students", feasibility: "400" }, "Focus group (FGD)", "qualitative");
    expect(v).toEqual({ methodology: "Focus group (FGD)", audience: "Students" });
    expect(changeMethodology({ methodology: "Online survey (CAWI)", sampleSize: 500, loi: 15 }, "Telephone survey (CATI)", "quantitative")).toEqual({ methodology: "Telephone survey (CATI)", sampleSize: 500, loi: 15 });
  });
  it("keeps several target groups with their own countries, industry and part", () => {
    const row = (country: string, values: object) => ({ country, values: values as Record<string, unknown>, overridden: [], locked: false });
    let rows = [row("US", { sampleSize: 100 }), row("DE", { sampleSize: 50 })];
    rows = withGroupRows(rows, "g2", [row("DE", { sampleSize: 20, groupName: "Doctors" }), row("FR", { sampleSize: 10, groupName: "Doctors" })]);
    expect(rows.map((r) => specParts(r.country, r.values, "quantitative").map((p) => p.key))).toEqual([["US"], ["DE", "DE:g2"], ["FR:g2"]]);
    rows = withGroupMeta(rows, { id: "", name: "Shoppers", industry: "FMCG", part: "quantitative" }, "quantitative");
    expect(targetGroups(rows, "quantitative")).toEqual([{ id: "", name: "Shoppers", industry: "FMCG", part: "quantitative" }, { id: "g2", name: "Doctors", industry: "", part: "quantitative" }]);
    expect(countriesOfGroup(rows, "g2").map((r) => r.values.sampleSize)).toEqual([20, 10]);
    // Without its last country a group is gone, and so is a country without a group
    expect(withGroupRows(rows, "g2", []).map((r) => [r.country, r.values])).toEqual([["US", { sampleSize: 100, groupName: "Shoppers", industry: "FMCG" }], ["DE", { sampleSize: 50, groupName: "Shoppers", industry: "FMCG" }]]);
    expect(withFeasibility([{ label: "a", country: "DE", group: "g2", quantity: 1, method: "manual", value: 1 }], [{ country: "DE", values: { feasibility: "5", groups: { g2: { feasibility: "Pass" } } } }])[0].feasibility).toBe("Pass");
  });
  it("keeps both parts of a mixed bid apart", () => {
    const v = { methodology: "Online survey (CAWI)", sampleSize: 500, groups: { g2: { part: "qualitative", methodology: "Focus group (FGD)", sessions: 2 } } };
    expect(specParts("US", v, "mixed").map((p) => [p.key, p.part, formatQuantity(p.values, p.part)])).toEqual([["US", "quantitative", 500], ["US:g2", "qualitative", 2]]);
    expect(specParts("US", { sampleSize: 5 }, "mixed")).toHaveLength(1); expect(lineValues(v, "g2", "mixed").sessions).toBe(2);
  });
  it("describes the work in words and reads a qualitative request", () => {
    expect(formatSummary({ methodology: "Focus group (FGD)", sessions: 4, perSession: 8, duration: 90, setting: "Online" }, "qualitative")).toBe("4 groups, 8 people per group, 90 minutes, setting: Online");
    const w = formatWording([{ name: "Germany", values: { methodology: "Focus group (FGD)", sessions: 1 } }, { name: "France", values: { methodology: "Focus group (FGD)", sessions: 3, feasibility: "Pass" } }], "qualitative");
    expect(w.methodology).toBe("Focus group (FGD)\nGermany: 1 group"); expect(w.scope).toMatch(/moderate each group/);
    expect(qualitativeInText("We need 6 online focus groups with 8 participants each, 90 minutes")).toEqual({ sessions: 6, perSession: 8, interviews: null, duration: 90, byCountry: {} });
    expect(qualitativeInText("4 focus groups in India and 3 focus groups in Germany, 8 people per group")).toMatchObject({ sessions: null, byCountry: { IN: 4, DE: 3 } });
    expect(qualitativeInText("4 FGDs in India, 3 in Germany and 2 in the UK")).toMatchObject({ byCountry: { IN: 4, DE: 3, GB: 2 } });
    expect(qualitativeInText("France: 10 IDIs, Spain: 12 IDIs")).toMatchObject({ interviews: null, byCountry: { FR: 10, ES: 12 } });
    expect(qualitativeInText("6 focus groups in France and Spain")).toMatchObject({ sessions: 6, byCountry: {} });
    expect(qualitativeInText("20 IDIs of 60 min")).toMatchObject({ interviews: 20, duration: 60, sessions: null });
  });
});

describe("price lists of services", () => {
  const sheet = [["Country", "Target audience", "Duration (min)", "Price per group", "Feasibility", "Colour"], ["Germany", "", "60-90", "3,500", "10", "x"], ["Germany", "Physicians", "60-90", "5200.50", "", ""], ["DE", "", "91-120", "4100", "8", ""], ["All", "", "", "2900", "", ""], ["Atlantis", "", "60", "100", "", ""], ["France", "", "60", "abc", "", ""]];
  const p = parseServiceList(sheet, "fgd");
  const card = (o: Partial<CardForResolve> = {}): CardForResolve => ({ id: "c", name: "Groups 2027", scope: "MASTER", version: 2, currency: "EUR", lines: p.lines, ...o });
  const q = (values: Record<string, unknown>, country = "DE") => priceQuery(specParts(country, { methodology: "Focus group (FGD)", ...values }, "qualitative")[0]);
  it("reads a table with own headings and reports what it cannot read", () => {
    expect(p.lines).toHaveLength(4); expect(p.lines[0]).toMatchObject({ country: "DE", loiMin: 60, loiMax: 90, rate: "3500", feasibility: 10 }); expect(p.lines[3].country).toBeUndefined();
    expect(p.errors.map((e) => e.row)).toEqual([6, 7]); expect(p.ignored).toEqual(["Colour"]);
    expect(parseServiceList([["Country", "Groups"], ["DE", "4"]], "fgd").errors[0].message).toMatch(/No price column/);
  });
  it("reads its own template headings back", () => {
    for (const s of ["fgd", "idi", "community", "recruitment", "translation", "mystery", "cati", "own:eye tracking"]) {
      const cols = listColumns(s); const row = cols.map((c) => (c.k === "country" ? "US" : c.k === "audience" ? "Students" : c.k === "note" ? "n" : c.k === "rate" ? "12.5" : /Min$|^minQty/.test(c.k) ? "10" : "20"));
      const r = parseServiceList([cols.map((c) => c.label), row], s); expect([s, r.errors, r.ignored]).toEqual([s, [], []]);
      const want = Object.fromEntries(cols.map((c, i) => [c.k, c.k === "country" || c.k === "audience" || c.k === "note" || c.k === "rate" ? row[i] : Number(row[i])])); expect(r.lines[0]).toMatchObject(want);
    }
  });
  it("prices by country, audience and duration, and says what is missing", () => {
    expect(priceService([card()], q({ sessions: 4, duration: 90 }))).toMatchObject({ price: { rate: "3500.0000", estimated: false, feasibility: [10, 10], source: "Groups 2027 v2" } });
    expect(priceService([card()], q({ sessions: 4, duration: 90, audience: "Physicians" }))).toMatchObject({ price: { rate: "5200.5000" } });
    expect(priceService([card()], q({ sessions: 4 }))).toEqual({ missing: ["band"] });
    expect(priceService([card()], q({ sessions: 4, duration: 150 }))).toMatchObject({ price: { rate: "4100.0000", estimated: true } }); expect(priceService([card()], q({ duration: 150 }), true)).toBeNull();
    expect(priceService([card()], q({ sessions: 4 }, "FR"))).toMatchObject({ price: { rate: "2900.0000" } });
    const only = card({ lines: [{ id: "1", audience: "Women", rate: "10" }] }); expect(priceService([only], q({}))).toEqual({ missing: ["audience"] }); expect(priceService([only], q({ audience: "Men" }))).toBeNull();
    expect(priceService([card(), card({ scope: "INDIVIDUAL", lines: [{ id: "1", rate: "7" }] })], q({}))).toMatchObject({ price: { rate: "7.0000", scope: "INDIVIDUAL" } });
  });
  it("keeps the general survey card away from groups and interviews", () => {
    expect(q({ sessions: 1 })).toMatchObject({ general: false, service: "fgd" }); expect(priceQuery(specParts("US", { methodology: "CATI", loi: 10 }, "quantitative")[0])).toMatchObject({ general: true, service: "cati", band: 10 });
    expect(serviceKey(" Eye  Tracking ")).toBe("own:eye tracking"); expect(serviceKey("")).toBeNull();
    expect(formatFor("", "qualitative").card).toBe(false);
  });
});

describe("quotation in the format of the service", () => {
  const snap = (category: string, countries: [string, Record<string, unknown>][], lines: { country: string; group?: string; component: string; quantity: string; unitPrice: string; lineTotal: string }[]): QuoteSnapshot => ({ ref: "B", title: "T", category, currency: "EUR", clientName: "C", companyName: "S", countries: countries.map(([country, values]) => ({ country, values })), quote: { currency: "EUR", subtotal: "0", discountTotal: "0", taxTotal: "0", minimumChargeAdjustment: "0", charges: [], taxes: [], grandTotal: "100", lines: lines.map((l) => ({ label: l.country, ...l })) } } as unknown as QuoteSnapshot);
  it("shows groups with their own columns and the rest as details", () => {
    const s = snap("qualitative", [["DE", { methodology: "Focus group (FGD)", sessions: 4, perSession: 8, duration: 90, setting: "Online", languages: "German", loi: 15 }]], [{ country: "DE", component: "qualitative", quantity: "4", unitPrice: "3500", lineTotal: "14000" }]);
    const t = quoteTables(s); expect(t.qualitative).toMatchObject({ head: ["Country", "Methodology", "Groups", "People per group", "Duration (min)", "Price per group (EUR)", "Total (EUR)"], rows: [["DE", "Focus group (FGD)", "4", "8", "90", "3500.00", "14000.00"]] });
    expect(t.details).toMatchObject({ head: ["Country", "Setting", "Language"], rows: [["DE", "Online", "German"]] }); expect(quoteTablesHtml(s, { font: "Arial", primary: "#000000", text: "#111111", tableHeaderBg: "#EEEEEE", tableHeaderText: "#111111" } as never)).toContain("Specifications");
  });
  it("names the unit in the cell when methodologies differ", () => {
    const t = quoteTables(snap("qualitative", [["DE", { methodology: "Focus group (FGD)", sessions: 1 }], ["FR", { methodology: "In-depth interview (IDI)", sampleSize: 20 }]], [{ country: "DE", component: "qualitative", quantity: "1", unitPrice: "1", lineTotal: "1" }, { country: "FR", component: "qualitative", quantity: "20", unitPrice: "1", lineTotal: "20" }]));
    expect(t.qualitative!.head).toEqual(["Country", "Methodology", "Quantity", "Price per unit (EUR)", "Total (EUR)"]); expect(t.qualitative!.rows.map((r) => r[2])).toEqual(["1 group", "20 interviews"]);
  });
  it("names the target group and its industry", () => {
    const t = quoteTables(snap("quantitative", [["DE", { groupName: "Shoppers", industry: "FMCG", sampleSize: 100, groups: { g2: { groupName: "Doctors", industry: "Healthcare", sampleSize: 20 } } }]], [{ country: "DE", component: "quantitative", quantity: "100", unitPrice: "3", lineTotal: "300" }, { country: "DE", group: "g2", component: "quantitative", quantity: "20", unitPrice: "30", lineTotal: "600" }]));
    expect(t.quantitative!.head.slice(0, 3)).toEqual(["Country", "Target group", "Sample"]); expect(t.quantitative!.rows.map((r) => r[1])).toEqual(["Shoppers", "Doctors"]);
    expect(t.details).toMatchObject({ head: ["Country", "Target group", "Industry"], rows: [["DE", "Shoppers", "FMCG"], ["DE", "Doctors", "Healthcare"]] });
  });
  it("reads each part of a mixed bid from its own values", () => {
    const t = quoteTables(snap("mixed", [["DE", { methodology: "Online survey (CAWI)", sampleSize: 500, loi: 10, ir: 40, groups: { g2: { part: "qualitative", methodology: "Focus group (FGD)", sessions: 2, duration: 60 } } }]], [{ country: "DE", component: "quantitative", quantity: "500", unitPrice: "3", lineTotal: "1500" }, { country: "DE", group: "g2", component: "qualitative", quantity: "2", unitPrice: "3000", lineTotal: "6000" }]));
    expect(t.quantitative!.head).toEqual(["Country", "Sample", "LOI (min)", "IR %", "CPI (EUR)", "Total (EUR)"]); expect(t.qualitative!.rows[0]).toEqual(["DE", "Focus group (FGD)", "2", "60", "3000.00", "6000.00"]);
  });
});
