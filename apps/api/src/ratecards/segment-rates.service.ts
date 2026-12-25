import { BadRequestException, Injectable } from "@nestjs/common";
import ExcelJS from "exceljs";
import Decimal from "decimal.js";
import { bandLabel, countryByCode, findSegment, fxConvert, parseCsv, parseMarketSheet, parseRateHtml, parseSegmentSheet, priceSegment, resolveRate, SCOPE_PRIORITY, segmentFeasibility, segmentLabel, segmentLines, type PricingMode, type RateMarket, type RateSegment, type SegmentParse } from "@sampbidx/core";
import { FxService } from "../fx/fx";
import { RateCardService, type ActiveCard } from "./ratecards.service";

export interface RateRow { country: string; segment?: string | null; loi?: number | null; ir?: number | null; qty?: number | null; audience?: string | null; component?: string | null }
export interface RateHit { rate: string; currency: string; source: string; estimated: boolean; explanation: string; scope: string; cardRate: string; cardCurrency: string }

/** Finds the price of each country of a bid on the segment-wise cards, and reads and writes their files. */
@Injectable()
export class SegmentRatesService {
  constructor(private cards: RateCardService, private fx: FxService) {}

  /** The best rate for one row. A segment is priced from its own table; cards without that segment only count with their ordinary slabs. */
  hit(cards: ActiveCard[], r: RateRow, mode: PricingMode = "hybrid") {
    const loi = r.loi ?? null, ir = r.ir ?? null;
    const ready = cards.map((c) => { const seg = r.segment && loi !== null && ir !== null ? segmentLines(c, r.segment, r.country) : []; return { ...c, lines: seg.length ? seg : c.lines, seg: !!seg.length }; });
    // The card's own bands decide between two values, so a segment is looked up by band and not by nearest slab.
    for (const c of ready.filter((x) => x.seg).sort((a, b) => SCOPE_PRIORITY.indexOf(a.scope) - SCOPE_PRIORITY.indexOf(b.scope))) {
      const p = priceSegment(c, { segment: r.segment as string, country: r.country, loi: loi as number, ir: ir as number });
      if (!p || (!p.exact && mode === "strict")) continue;
      return { rate: new Decimal(p.cpi).toFixed(4), currency: c.currency, source: `${c.name} v${c.version}${p.exact ? "" : " (estimated)"}`, estimated: !p.exact, scope: c.scope, explanation: `${p.label}, LOI ${bandLabel(p.loi)} min, IR ${bandLabel(p.ir)}%${p.multiplier !== 1 ? `, ${p.base} × ${p.multiplier} for ${countryByCode(r.country)?.name ?? r.country}` : ""}`, feasibility: p.feasibility };
    }
    const plain = ready.filter((c) => !c.seg && c.lines.length);
    const m = plain.length ? resolveRate(plain, { country: r.country, loi, ir, qty: r.qty ?? null, audience: r.audience ?? null, component: r.component ?? null }, mode, "nearest") : null;
    return m ? { rate: m.rate, currency: m.currency, source: m.source, estimated: m.estimated, explanation: m.explanation, scope: m.scope, feasibility: null } : null;
  }

  /** Client prices for a bid that is being written, in the bid's currency. */
  async quote(tenantId: string, clientId: string | null, currency: string, rows: RateRow[], bidId?: string) {
    const cards = clientId ? await this.cards.clientCards(tenantId, clientId, bidId) : await this.cards.masterCards(tenantId);
    const table = await this.fx.table(tenantId);
    return rows.map((r) => {
      const h = this.hit(cards, r);
      if (!h) return { country: r.country, rate: null, feasibility: null, problem: r.segment && !cards.some((c) => findSegment(c.segments, r.segment as string)) ? "no_segment" : r.segment && (r.loi == null || r.ir == null) ? "incomplete" : "no_rate" };
      const { feasibility, ...hit } = h;
      const rate = h.currency === currency ? new Decimal(h.rate).toFixed(2) : fxConvert(h.rate, h.currency, currency, table);
      return { country: r.country, rate: rate === null ? null : ({ ...hit, rate: new Decimal(rate).toFixed(2), currency, cardRate: h.rate, cardCurrency: h.currency } as RateHit), feasibility, problem: rate === null ? `no_exchange_rate:${h.currency}` : null };
    });
  }

  /** Segments a person can choose on a bid: those with a price on a card in use. */
  async choices(tenantId: string, clientId: string | null) {
    const cards = clientId ? await this.cards.clientCards(tenantId, clientId) : await this.cards.masterCards(tenantId);
    const seen = new Map<string, { panel: string; name: string; label: string }>();
    for (const c of cards) for (const s of c.segments) if (!seen.has(segmentLabel(s).toLowerCase())) seen.set(segmentLabel(s).toLowerCase(), { panel: s.panel, name: s.name, label: segmentLabel(s) });
    return [...seen.values()];
  }

