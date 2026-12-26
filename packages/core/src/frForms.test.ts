import { describe, expect, it } from "vitest";
import { frDocCategory, frField, frFormKind, readFrForm } from "./frForms";
import { flattenAnswers, hubField, mapAnswers } from "./onboardingHub";

const person = (name: string, code = "DE") => ({ name, designation: name ? "Director" : "", email: name ? `${name.toLowerCase().replace(/ /g, ".")}@example.com` : "", phoneCode: code, phone: name ? "301234567" : "" });
const address = (country: string) => ({ line1: "1 Example Street", line2: "", city: "Berlin", state: "Berlin", postal: "10115", country });
/** The shape the real forms send, with invented data */
const client = () => ({
  version: 1, ref: "FR-MSA-2026-ABC123", submittedAt: "2026-12-26T10:00:00Z", renewalOf: "", poc: { id: "desk", custom: "", name: "Front Desk" }, region: "INTL",
  company: { country: "DE", legalName: "Example Foods GmbH", tradeName: "Example Foods", entityType: "Corporation", regNo: "HRB 1234", incDate: "2011-04-01", years: "11 – 15 years", industry: "FMCG", employees: "51 – 200", website: "www.example.com", linkedin: "", services: ["research-consumer-panel", "tech-saas-development"], customServices: [{ id: "c1", practice: "tech", name: "Link to our CRM" }], about: "Makes food." },
  address: { registered: address("DE"), billingSame: true, billing: { line1: "", line2: "", city: "", state: "", postal: "", country: "DE" }, phoneCode: "DE", phone: "30999", fax: "", email: "hello@example.com" },
  tax: { gstType: "", gstin: "", pan: "", tan: "", msme: "", udyam: "", taxId: "DE999999999", duns: "080123456" },
  contacts: { management: [person("Ada Example"), person("Bo Example")], finance: person("Cy Example"), invoiceEmail: "ap@example.com", signatorySource: "mgmt0", signatory: person(""), references: [{ company: "Ref Ltd", person: "Di Ref", email: "di@ref.example", phoneCode: "GB", phone: "2079460000" }, { company: "", person: "", email: "", phoneCode: "IN", phone: "" }] },
  commercial: { paymentTerms: "custom", customTerms: "Half in advance", currency: "EUR", poRequired: "yes", effectiveDate: "2027-01-01", monthlyVolume: "10,000 EUR", notes: "Quote the PO number" },
  terms: { viewed: true, accepted: true, accuracy: true, privacy: true, credit: true }, sign: { name: "Ada Example", designation: "Director", email: "ada.example@example.com", place: "Berlin", typedName: "Ada Example", consent: true, signedAtIso: "2026-12-26T10:00:00Z", tz: "Europe/Berlin" },
  meta: { tz: "Europe/Berlin", ua: "Test browser" }, client: { name: "Example Foods GmbH" },
  agreements: [{ practice: "research", code: "MR", title: "Market Research MSA", ref: "FR-MSA-2026-ABC123-MR", effective: "1 January 2027", expiry: "31 December 2027", services: ["Consumer Panel"] }, { practice: "tech", code: "IT", title: "Technology MSA", ref: "FR-MSA-2026-ABC123-IT", effective: "1 January 2027", expiry: "31 December 2027", services: ["SaaS Development"] }],
});
const vendor = () => {
  const { services: _s, customServices: _c, industry: _i, ...company } = client().company;
  const { credit: _cr, ...terms } = client().terms;
  return {
    ...client(), kind: "vendor", ref: "FR-VEN-2026-XYZ789", types: ["sample", "freelance"], company, client: undefined, vendor: { name: "Example Panels" }, terms: { ...terms, conduct: true }, agreements: [{ code: "SP", title: "Sample Partner Agreement", ref: "FR-VEN-1", services: ["Consumers (B2C)"] }],
    caps: { sample: { countries: ["GB", "DE"], audiences: ["b2c", "it"], methods: ["CAWI"], panelSize: "1 – 5 million", sources: ["optin"], quality: ["iso20252", "gdpr"], integration: ["s2s"], esomar37: "yes", notes: "Mobile first" }, fieldwork: { methods: [], countries: [], cities: "", languages: [], teamSize: "", catiSeats: "", facilities: "", notes: "" }, freelance: { skills: ["dp", "translator"], languages: ["English"], experience: "10+ years", rate: "40", rateUnit: "per hour", availability: "Project basis", portfolio: "", notes: "" }, tech: { categories: [], description: "" }, custom: [{ id: "x", type: "sample", name: "Diary studies" }] },
    commercial: { paymentTerms: "90", customTerms: "", currency: "EUR", invoiceFrequency: "Monthly", effectiveDate: "2027-01-01", notes: "", bank: { holder: "Example Panels", bankName: "Example Bank", accountNo: "00112233", accountNo2: "00112233", accountType: "Current", ifsc: "", swift: "EXAMDEFF", iban: "DE00 0000", routing: "", sortCode: "", branch: "Berlin" } },
  };
};
const read = (kind: "CLIENT" | "VENDOR", body: Record<string, unknown>) => { const { ref: _r, submittedAt: _s, ...rest } = body; const f = readFrForm(kind, rest); return { ...f, ...mapAnswers(kind, f.answers, f.map) }; };

