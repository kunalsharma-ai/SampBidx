import { describe, expect, it } from "vitest";
import { combinedFeasibility, compareQuotes, sanitizeForVendors } from "./procurement";

describe("sanitizeForVendors", () => {
  it("removes client names, emails, phones and links", () => {
    const r = sanitizeForVendors("Helix Consumer Insights needs 500 completes. Contact ravi@helix.example or +91 98200 11223, see https://helix.example/brief", ["Helix Consumer Insights", "Ravi"]);
    expect(r.text).not.toMatch(/Helix|ravi@|98200|https/i);
    expect(r.text).toContain("[the client] needs 500 completes");
    expect(r.removed.map((x) => x.kind).sort()).toEqual(["email", "link", "name", "phone"]);
  });
  it("keeps short numbers such as sample sizes", () => {
    expect(sanitizeForVendors("n=1500, LOI 15", []).text).toBe("n=1500, LOI 15");
  });
});

describe("compareQuotes", () => {
  const base = { currency: "USD", sentAt: "2026-12-01T00:00:00Z" };
  it("recommends the best weighted vendor and explains why", () => {
    const res = compareQuotes([{ country: "DE", sampleSize: 500 }], [
      { ...base, inviteId: "a", vendorId: "va", vendorName: "Cheap", lines: [{ country: "DE", cpi: 4, feasible: 500 }], qualityScore: 70, submittedAt: "2026-12-01T05:00:00Z" },
      { ...base, inviteId: "b", vendorId: "vb", vendorName: "Pricey", lines: [{ country: "DE", cpi: 8, feasible: 500 }], qualityScore: 75, submittedAt: "2026-12-01T02:00:00Z" },
    ]);
    expect(res[0].recommended).toBe("a");
    expect(res[0].backup).toBe("b");
    expect(res[0].cells[0].reasons).toContain("Lowest total cost");
    expect(res[0].explanation).toMatch(/Cheap/);
  });
  it("penalises partial feasibility", () => {
    const res = compareQuotes([{ country: "FR", sampleSize: 1000 }], [
      { ...base, inviteId: "a", vendorId: "va", vendorName: "Small", lines: [{ country: "FR", cpi: 5, feasible: 200 }] },
      { ...base, inviteId: "b", vendorId: "vb", vendorName: "Full", lines: [{ country: "FR", cpi: 5.2, feasible: 1000 }] },
    ]);
    expect(res[0].recommended).toBe("b");
  });
  it("reports countries nobody quoted", () => {
    expect(compareQuotes([{ country: "JP", sampleSize: 100 }], [])[0].recommended).toBeNull();
  });
});

describe("combinedFeasibility", () => {
  it("does not simply add overlapping vendor reach", () => {
    expect(combinedFeasibility([500, 300], 30)).toBe(710);
    expect(combinedFeasibility([])).toBe(0);
  });
});
