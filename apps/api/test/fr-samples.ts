/** Test data only: the exact shape in which the two onboarding forms send their answers. */
const person = (name: string, code = "DE") => ({ name, designation: name ? "Director" : "", email: name ? `${name.toLowerCase().replace(/ /g, ".")}@example.com` : "", phoneCode: code, phone: name ? "301234567" : "" });
const address = (country: string) => ({ line1: "1 Example Street", line2: "", city: "Berlin", state: "Berlin", postal: "10115", country });
/** What the client form sends. Invented data. */
export const client = () => ({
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
/** What the vendor form sends. Invented data. */
export const vendor = () => {
  const { services: _s, customServices: _c, industry: _i, ...company } = client().company;
  const { credit: _cr, ...terms } = client().terms;
  return {
    ...client(), kind: "vendor", ref: "FR-VEN-2026-XYZ789", types: ["sample", "freelance"], company, client: undefined, vendor: { name: "Example Panels" }, terms: { ...terms, conduct: true }, agreements: [{ code: "SP", title: "Sample Partner Agreement", ref: "FR-VEN-1", services: ["Consumers (B2C)"] }],
    caps: { sample: { countries: ["GB", "DE"], audiences: ["b2c", "it"], methods: ["CAWI"], panelSize: "1 – 5 million", sources: ["optin"], quality: ["iso20252", "gdpr"], integration: ["s2s"], esomar37: "yes", notes: "Mobile first" }, fieldwork: { methods: [], countries: [], cities: "", languages: [], teamSize: "", catiSeats: "", facilities: "", notes: "" }, freelance: { skills: ["dp", "translator"], languages: ["English"], experience: "10+ years", rate: "40", rateUnit: "per hour", availability: "Project basis", portfolio: "", notes: "" }, tech: { categories: [], description: "" }, custom: [{ id: "x", type: "sample", name: "Diary studies" }] },
    commercial: { paymentTerms: "90", customTerms: "", currency: "EUR", invoiceFrequency: "Monthly", effectiveDate: "2027-01-01", notes: "", bank: { holder: "Example Panels", bankName: "Example Bank", accountNo: "00112233", accountNo2: "00112233", accountType: "Current", ifsc: "", swift: "EXAMDEFF", iban: "DE00 0000", routing: "", sortCode: "", branch: "Berlin" } },
  };
};
