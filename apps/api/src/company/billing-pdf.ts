import { join } from "path";
import PDFDocument from "pdfkit";
import { paymentState } from "@sampbidx/core";
import type { paymentView } from "./company.service";

const FONTS = join(__dirname, "..", "..", "assets", "fonts");
const NAVY = "#0B1B4A", BLUE = "#2456E6", VIOLET = "#6D3BEB", INK = "#1F2937", MUTED = "#6B7280", LINE = "#E2E8F0";
const day = (d: Date | null) => (d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const amount = (v: string, c: string) => `${c} ${v.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;

/** Invoice or receipt of one subscription payment. All names and figures come from the payment as the Console wrote it. */
export async function paymentPdf(kind: "invoice" | "receipt", p: ReturnType<typeof paymentView>, to: Record<string, string>, from: Record<string, string>): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `${kind === "invoice" ? "Invoice" : "Receipt"} ${p.number}`, Author: from.name || "SampBidx" } });
  // The wide font has every script and every currency sign.
  doc.registerFont("body", join(FONTS, "DejaVuSans.ttf")); doc.registerFont("bold", join(FONTS, "DejaVuSans-Bold.ttf"));
  const chunks: Buffer[] = []; doc.on("data", (c: Buffer) => chunks.push(c)); const end = new Promise<void>((r) => doc.on("end", () => r()));
  const L = 48, W = doc.page.width - 96, R = L + W;
  const put = (s: string, x: number, y: number, o: { w?: number; size?: number; font?: "body" | "bold"; color?: string; align?: "left" | "right" } = {}) => { doc.font(o.font ?? "body").fontSize(o.size ?? 9.5).fillColor(o.color ?? INK).text(s, x, y, { width: o.w ?? W, align: o.align ?? "left" }); return doc.y; };
  doc.rect(0, 0, doc.page.width, 128).fill(doc.linearGradient(0, 0, doc.page.width, 128).stop(0, NAVY).stop(0.6, BLUE).stop(1, VIOLET));
  put(from.name || "SampBidx", L, 40, { size: 17, font: "bold", color: "#FFFFFF", w: W * 0.55 }); put([from.address, from.taxId ? `Tax number: ${from.taxId}` : "", from.email].filter(Boolean).join("\n"), L, 66, { size: 8, color: "#DBE6FF", w: W * 0.55 });
  put(kind === "invoice" ? "INVOICE" : "RECEIPT", L, 40, { size: 20, font: "bold", color: "#FFFFFF", align: "right" }); put(p.number, L, 68, { size: 10.5, color: "#DBE6FF", align: "right" });
  let y = 156; const half = W / 2 - 12;
  put("BILLED TO", L, y, { size: 7.5, font: "bold", color: MUTED }); let a = put(to.name || "", L, y + 14, { size: 11.5, font: "bold", w: half }); a = put([to.address, to.taxId ? `Tax number: ${to.taxId}` : "", to.email].filter(Boolean).join("\n"), L, a + 3, { size: 9, color: MUTED, w: half });
  const state = paymentState(p); const facts: [string, string][] = [["Date", day(p.issuedAt)], ...(kind === "invoice" && p.dueAt ? [["Payable by", day(p.dueAt)] as [string, string]] : []), ...(p.paidAt ? [["Paid on", day(p.paidAt)] as [string, string]] : []), ...(p.method ? [["Paid by", p.method] as [string, string]] : []), ...(p.reference ? [["Reference", p.reference] as [string, string]] : []), ["Status", { DUE: "To be paid", OVERDUE: "Overdue", PAID: "Paid", VOID: "Cancelled", REFUNDED: "Refunded" }[state] ?? state]];
  let b = y; for (const [k, v] of facts) { put(k, L + half + 24, b, { w: 80, size: 8.5, color: MUTED }); b = put(v, L + half + 108, b, { w: half - 84, size: 9.5, font: "bold", align: "right" }) + 4; }
  y = Math.max(a, b) + 26;
  doc.roundedRect(L, y, W, 24, 4).fill(NAVY); put("Description", L + 12, y + 7, { size: 8.5, font: "bold", color: "#FFFFFF" }); put("Amount", L, y + 7, { size: 8.5, font: "bold", color: "#FFFFFF", w: W - 12, align: "right" }); y += 36;
  const period = p.periodFrom || p.periodTo ? `${day(p.periodFrom)}${p.periodTo ? ` to ${day(p.periodTo)}` : ""}` : "";
  put(amount(p.amount, p.currency), L, y, { w: W - 12, align: "right" }); let t = put(`SampBidx subscription: ${p.planName}`, L + 12, y, { w: W * 0.62, font: "bold" }); if (p.description) t = put(p.description, L + 12, t + 2, { w: W * 0.62, size: 9, color: MUTED }); if (period) t = put(period, L + 12, t + 2, { w: W * 0.62, size: 9, color: MUTED });
  y = t + 12; doc.moveTo(L, y).lineTo(R, y).lineWidth(0.8).strokeColor(LINE).stroke(); y += 12;
  const sum = (k: string, v: string, strong = false) => { put(k, L + W * 0.5, y, { w: W * 0.25, size: strong ? 11 : 9, font: strong ? "bold" : "body", color: strong ? NAVY : MUTED }); put(v, L + W * 0.7, y, { w: W * 0.3 - 12, size: strong ? 12 : 9.5, font: strong ? "bold" : "body", color: strong ? NAVY : INK, align: "right" }); y += strong ? 24 : 18; };
  sum("Net amount", amount(p.amount, p.currency)); if (Number(p.taxAmount) || p.taxLabel) sum(p.taxLabel || "Tax", amount(p.taxAmount, p.currency)); sum(kind === "receipt" ? "Received" : "Total", amount(p.total, p.currency), true);
  put(kind === "receipt" ? "Thank you. This receipt confirms that the amount above has arrived." : "Please name the invoice number with your payment. Questions about this invoice: open Company Setup and write to the SampBidx team.", L, y + 26, { size: 8.5, color: MUTED });
  doc.end(); await end; return Buffer.concat(chunks);
}
