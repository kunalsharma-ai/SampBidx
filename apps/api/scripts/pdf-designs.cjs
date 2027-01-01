/* Makes the small pictures of the PDF designs (apps/web/public/pdf-designs). All names and figures are invented.
 * Build the API first. Needs pdftoppm and ImageMagick: node scripts/pdf-designs.cjs (in apps/api) */
const { execFileSync } = require("node:child_process"); const { mkdtempSync, writeFileSync } = require("node:fs"); const { tmpdir } = require("node:os"); const { join } = require("node:path");
const { PDF_THEMES } = require("@sampbidx/core"); const { drawPdf, DEFAULT_SECTIONS } = require("../dist/documents/pdf.js");
const rows = [["India", "300", "30", "350 to 400", "14.50", "4350.00"], ["Germany", "200", "25", "Best efforts", "28.75", "5750.00"], ["Brazil", "250", "30", "260", "18.00", "4500.00"], ["United Kingdom", "200", "20", "220", "31.00", "6200.00"]];
const out = join(__dirname, "..", "..", "web", "public", "pdf-designs"), dir = mkdtempSync(join(tmpdir(), "designs-"));
const logo = (name, mark, color) => execFileSync("convert", ["-size", "760x140", "xc:none", "-fill", color, "-draw", mark, "-font", join(__dirname, "..", "assets", "fonts", "SourceSans3-Bold.ttf"), "-pointsize", "92", "-fill", "#111827", "-gravity", "West", "-annotate", "+140+0", name, "-trim", "png:-"]);
const logos = { company: logo("Meridian", "circle 65,70 65,15", "#6D28D9"), client: logo("HelixPharma", "polygon 65,15 15,120 115,120", "#0F9D58") };
const snapshot = {
  ref: "BID-2027-0012", title: "Nurses attitude study 2027", category: "quantitative", currency: "USD", clientName: "Helix Pharma", contactName: "Daniel Osei", contactEmail: "daniel@helix.example", companyName: "Meridian Insights", senderName: "Asha Mehta", senderEmail: "asha@meridian.example", validUntil: "2027-01-31",
  company: { address: "12 Lake Road, Sector 5, New Delhi 110001, India", phone: "+91 11 5550 0148", email: "bids@meridian.example", website: "www.meridian.example" },
  countries: rows.map(([country, completes, ir]) => ({ country, countryName: country, values: { segment: "Healthcare / Nurses", methodology: "Online survey (CAWI)", language: "English", age: "25-60", completes, loi: "15", ir } })),
  quote: { currency: "USD", lines: rows.map(([country, quantity, , feasibility, unitPrice, lineTotal]) => ({ label: "Completes", component: "quantitative", country, quantity, unitPrice, lineTotal, feasibility })), subtotal: "20800.00", discountTotal: "0", minimumChargeAdjustment: "0", charges: [{ label: "Project setup fee", amount: "250.00" }], taxes: [], taxTotal: "0", grandTotal: "21050.00", advance: null },
};
(async () => {
  for (const t of PDF_THEMES) {
    const pdf = join(dir, `${t.key}.pdf`);
    writeFileSync(pdf, await drawPdf(snapshot, { type: "QUOTATION", theme: t.key, layout: "detailed", sections: DEFAULT_SECTIONS, summary: "We will survey registered nurses in four markets through our verified healthcare panel, with double opt-in and licence checks." }, { ref: snapshot.ref, version: 1, origin: "https://example.com", issued: new Date("2027-01-01T09:00:00Z") }, logos));
    execFileSync("pdftoppm", ["-r", "130", "-f", "1", "-l", "1", "-png", "-singlefile", pdf, pdf.slice(0, -4)]);
    execFileSync("convert", [`${pdf.slice(0, -4)}.png`, "-resize", "360x509!", "-quality", "88", join(out, `${t.key}.webp`)]);
  }
  console.log(`${PDF_THEMES.length} pictures written`);
})();
