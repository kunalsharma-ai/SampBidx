import { describe, expect, it } from "vitest";
import { frDocCategory, frField, frFormKind, readFrForm } from "./frForms";
import { client, vendor } from "../../../apps/api/test/fr-samples";
import { flattenAnswers, hubField, mapAnswers } from "./onboardingHub";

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