describe("the client form", () => {
  const { profile, extra, answers, map } = read("CLIENT", client());
  it("is recognised", () => { expect(frFormKind(client())).toBe("CLIENT"); expect(frFormKind(vendor())).toBe("VENDOR"); expect(frFormKind({ company: { name: "x" }, ref: "1" })).toBeNull(); });
  it("fills the profile from its own field names", () => {
    expect(profile).toMatchObject({ companyName: "Example Foods GmbH", brandName: "Example Foods", contactName: "Ada Example", designation: "Director", email: "ada.example@example.com", phone: "+49 301234567", companyEmail: "hello@example.com", taxNumber: "DE999999999", country: "Germany", address1: "1 Example Street", city: "Berlin", postalCode: "10115", currency: "EUR", poRequired: "Yes", invoiceEmail: "ap@example.com", volumes: "10,000 EUR", paymentTerms: "Half in advance", billingAddress: "Same as the registered address" });
    expect(profile.servicesRequired).toEqual(["Consumer Panel", "SaaS Development", "Link to our CRM"]);
    expect(profile.signatory).toContain("Ada Example"); expect(profile.accountsContact).toContain("Cy Example"); expect(profile.contractDetails).toContain("Technology MSA (IT)");
  });
  it("never spreads references over the client's own contact", () => { expect(extra.find((a) => a.label === "Reference 1 · Phone")?.value).toBe("+44 2079460000"); expect(JSON.stringify(profile)).not.toContain("di@ref.example"); });
  it("names only real profile fields", () => { for (const t of Object.values(map)) if (t !== "_extra") expect(hubField(t), t).toBeTruthy(); expect(answers.length).toBe(new Set(answers.map((a) => a.path)).size); });
});

describe("the vendor form", () => {
  const { profile, extra } = read("VENDOR", vendor());
  it("turns codes into the words of the form", () => {
    expect(profile.servicesOffered).toEqual(["Diary studies", "Online surveys (CAWI)", "Data processing and tabulation", "Translator"]);
    expect(profile).toMatchObject({ businessCategory: "Panel and sample provider, Freelancer or independent professional", countriesCovered: ["United Kingdom", "Germany"], capacity: "1 – 5 million", certifications: ["ISO 20252", "GDPR and DPDP compliant"], rates: "EUR 40 per hour", paymentTerms: "Net 90", bankAccountName: "Example Panels", bankName: "Example Bank", bankAccountNumber: "00112233", bankIfscSwift: "EXAMDEFF", bankBranch: "Berlin" });
    expect(extra.find((a) => a.label === "Panel · Audiences")?.value).toEqual(["Consumers (B2C)", "IT decision makers"]);
  });
});

describe("both forms", () => {
  it("lose no answer", () => {
    for (const [kind, body] of [["CLIENT", client()], ["VENDOR", vendor()]] as const) {
      const { profile, extra } = read(kind, body as never), all = JSON.stringify([profile, extra]).toLowerCase();
      // Codes become words, and a phone number carries its country code instead of the country
      const words = new Set(["phoneCode", "poc", "types", "caps", "country", "billingSame", "services", "code", "practice", "kind", "version", "region", "signatorySource", "paymentTerms", "id", "ref", "submittedAt"]);
      for (const a of flattenAnswers(body)) { if (a.path.split(".").some((p) => words.has(p))) continue; for (const v of [a.value].flat()) if (!["true", "Yes", "yes"].includes(v)) expect(all, `${kind} ${a.path}`).toContain(JSON.stringify(v).slice(1, -1).toLowerCase()); }
    }
  });
  it("keep questions added later", () => { const b = { ...client(), sustainability: { policy: "Net zero 2030" } }; expect(read("CLIENT", b).extra.some((a) => a.value === "Net zero 2030")).toBe(true); });
  it("know their upload fields", () => { expect([frDocCategory("doc_gst"), frDocCategory("agreement_MR"), frDocCategory("doc_coi"), frDocCategory("other")]).toEqual(["TAX", "AGREEMENT", "REGISTRATION", null]); expect(frField("VENDOR", "caps.sample.methods")).toBe("servicesOffered"); });
});
