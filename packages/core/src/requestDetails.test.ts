import { describe, expect, it } from "vitest";
import { extractRfq, segmentInText, MASTER_LISTS, readBudget, readDate, requestDetails } from "./index";

const list = (k: string) => MASTER_LISTS.find((l) => l.key === k)!.defaults;
const lists = { industries: list("industries"), languages: list("languages"), methodologies: list("methodologies"), audiences: list("audiences"), genders: list("genders"), segments: [{ panel: "Business", name: "IT Department" }, { panel: "Consumer", name: "Drinks" }] };
const today = new Date("2026-12-25T00:00:00Z");
const read = (t: string) => requestDetails(t, extractRfq(t), lists, today);

describe("reading a pasted request", () => {
  it("fills every specification that is named", () => {
    const r = read(`Hi team, please quote for an online survey in the healthcare sector. US 500, Germany 300 and India n=1,000.
LOI 15 min, IR 30%, target audience: IT department managers. Females only. Survey in English, German and Hindi. Deadline: 15th January. Budget USD 25k. Duration: 4 weeks
Dana, phone: +1 (555) 010-7788`);
    expect(r).toMatchObject({ industry: "Healthcare", methodology: "Online survey (CAWI)", gender: "Female only", segment: "Business / IT Department", phone: "+1 (555) 010-7788", dueDate: "2027-01-15", budget: "25000", currency: "USD", duration: "4 weeks" });
    expect(r.languages).toEqual(["English", "German", "Hindi"]);
    expect(r.countrySamples).toEqual({ US: 500, DE: 300, IN: 1000 });
  });
  it("leaves what is not in the text empty", () => {
    expect(read("Please call me about a new project.")).toEqual({ industry: null, languages: [], methodology: null, gender: null, segment: null, phone: null, countrySamples: {}, dueDate: null, budget: null, currency: null, duration: null });
    // Lengths and ages are not samples, and one figure among several countries is the total.
    expect(read("France 15 min survey, Spain 18-65 years").countrySamples).toEqual({});
    expect(read("n=1000 in France and Spain").countrySamples).toEqual({});
  });
  it("finds the segment of a longer card name, and none when two fit", () => {
    const segs = [["B2B", "Information Technology Department"], ["B2B", "Marketing & Proposals Department"], ["B2B", "Research & Development Department"], ["B2B", "Medical & Health Services"], ["Health", "Medical Doctors & Physicians"], ["Patients", "Diabetes"], ["Consumer", "Food & Grocery"], ["Consumer", "Banking & Financial Services"], ["B2B", "Banking & Finance"]].map(([panel, name]) => ({ panel, name }));
    const f = (t: string) => segmentInText(t, segs)?.name ?? null;
    expect(f("survey of IT decision makers for our research project")).toBe("Information Technology Department"); expect(f("we need it managers")).toBeNull();
    expect(f("200 marketing managers in France")).toBe("Marketing & Proposals Department"); expect(f("300 physicians")).toBe("Medical Doctors & Physicians");
    expect(f("adults diagnosed with type 2 diabetes")).toBe("Diabetes"); expect(f("a market research project on food")).toBeNull();
    expect(f("IT managers and marketing managers")).toBeNull(); expect(f("banking executives")).toBeNull();
  });
  it("reads dates and budgets", () => {
    expect(readDate("2027-02-30", today)).toBeNull(); expect(readDate("Dec 20", today)).toBe("2027-12-20"); expect(readDate("26 December", today)).toBe("2026-12-26");
    expect(readBudget("€12,500.50")).toEqual({ amount: "12500.5", currency: "EUR" });
  });
});
