import { BadRequestException, Injectable } from "@nestjs/common";
import ExcelJS from "exceljs";
import Decimal from "decimal.js";
import { bandLabel, countryByCode, industryList, matchCard, type BidFacts, findSegment, fxConvert, htmlTables, parseRateHtml, parseServiceList, parseTableSheets, priceSegment, priceService, rateKeysFor, resolveRate, SCOPE_PRIORITY, segmentFeasibility, segmentLabel, segmentLines, splitCsv, type ListParse, type PriceQuery, type PricingMode, type RateMarket, type RateSegment, type SegmentParse, type TableSheet } from "@sampbidx/core";
import { FxService } from "../fx/fx";
import { PrismaService } from "../common/prisma.service";
import { wordTables } from "./word-tables";
import { xlsTables } from "./xls";
import { RateCardService, type ActiveCard } from "./ratecards.service";

export type RateRow = Partial<Omit<PriceQuery, "country">> & { country: string; /** What else is known about the bid, for cards that are made for something special */ facts?: Partial<BidFacts> };
/** A row in the words of a card's conditions. What is not known stays empty, and a card that needs it is not used. */
export const factsOf = (r: RateRow): BidFacts => ({ industries: [], currency: "", methodology: null, service: r.service ?? null, loi: r.loi ?? null, ir: r.ir ?? null, sample: r.qty ?? null, ...r.facts, country: r.country });
const allowed = (c: ActiveCard, r: RateRow) => !Object.keys(c.match ?? {}).length || matchCard({ ...c, service: null }, factsOf(r)).fits;
export interface RateHit { rate: string; currency: string; source: string; estimated: boolean; explanation: string; scope: string; cardRate: string; cardCurrency: string }

type Found = Omit<RateHit, "cardRate" | "cardCurrency"> & { feasibility: [number, number] | null };
/** Finds the price of each country of a bid on the segment-wise cards, and reads and writes their files. */
@Injectable()
export class SegmentRatesService {
  constructor(private cards: RateCardService, private fx: FxService, private prisma: PrismaService) {}

  /**
   * The best rate for one row. Cards of its own service come first; what is sold per complete can also use the general survey card.
   * A card of another service never counts, because its price is for something else.
   */
  hit(cards: ActiveCard[], r: RateRow, mode: PricingMode = "hybrid"): Found | null { const x = this.find(cards, r, mode); return x && "rate" in x ? x : null; }

  find(all: ActiveCard[], r: RateRow, mode: PricingMode): Found | { missing: string[] } | null {
    const cards = all.filter((c) => allowed(c, r)); let missing: { missing: string[] } | null = null;
    // A card for a service of one product comes before the card of the service itself.
    for (const name of r.service ? rateKeysFor(r.service) : []) {
      const own = cards.filter((c) => c.service === name); if (!own.length) continue;
      const seg = own.filter((c) => c.segments.length); const found = seg.length ? this.survey(seg, r, mode) : null; if (found) return found;
      const lists = own.filter((c) => c.lines.length);
      const p = lists.length ? priceService(lists, { key: r.country, country: r.country, segment: r.segment ?? null, loi: r.loi ?? null, ir: r.ir ?? null, qty: r.qty ?? null, audience: r.audience ?? null, component: r.component ?? "quantitative", service: r.service ?? null, band: r.band ?? null, general: r.general !== false, unit: r.unit ?? null, subs: r.subs ?? [] }, mode === "strict") : null;
      if (p && "price" in p) return p.price; missing ??= p;
    }
    const general = cards.filter((c) => !c.service);
    // Lines marked "qualitative" on a general card were how groups and interviews were priced before there were cards for each service.
    const old = r.general === false ? general.map((c) => ({ ...c, segments: [], lines: r.component === "qualitative" ? c.lines.filter((l) => l.component?.toLowerCase() === "qualitative") : [] })) : general;
    return this.survey(old, r, mode) ?? missing;
  }

