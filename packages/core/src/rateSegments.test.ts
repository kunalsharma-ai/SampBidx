import { describe, expect, it } from "vitest";
import { countryCode, findSegment, htmlTables, lookupRate, parseMarketSheet, parseRateHtml, parseSegmentSheet, parseTableSheets, priceSegment, segmentLines } from "./index";

// Invented figures: a customer's real rate card never belongs in the repository.
const html = `<html><script>alert(1)
const D={"tabs":[{"id":"b","name":"Business","s":[{"n":"IT {Team}","d":null,"k":"p1"},{"n":"Sales","d":"1.2","k":"p1","f":[90,5,9]},{"n":"Broken","k":"none"}],"f":[500,10,15]}],"pool":{"p1":[["1-10 Min",10,20,40],["11-20 Min",12,24,48]]}};
const IR=["100-50%","49-10%","9-1%"];
const CT=[['Base','Baseline',1,1,1]].concat('India,Asia,1.5,1.5,1;USA,NA,0.5,0.5,0.8;Atlantis,X,1,1,1'.split(';'));
</script></html>`;

describe("segment-wise rate cards", () => {
  const card = parseRateHtml(html);
  it("reads panels, segments, prices and markets from the HTML card without running it", () => {
    expect(card.segments.map((s) => `${s.panel}/${s.name}`)).toEqual(["Business/IT {Team}", "Business/Sales"]);
    expect(card.segments[1]).toMatchObject({ feasibility: [90, 5, 9], difficulty: "1.2", loi: [[1, 10], [11, 20]], ir: [[50, 100], [10, 49], [1, 9]] });
    expect(card.markets).toEqual([{ country: "IN", cpi: 1.5, feasibility: 1 }, { country: "US", cpi: 0.5, feasibility: 0.8 }]);
    expect(card.errors.map((e) => e.message)).toEqual(["Broken has no price table", 'Unknown country "Atlantis"']);
    expect(parseRateHtml("<p>hello</p>").errors).toHaveLength(1);
  });
  it("prices by segment, country, interview length and incidence", () => {
    const p = (country: string, loi: number, ir: number) => priceSegment(card, { segment: "business / it {team}", country, loi, ir });
    expect(p("IN", 15, 30)).toMatchObject({ cpi: 36, base: 24, multiplier: 1.5, exact: true });
    expect(p("US", 10, 100)?.cpi).toBe(5);
    expect(p("DE", 10, 100)?.cpi).toBe(10);
    // Between two bands the dearer cell counts
    expect(p("DE", 10.5, 49.5)).toMatchObject({ row: 1, col: 1, exact: true });
    expect(p("DE", 90, 30)).toMatchObject({ row: 1, exact: false });
    expect(priceSegment(card, { segment: "Business / Nobody", loi: 10, ir: 10 })).toBeNull();
    const f = p("DE", 10, 5)!.feasibility!; expect(f).toEqual([10, 15]); expect(p("DE", 10, 100)!.feasibility).toEqual([500, 500]);
  });
  it("works with the normal rate lookup", () => {
    const m = lookupRate(segmentLines(card, "Business / Sales", "IN"), { country: "IN", loi: 5, ir: 5, qty: 100 });
    expect(m).toMatchObject({ rate: "60.0000", exact: true });
  });
  it("reads one segment or many from a sheet and names bad rows", () => {
    const one = parseSegmentSheet([["LOI", "100-50%", "49-1%"], ["Feasibility (N)", "300", "5-9"], ["1-10 Min", "$4.50", "1,009"], ["1-10 Min", "4", "9"], ["11-20 Min", "abc", ""], ["soon", "1", "2"]], { panel: "Consumer", name: "Drinks" });
    expect(one.segments).toHaveLength(1);
    expect(one.segments[0]).toMatchObject({ rates: [[4.5, 1009]], feasibility: [300, 5, 9] });
    expect(one.errors.map((e) => e.row)).toEqual([4, 5, 6]);
    const many = parseSegmentSheet([["Panel", "Segment", "LOI", "100-50%", "49-1%"], ["A", "x", "1-5", "1", "2"], ["", "", "6-10", "2", "3"], ["B", "y", "1-5", "3", "4"]]);
    expect(many.segments.map((s) => [s.panel, s.name, s.rates.length])).toEqual([["A", "x", 2], ["B", "y", 1]]);
    expect(findSegment(many.segments, "a /  X".replace("  ", " "))).toBeTruthy();
    expect(parseSegmentSheet([["Country", "Rate"], ["US", "3"]]).errors).toHaveLength(1);
  });
  it("reads markets", () => {
    const r = parseMarketSheet([["Country", "CPI multiplier", "Feasibility factor"], ["UK", "0.75", "1"], ["Croatia", "1.15", ""], ["Mars", "1", "1"], ["Germany", "-1", "1"]]);
    expect(r.markets).toEqual([{ country: "GB", cpi: 0.75, feasibility: 1 }, { country: "HR", cpi: 1.15, feasibility: 1 }]); expect(r.errors).toHaveLength(2);
    expect(countryCode("United Arab Emirates")).toBe("AE");
  });
});

describe("tables in web pages and Word files", () => {
  it("names a table after the heading above it and reads the country list next to it", () => {
    const page = `<h2>Business &amp; IT / Cloud&nbsp;Buyers</h2><table><tr><th>LOI</th><th>100&ndash;50%</th><th>49-1%</th></tr><tr><td>1-10 Min</td><td>7</td><td>9.5</td></tr></table>
      <h2>Countries</h2><table><tr><th>Country</th><th>CPI multiplier</th></tr><tr><td>India</td><td>0.5</td></tr></table>`;
    const r = parseRateHtml(page);
    expect(r.errors).toEqual([]); expect(r.segments).toMatchObject([{ panel: "Business & IT", name: "Cloud Buyers", ir: [[50, 100], [1, 49]], rates: [[7, 9.5]] }]);
    expect(r.markets).toEqual([{ country: "IN", cpi: 0.5, feasibility: 1 }]);
  });
  it("repeats a cell that spans several rows", () => {
    const rows = htmlTables(`<table><tr><th>Panel</th><th>Segment</th><th>LOI</th><th>100-1%</th></tr><tr><td rowspan="2">Health</td><td rowspan="2">Nurses</td><td>1-10</td><td>3</td></tr><tr><td>11-20</td><td>4</td></tr></table>`);
    expect(rows[0].rows[2]).toEqual(["Health", "Nurses", "11-20", "4"]);
    expect(parseTableSheets(rows).segments).toMatchObject([{ panel: "Health", name: "Nurses", rates: [[3], [4]] }]);
  });
});
