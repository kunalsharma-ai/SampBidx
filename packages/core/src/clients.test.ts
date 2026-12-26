import { describe, expect, it } from "vitest";
import { companyDomain, companyNameKey, guessClientColumns, headerRow, identityKeys, mergeFromSource, readClientRow, sameContact } from "./clients";

describe("recognising a company", () => {
  it("ignores legal forms, accents and punctuation, but not real words", () => {
    for (const n of ["ACME Foods", "Acme Foods Pvt. Ltd.", "acme-foods, Inc.", "Acme Foods Private Limited", "Acmé Foods S.A."]) expect(companyNameKey(n)).toBe("acmefoods");
    expect(companyNameKey("Costco")).toBe("costco"); expect(companyNameKey("Marco")).toBe("marco"); expect(companyNameKey("The Limited Edition")).toBe("thelimitededition"); expect(companyNameKey("Limited")).toBe("limited");
    expect(companyNameKey("日本電気")).toBe("日本電気".normalize("NFKD")); expect(companyNameKey("AT&T Inc")).toBe("atandt");
  });
  it("does not treat a page on a shared site as the company's own address", () => {
    expect(companyDomain("https://www.linkedin.com/company/acme")).toBeNull(); expect(companyDomain("WWW.Acme.example/about")).toBe("acme.example");
    expect(identityKeys({ name: "Acme Ltd", website: "acme.example", taxId: "n/a", registrationNo: "AB-12345" }).map((k) => k.key)).toEqual(["w:acme.example", "r:AB12345", "n:acme"]);
  });
  it("knows the same person", () => {
    expect(sameContact({ name: "A", email: "x@a.example" }, { name: "B", email: "X@a.example" })).toBe(true);
    expect(sameContact({ name: "Ann", email: "x@a.example" }, { name: "Ann", email: "y@a.example" })).toBe(false); expect(sameContact({ name: "Ann" }, { name: "ann ", email: "y@a.example" })).toBe(true);
  });
});

describe("reading a file", () => {
  it("matches headings of common exports", () => {
    expect(guessClientColumns(["Account Name", "Billing Country", "Email", "Phone", "First Name", "Industry"])).toEqual({ name: 0, country: 1, contactEmail: 2, contactPhone: 3, industry: 5 });
    expect(guessClientColumns(["Company", "Name", "E-mail ID", "Title"])).toEqual({ name: 0, contactName: 1, contactEmail: 2, designation: 3 });
    expect(guessClientColumns(["Name", "Contact Person", "GST No."])).toEqual({ name: 0, contactName: 1, taxId: 2 });
  });
  it("finds the heading row under a title", () => { expect(headerRow([["Client list 2026"], [""], ["S.No", "Client Name", "Country"], ["1", "Acme", "India"]])).toBe(2); });
  it("keeps what it can use and names what it leaves out", () => {
    const map = guessClientColumns(["Company name", "Website", "Country", "Currency", "Contact person", "Contact email", "Relationship"]);
    expect(readClientRow(["  Acme   Foods ", "acme.example", "UK", "£", "Ann", "ann@acme.example; bob@acme.example", "Lead"], map)).toMatchObject({ company: { name: "Acme Foods", website: "acme.example", country: "GB", currency: "GBP", type: "PROSPECT" }, contact: { name: "Ann", email: "ann@acme.example" }, errors: [], notes: [expect.stringContaining("first email")] });
    const bad = readClientRow(["Acme", "see notes", "Atlantis", "$", "", "ann(at)acme", "Friend"], map);
    expect(bad.errors).toEqual([]); expect(bad.notes).toHaveLength(5); expect(bad.company).toMatchObject({ website: null, country: null, currency: null, type: "CLIENT" }); expect(bad.contact).toBeNull();
    expect(readClientRow(["n/a", "", "", "", "Ann", "", ""], map).errors).toEqual(["Company name is missing"]);
    expect(readClientRow(["x".repeat(201)], map).errors[0]).toContain("longer than 200");
  });
});

describe("updates from another application", () => {
  it("fills, follows and keeps", () => {
    const r = mergeFromSource({ website: null, industry: "Retail", city: "Pune", state: "", name: "Acme" }, { website: "a.example", industry: "Food", city: "Delhi", state: "MH", name: "acme", currency: null }, { industry: "Retail", city: "Mumbai", state: "MH" });
    expect(r.set).toEqual({ website: "a.example", industry: "Food" }); expect(r.kept).toEqual(["city"]); expect(r.values).toMatchObject({ city: "Delhi", industry: "Food" });
  });
  it("reports a kept value once", () => { const now = { city: "Pune" }; const a = mergeFromSource(now, { city: "Delhi" }, {}); expect(a.kept).toEqual(["city"]); expect(mergeFromSource(now, { city: "Delhi" }, a.values)).toMatchObject({ set: {}, kept: [] }); });
});