  private survey(cards: ActiveCard[], r: RateRow, mode: PricingMode): Found | null {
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

  /** What the client and the bid say about themselves. */
  async facts(tenantId: string, clientId: string | null, bidId?: string): Promise<Partial<BidFacts>> {
    const [client, bid] = await Promise.all([clientId ? this.prisma.company.findFirst({ where: { id: clientId, tenantId }, select: { clientCategory: true, industry: true } }) : null, bidId ? this.prisma.bid.findFirst({ where: { id: bidId, tenantId }, select: { industry: true, currency: true, workspaceId: true, rfq: { select: { projectCategory: true } } } }) : null]);
    const team = bid?.workspaceId ? await this.prisma.workspace.findUnique({ where: { id: bid.workspaceId }, select: { name: true } }) : null;
    return { industries: industryList(bid?.industry ?? client?.industry), clientCategory: client?.clientCategory ?? null, projectType: bid?.rfq?.projectCategory ?? null, businessUnit: team?.name ?? null, ...(bid ? { currency: bid.currency } : {}) };
  }

  /** Client prices for a bid that is being written, in the bid's currency. */
  async quote(tenantId: string, clientId: string | null, currency: string, rows: RateRow[], bidId?: string) {
    const cards = clientId ? await this.cards.clientCards(tenantId, clientId, bidId) : await this.cards.masterCards(tenantId);
    const [table, known] = await Promise.all([this.fx.table(tenantId), this.facts(tenantId, clientId, bidId)]);
    return rows.map((x) => { const r = { ...x, facts: { ...known, ...x.facts } };
      const key = r.key ?? r.country;
      // Rate cards are a help, not a condition: without any, people enter the price themselves.
      if (!cards.length) return { key, country: r.country, rate: null, feasibility: null, problem: "by_hand" };
      // The general survey card is only asked for a segment; a card of the service itself needs none.
      const open = !!r.service && r.general !== false && !r.segment; const f = this.find(open ? cards.filter((c) => c.service) : cards, r, "hybrid"); const h = f && "rate" in f ? f : null;
      if (!h && (f || r.general === false)) return { key, country: r.country, rate: null, feasibility: null, problem: f && "missing" in f ? `missing:${f.missing.join(",")}` : cards.some((c) => c.service && rateKeysFor(r.service ?? "").includes(c.service)) ? "no_rate" : "no_card" };
      if (!h) return { key, country: r.country, rate: null, feasibility: null, problem: open ? "choose_segment" : r.segment && !cards.some((c) => findSegment(c.segments, r.segment as string)) ? "no_segment" : r.segment && (r.loi == null || r.ir == null) ? "incomplete" : "no_rate" };
      const { feasibility, ...hit } = h;
      const rate = h.currency === currency ? new Decimal(h.rate).toFixed(2) : fxConvert(h.rate, h.currency, currency, table);
      return { key, country: r.country, rate: rate === null ? null : ({ ...hit, rate: new Decimal(rate).toFixed(2), currency, cardRate: h.rate, cardCurrency: h.currency } as RateHit), feasibility, problem: rate === null ? `no_exchange_rate:${h.currency}` : null };
    });
  }

  /** Segments a person can choose on a bid: those with a price on a card in use. */
  async choices(tenantId: string, clientId: string | null) {
    const cards = clientId ? await this.cards.clientCards(tenantId, clientId) : await this.cards.masterCards(tenantId);
    const seen = new Map<string, { panel: string; name: string; label: string }>();
    for (const c of cards) for (const s of c.segments) if (!seen.has(segmentLabel(s).toLowerCase())) seen.set(segmentLabel(s).toLowerCase(), { panel: s.panel, name: s.name, label: segmentLabel(s) });
    return [...seen.values()];
  }

  /** The tables of an uploaded file. A PDF is turned into rows on the person's own screen, so it arrives as `rows`. */
  async tables(name: string, buf: Buffer, rows?: string[][]): Promise<TableSheet[]> {
    const ext = name.toLowerCase().split(".").pop(); const title = name.replace(/\.\w+$/, "");
    if (rows) return [{ name: title, rows }];
    if (ext === "html" || ext === "htm") return htmlTables(buf.toString("utf8"));
    if (ext === "csv" || ext === "txt") return [{ name: title, rows: splitCsv(buf.toString("utf8").replace(/^\ufeff/, "")) }];
    if (ext === "docx") return wordTables(buf);
    if (ext === "xls") return xlsTables(buf);
    if (ext === "xlsx") return this.workbook(buf);
    if (ext === "doc") throw new BadRequestException("Old .doc files cannot be read. Open the file and save it as .docx, then upload it again.");
    throw new BadRequestException("Upload the rate card as HTML, Word (.docx), Excel (.xlsx, .xls), CSV or a PDF with text");
  }

  async read(name: string, dataBase64: string, target?: { panel: string; name: string }, rows?: string[][]): Promise<SegmentParse> {
    const buf = Buffer.from(dataBase64, "base64");
    if (/\.html?$/i.test(name)) {
      const r = parseRateHtml(buf.toString("utf8"));
      if (!target || !r.segments.length) return r;
      const one = findSegment(r.segments, segmentLabel(target)) ?? (r.segments.length === 1 ? { ...r.segments[0], ...target } : null);
      return one ? { segments: [one], markets: [], errors: [] } : { segments: [], markets: [], errors: [{ row: 1, message: `This file has no segment called ${segmentLabel(target)}` }] };
    }
    return parseTableSheets(await this.tables(name, buf, rows), target);
  }

  /** The price list of a service, from the tables of the file that have prices. `chosen` says by hand what a column is. */
  async readList(name: string, dataBase64: string, service: string | null, chosen?: Record<string, string>, rows?: string[][]): Promise<ListParse> {
    const sheets = await this.tables(name, Buffer.from(dataBase64, "base64"), rows);
    const read = sheets.map((x) => parseServiceList(x.rows, service, chosen)); const good = read.filter((x) => x.lines.length);
    if (!good.length) return read.find((x) => x.columns?.length) ?? { lines: [], errors: [{ row: 1, message: "No table was found in this file" }], ignored: [], columns: [] };
    const heads = new Map(good.flatMap((x) => x.columns ?? []).map((c) => [c.head, c]));
    return { lines: good.flatMap((x, i) => x.lines.map((l) => ({ ...l, id: `${i}-${l.id}` }))).slice(0, 5000), errors: good.flatMap((x) => x.errors).slice(0, 200), ignored: [...new Set(good.flatMap((x) => x.ignored))], columns: [...heads.values()] };
  }

  private async workbook(buf: Buffer): Promise<TableSheet[]> {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw new BadRequestException("This Excel file could not be opened. Save it as .xlsx and try again."); }
    return wb.worksheets.map((ws): TableSheet => {
      const rows: string[][] = [];
      ws.eachRow({ includeEmpty: true }, (row) => { const c: string[] = []; for (let i = 1; i <= Math.min(row.cellCount, 80); i++) { const v = row.getCell(i).value; c.push(v == null ? "" : typeof v === "object" ? String((v as { result?: unknown }).result ?? (v as { text?: unknown }).text ?? ((v as { richText?: { text: string }[] }).richText ?? []).map((x) => x.text).join("")) : String(v)); } rows.push(c); });
      return { name: ws.name, rows };
    });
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
