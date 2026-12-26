import { describe, expect, it } from "vitest";
import { CLIENT_TEMPLATES } from "./businessTemplates";
import { letterBlocks, openPlaceholders, placeholderValues, DEFAULT_PDF_THEME, EMAIL_STYLES, PDF_THEMES, VISUAL_STYLES, combineTerms, pdfDesign, quoteTables, renderBlocksHtml, renderBlocksText, renderSignatureHtml, resolveSignature, sanitizeHtml, themeByKey, withIds, withPriceTable, type QuoteSnapshot } from "./documents";
import { nextWorkingSlot, zonedTime, nextOccurrence } from "./scheduling";
import { FOLLOW_UP_TEXTS, MAIL_SNIPPETS, addToLetter } from "./mailTexts";

const snap: QuoteSnapshot = {
  ref: "BID-0007", title: "Soft drinks U&A", category: "mixed", currency: "USD", clientName: "Zenith", contactName: "Marta", companyName: "Northwind", validUntil: "2027-01-31",
  countries: [{ country: "IN", countryName: "India", values: { audience: "Adults 18-45", loi: 15, ir: 40 } }, { country: "GB", countryName: "United Kingdom", values: { methodology: "Focus groups", sessions: 4, duration: 90 } }],
  quote: { currency: "USD", lines: [{ label: "India completes", component: "quantitative", country: "IN", quantity: "500", unitPrice: "6.00", lineTotal: "3000.00" }, { label: "Focus groups", component: "qualitative", country: "GB", quantity: "4", unitPrice: "2500", lineTotal: "10000.00" }, { label: "Translation", component: "other", quantity: "1", unitPrice: "400", lineTotal: "400.00" }],
    subtotal: "13400.00", discountTotal: "400.00", minimumChargeAdjustment: "0", charges: [], taxes: [{ label: "VAT", rate: "20", amount: "2600.00" }], taxTotal: "2600.00", grandTotal: "15600.00" },
};

describe("quotation tables", () => {
  it("builds separate quantitative and qualitative tables plus a combined summary for mixed bids", () => {
    const t = quoteTables(snap);
    expect(t.quantitative?.rows[0]).toEqual(["India", "Adults 18-45", "500", "15", "40", "6.00", "3000.00"]);
    expect(t.qualitative?.rows[0][1]).toBe("Focus groups");
    expect(t.other?.rows[0][0]).toBe("Translation");
    expect(t.summary.at(-1)).toEqual(["Grand total", "USD 15,600.00"]);
    expect(t.summary.find((s) => s[0] === "Discount")).toBeTruthy();
  });
  it("renders the same figures in the e-mail body and plain text", () => {
    const style = EMAIL_STYLES.find((e) => e.key === "professional")!;
    const html = renderBlocksHtml(withIds(style.blocks), { snapshot: snap, theme: themeByKey("modern_corporate") });
    const text = renderBlocksText(withIds(style.blocks), { snapshot: snap, theme: themeByKey("modern_corporate") });
    const plain = (x: string) => x.replace(/(\d),(?=\d{3})/g, "$1");
    for (const v of ["3000.00", "10000.00", "15600.00", "Marta", "BID-0007"]) { expect(plain(html)).toContain(v); expect(plain(text)).toContain(v); }
    expect(html).toContain("10,000.00");
    for (const x of [html, text]) expect(x).toContain("Fifteen thousand six hundred Dollars");
    expect(html).not.toContain("{{");
  });
  it("hides conditional sections that do not apply", () => {
    const html = renderBlocksHtml(withIds([{ type: "paragraph", text: "Only for qual", showFor: ["qualitative"] }, { type: "paragraph", text: "Always" }]), { snapshot: snap, theme: VISUAL_STYLES[0] });
    expect(html).not.toContain("Only for qual");
    expect(html).toContain("Always");
  });
  it("escapes user text and sanitises custom HTML", () => {
    const html = renderBlocksHtml(withIds([{ type: "paragraph", text: "<script>x</script>" }, { type: "html", text: '<p onclick="x()">ok<script>bad()</script><a href="javascript:alert(1)">l</a></p>' }]), { snapshot: null, theme: VISUAL_STYLES[0] });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("javascript:");
    expect(sanitizeHtml('<img src="x" onerror="y">')).toBe('<img src="x">');
  });
  it("offers distinct visual styles and many e-mail body styles", () => {
    expect(new Set(VISUAL_STYLES.map((v) => v.layout + v.font)).size).toBeGreaterThanOrEqual(8);
    expect(EMAIL_STYLES.length).toBeGreaterThanOrEqual(18);
  });
});

describe("signatures", () => {
  it("renders and resolves by hierarchy with campaign dates", () => {
    expect(renderSignatureHtml({ name: "Asha <b>", email: "a@x.example" }, "classic")).toContain("Asha &lt;b&gt;");
    const now = new Date("2026-12-20T10:00:00Z");
    const c = [
      { id: "co", scope: "COMPANY" as const, status: "APPROVED" },
      { id: "me", scope: "USER" as const, userId: "u1", status: "APPROVED" },
      { id: "cl", scope: "CLIENT" as const, clientId: "c9", status: "APPROVED" },
      { id: "xmas", scope: "CAMPAIGN" as const, status: "APPROVED", validFrom: "2026-12-15", validTo: "2026-12-26" },
      { id: "draft", scope: "USER" as const, userId: "u1", status: "DRAFT" },
    ];
    expect(resolveSignature(c, { userId: "u1", now })?.id).toBe("xmas");
    expect(resolveSignature(c, { userId: "u1", now: new Date("2027-01-05") })?.id).toBe("me");
    expect(resolveSignature(c, { userId: "u1", clientId: "c9", now: new Date("2027-01-05") })?.id).toBe("cl");
    expect(resolveSignature(c, { userId: "u2", now: new Date("2027-01-05") })?.id).toBe("co");
    expect(resolveSignature(c, { userId: "u2", now, overrideId: "me" })?.id).toBe("me");
  });
});

