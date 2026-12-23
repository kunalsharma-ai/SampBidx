import { describe, expect, it } from "vitest";
import { autoMapField, categoryFor, duplicateKeys, duplicateReasons, flattenAnswers, mapAnswers, missingItems, referenceSide, toCountryCode, normDomain, countryName } from "./onboardingHub";

const portal = {
  company: { name: "Acme Insights Ltd", website: "https://www.acme.example/about", type: "Private limited" },
  address: { line1: "1 High St", line2: "Floor 2", city: "Leeds", country: "United Kingdom", postcode: "LS1" },
  tax: { gst: "27ABCDE1234F1Z5", pan: "ABCDE1234F" },
  contacts: { primary: { name: "Ann Lee", email: "ann@acme.example", phone: "+44 1" }, accounts: { name: "Bo", email: "bo@acme.example" } },
  commercial: { currency: "GBP", paymentTerms: "Net 30", invoiceEmail: "ap@acme.example" },
  sign: { name: "Ann Lee", designation: "Director" },
  extra: [{ question: "How did you hear about us?", answer: "Event" }, { question: "Services required", answer: ["CATI", "Online"] }],
};

describe("Onboarding Hub mapping", () => {
  const m = mapAnswers("CLIENT", flattenAnswers(portal));
  it("fills the profile from the portal's sections", () => {
    expect(m.profile).toMatchObject({
      companyName: "Acme Insights Ltd", website: "https://www.acme.example/about", entityType: "Private limited", address1: "1 High St", address2: "Floor 2", city: "Leeds", postalCode: "LS1", country: "United Kingdom",
      taxNumber: "27ABCDE1234F1Z5", pan: "ABCDE1234F", contactName: "Ann Lee", email: "ann@acme.example", phone: "+44 1", currency: "GBP", invoiceEmail: "ap@acme.example", servicesRequired: ["CATI", "Online"],
    });
    expect(m.profile.accountsContact).toContain("bo@acme.example");
    expect(m.profile.signatory).toBe("Ann Lee\nDirector");
  });
  it("keeps every other answer under Additional information", () => {
    expect(m.extra).toEqual([{ path: "extra.how_did_you_hear_about_us", label: "How did you hear about us?", value: "Event" }]);
  });
  it("own mapping wins, and can keep an answer out of the profile", () => {
    const a = flattenAnswers({ x1: "Zed Co", email: "z@z.example" });
    const r = mapAnswers("CLIENT", a, { x1: "companyName", email: "_extra" });
    expect(r.profile).toEqual({ companyName: "Zed Co" });
    expect(r.extra.map((e) => e.path)).toEqual(["email"]);
  });
  it("services follow the side", () => {
    expect(autoMapField("services", "Services", "VENDOR")).toBe("servicesOffered");
    expect(autoMapField("services", "Services", "CLIENT")).toBe("servicesRequired");
  });
});

describe("Onboarding Hub helpers", () => {
  it("categories come from the mapping, the upload field, then the file name", () => {
    expect(categoryFor("f1", "scan.pdf", { f1: "NDA" })).toBe("NDA");
    expect(categoryFor("gstCertificate", "scan.pdf")).toBe("TAX");
    expect(categoryFor("upload", "Certificate of incorporation.pdf")).toBe("REGISTRATION");
    expect(categoryFor("upload", "scan.pdf")).toBe("OTHER");
  });
  it("finds shared duplicate keys", () => {
    const a = duplicateKeys({ companyName: "Acme Ltd", website: "http://acme.example", email: "A@acme.example" });
    const b = duplicateKeys({ companyName: "ACME", website: "https://www.acme.example/x" });
    expect(duplicateReasons(a, b).sort()).toEqual(["name", "website"]);
  });
  it("sides, countries, domains and missing items", () => {
    expect(referenceSide("FR-VEN-0001")).toBe("VENDOR");
    expect(referenceSide("FR-MSA-0001")).toBe("CLIENT");
    expect(toCountryCode("India")).toBe("IN");
    expect(toCountryCode("Nowhere")).toBeNull();
    expect(normDomain("n/a")).toBeNull();
    expect(missingItems({ companyName: "A" }, ["TAX"])).toEqual(["Business email", "Company registration document"]);
  });
});

describe("countries", () => {
  it("knows every country by name or code, and nothing else", () => {
    expect(["Nepal", "np", "UK", "Czechia", "Côte d’Ivoire", "Turkey", "India", "United States"].map(toCountryCode)).toEqual(["NP", "NP", "GB", "CZ", "CI", "TR", "IN", "US"]);
    expect(["European Union", "World", "", "ZZ", "Mars"].map(toCountryCode)).toEqual([null, null, null, null, null]);
    expect(countryName("NP")).toBe("Nepal");
  });
});