  async read(name: string, dataBase64: string, target?: { panel: string; name: string }): Promise<SegmentParse> {
    const buf = Buffer.from(dataBase64, "base64"); const ext = name.toLowerCase().split(".").pop();
    if (ext === "html" || ext === "htm") {
      const r = parseRateHtml(buf.toString("utf8"));
      if (!target || !r.segments.length) return r;
      const one = findSegment(r.segments, segmentLabel(target)) ?? (r.segments.length === 1 ? { ...r.segments[0], ...target } : null);
      return one ? { segments: [one], markets: [], errors: [] } : { segments: [], markets: [], errors: [{ row: 1, message: `This file has no segment called ${segmentLabel(target)}` }] };
    }
    if (ext === "csv" || ext === "txt") return { ...parseSegmentSheet(parseCsv(buf.toString("utf8").replace(/^\ufeff/, "")), target), markets: [] };
    if (ext !== "xlsx") throw new BadRequestException("Upload the rate card as HTML, Excel (.xlsx) or CSV");
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw new BadRequestException("This Excel file could not be opened. Save it as .xlsx and try again."); }
    const out: SegmentParse = { segments: [], markets: [], errors: [] };
    for (const ws of wb.worksheets) {
      const rows: string[][] = [];
      ws.eachRow({ includeEmpty: true }, (row) => { const c: string[] = []; for (let i = 1; i <= Math.min(row.cellCount, 80); i++) { const v = row.getCell(i).value; c.push(v == null ? "" : typeof v === "object" ? String((v as { result?: unknown }).result ?? (v as { text?: unknown }).text ?? ((v as { richText?: { text: string }[] }).richText ?? []).map((x) => x.text).join("")) : String(v)); } rows.push(c); });
      if (!rows.some((r) => r.some(Boolean))) continue;
      const m = parseMarketSheet(rows);
      const err = (e: { row: number; message: string }) => ({ row: e.row, message: `${ws.name}: ${e.message}` });
      if (m.markets.length || m.errors.length) { if (!target) { out.markets.push(...m.markets); out.errors.push(...m.errors.map(err)); } continue; }
      const hasSegment = rows.some((r) => r.some((c) => /^segment( name)?$/i.test(c.trim())));
      const s = parseSegmentSheet(rows, target ?? (hasSegment ? undefined : { panel: "General", name: ws.name }));
      for (const x of s.segments) if (!out.segments.some((y) => y.id === x.id)) out.segments.push(x);
      out.errors.push(...s.errors.map(err));
    }
    return out;
  }

  /** The upload format, filled with the card's prices. Segments with other bands get their own sheet. */
  async write(segments: RateSegment[], markets: RateMarket[]) {
    const wb = new ExcelJS.Workbook(); const groups = new Map<string, RateSegment[]>();
    for (const s of segments) { const k = JSON.stringify(s.ir); groups.set(k, [...(groups.get(k) ?? []), s]); }
    let n = 0;
    for (const list of groups.values()) {
      const ws = wb.addWorksheet(n++ ? `Rates ${n}` : "Rates");
      ws.addRow(["Panel", "Segment", "LOI", ...list[0].ir.map(([a, b]) => `${b}-${a}%`)]);
      for (const s of list) {
        if (s.feasibility) ws.addRow([s.panel, s.name, "Feasibility (N)", ...s.ir.map((_, j) => { const f = segmentFeasibility(s, 0, j); return j === 0 ? s.feasibility![0] : j === s.ir.length - 1 ? `${s.feasibility![1]}-${s.feasibility![2]}` : f ? f.join("-") : ""; })]);
        s.rates.forEach((r, i) => ws.addRow([s.panel, s.name, `${s.loi[i][0]}-${s.loi[i][1]} Min`, ...r.map((v) => v ?? "")]));
      }
      ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1, xSplit: 3 }]; ws.getColumn(1).width = 20; ws.getColumn(2).width = 38; ws.getColumn(3).width = 16;
    }
    if (markets.length) {
      const ws = wb.addWorksheet("Markets"); ws.addRow(["Country", "CPI multiplier", "Feasibility factor"]);
      for (const m of markets) ws.addRow([countryByCode(m.country)?.name ?? m.country, m.cpi, m.feasibility]);
      ws.getRow(1).font = { bold: true }; ws.columns.forEach((c) => { c.width = 24; });
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