describe("terms and scheduling", () => {
  it("flags conflicting terms", () => {
    const r = combineTerms([{ id: "a", title: "Quant payment", category: "quantitative", topics: { payment_days: "30" } }, { id: "b", title: "Service payment", category: "service", topics: { payment_days: "15" } }]);
    expect(r.conflicts).toHaveLength(1);
  });
  it("moves sends into working hours in the right time zone and skips weekends and holidays", () => {
    const rules = { timezone: "Asia/Kolkata", workingDays: [1, 2, 3, 4, 5], startHour: 9, endHour: 18, holidays: ["2026-12-25"] };
    // Thursday 24 Dec 2026 20:00 IST -> Friday is a holiday -> Monday 28 Dec 09:00 IST = 03:30 UTC
    expect(nextWorkingSlot(zonedTime("2026-12-24", 20, 0, "Asia/Kolkata"), rules).toISOString()).toBe("2026-12-28T03:30:00.000Z");
    // Early morning on a working day -> same day 09:00
    expect(nextWorkingSlot(zonedTime("2026-12-22", 6, 0, "Asia/Kolkata"), rules).toISOString()).toBe("2026-12-22T03:30:00.000Z");
    expect(zonedTime("2026-07-01", 9, 0, "Europe/London").toISOString()).toBe("2026-07-01T08:00:00.000Z");
  });
  it("computes recurrences with limits", () => {
    const d = new Date("2026-12-01T09:00:00Z");
    expect(nextOccurrence(d, { every: "week", interval: 2 }, 1)?.toISOString()).toBe("2026-12-15T09:00:00.000Z");
    expect(nextOccurrence(d, { every: "day", interval: 1, count: 3 }, 3)).toBeNull();
  });
});

describe("designs and ready-made texts", () => {
  it("has eleven PDF designs with unique keys and falls back to the standard one", () => {
    expect(new Set(PDF_THEMES.map((t) => t.key)).size).toBe(11);
    expect(pdfDesign("does-not-exist").key).toBe(DEFAULT_PDF_THEME);
  });
  it("adds the price table once, under the opening, and can take it out", () => {
    const blocks = withIds([{ type: "paragraph", text: "Hello" }, { type: "signature" }]);
    const on = withPriceTable(blocks, true);
    expect(on.map((b) => b.type)).toEqual(["paragraph", "quote_tables", "signature"]);
    expect(withPriceTable(on, true)).toHaveLength(3);
    expect(withPriceTable(on, false).map((b) => b.type)).toEqual(["paragraph", "signature"]);
  });
  it("puts a ready-made sentence before the closing of a letter", () => {
    expect(addToLetter("Dear Ana,\n\nAny news?\n\nKind regards,\nAsha", "We can start now.")).toBe("Dear Ana,\n\nAny news?\n\nWe can start now.\n\nKind regards,\nAsha");
    expect(addToLetter("Dear Ana", "We can start now.")).toBe("Dear Ana\n\nWe can start now.");
  });
  it("uses only placeholders that are filled in", () => {
    const known = new Set(["contact_name", "client_name", "project_name", "bid_ref", "quote_date", "validity", "sender_name", "company_name"]);
    const all = [...MAIL_SNIPPETS.map((s) => s.text), ...FOLLOW_UP_TEXTS.flatMap((t) => [t.subject, t.body])].join(" ");
    expect([...all.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).filter((k) => !known.has(k))).toEqual([]);
  });
});

describe("letters for clients as quotation e-mails", () => {
  it("turns every ready client letter into blocks with real values and no gap", () => {
    for (const t of CLIENT_TEMPLATES) {
      const blocks = withPriceTable(letterBlocks(t.html), true); expect(blocks.filter((b) => b.type === "quote_tables")).toHaveLength(1); expect(blocks.at(-1)!.type).toBe("signature");
      const vals = placeholderValues(snap, themeByKey("modern_corporate")); expect(openPlaceholders([t.subject, ...blocks.map((b) => b.text)], vals), t.name).toEqual([]);
      const text = renderBlocksText(blocks, { snapshot: snap, theme: themeByKey("modern_corporate") }); expect(text).not.toMatch(/\{\{|<\w/); expect(text).toContain("Kind regards,");
    }
    expect(openPlaceholders(["{{proposal_link}} {{proposal_link|none}} {{quotation_table}}"], {})).toEqual(["proposal_link"]);
  });
  it("leaves out logo and colours, but never the prices", () => {
    const html = renderBlocksHtml(withPriceTable(withIds([{ type: "paragraph", text: "Hello" }]), true), { snapshot: { ...snap, companyLogoUrl: "https://x.example/logo.png" }, theme: themeByKey("plain") });
    expect(html).not.toContain("logo.png"); expect(html).not.toContain("linear-gradient"); expect(html).toContain("<table");
  });
});
