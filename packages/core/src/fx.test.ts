import { describe, expect, it } from "vitest";
import { convertTotals, rebaseEcb, toBase } from "./fx";

const t = { base: "USD", rates: { EUR: { currency: "EUR", rate: "1.1", effectiveDate: "2026-12-15", source: "MANUAL" }, GBP: { currency: "GBP", rate: "1.25", effectiveDate: "2026-12-10", source: "ECB" } } };
describe("currency conversion", () => {
  it("converts with known rates and refuses to guess", () => {
    expect(toBase("100", "EUR", t)).toBe("110.00");
    expect(toBase("100", "USD", t)).toBe("100.00");
    expect(toBase("100", "INR", t)).toBeNull();
  });
  it("adds totals and lists missing currencies with the oldest rate date", () => {
    const r = convertTotals({ USD: "10", EUR: "100", GBP: "100", INR: "5000" }, t);
    expect(r.total).toBe("245.00");
    expect(r.missing).toEqual(["INR"]);
    expect(r.ratesAsOf).toBe("2026-12-10");
    expect(r.complete).toBe(false);
  });
  it("re-bases the ECB daily file", () => {
    const xml = `<Cube><Cube time='2026-12-15'><Cube currency='USD' rate='1.0500'/><Cube currency='GBP' rate='0.8400'/><Cube currency='INR' rate='89.25'/><Cube currency='JPY' rate='160.1'/></Cube></Cube>`;
    const r = rebaseEcb(xml, "USD");
    expect(r.date).toBe("2026-12-15");
    expect(Number(r.rates.EUR)).toBeCloseTo(1.05, 6);
    expect(Number(r.rates.GBP)).toBeCloseTo(1.25, 6);
    expect(Number(r.rates.INR)).toBeCloseTo(1.05 / 89.25, 8);
  });
});

import { joinBaseUrl } from "./integrations";
describe("SampForce base URL", () => {
  it("accepts the bare server address, the address ending in the API path, and a hosting prefix", () => {
    expect(joinBaseUrl("https://sf.example", "/api/v1/sampbidx/health")).toBe("https://sf.example/api/v1/sampbidx/health");
    expect(joinBaseUrl("https://sf.example/api/v1/sampbidx", "/api/v1/sampbidx/health")).toBe("https://sf.example/api/v1/sampbidx/health");
    expect(joinBaseUrl("https://sf.example/api/v1/sampbidx/", "/api/v1/sampbidx/rfqs?updated_since=x")).toBe("https://sf.example/api/v1/sampbidx/rfqs?updated_since=x");
    expect(joinBaseUrl("https://sf.example/crm", "/api/v1/sampbidx/health")).toBe("https://sf.example/crm/api/v1/sampbidx/health");
    expect(joinBaseUrl("https://sf.example/crm/api/v1/sampbidx", "/api/v1/sampbidx/clients")).toBe("https://sf.example/crm/api/v1/sampbidx/clients");
  });
});

import { stripQuotedReply, findBidRefs } from "./followups";
describe("reading e-mail replies", () => {
  it("keeps only the new text of a reply", () => {
    expect(stripQuotedReply("We accept the UK part.\n\nOn Tue, 15 Dec 2026 at 10:00, Priya <p@x.com> wrote:\n> Please find our quote")).toBe("We accept the UK part.");
    expect(stripQuotedReply("Too expensive.\r\n\r\nFrom: Priya\r\nSent: Monday\r\nTo: Omar\r\nSubject: Quote")).toBe("Too expensive.");
    expect(stripQuotedReply("Fine by us\n-- \nOmar Ruiz")).toBe("Fine by us");
    expect(stripQuotedReply("> only quoted")).toBe("> only quoted");
  });
  it("finds bid references", () => {
    expect(findBidRefs("Re: Quotation BID-2026-0002 and bid-2026-0002 / BID-2026-0010")).toEqual(["BID-2026-0002", "BID-2026-0010"]);
  });
});
