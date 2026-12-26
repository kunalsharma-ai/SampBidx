import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import ExcelJS from "exceljs";
import { IMPORT_KINDS, importFields, IMPORTS, masterList, REPORT_COLUMNS, type ImportKind } from "@sampbidx/core";
import type { AuthUser } from "../common/context";
import { CurrentUser } from "../common/decorators";
import { rateLimit } from "../common/ratelimit";
import { safeCell, sendTable } from "../common/table";
import { ImportsService } from "./imports.service";
import type { RowResult } from "./kinds";

const TONES = ["FF4F46E5", "FF0284C7", "FF15803D", "FFDB2777", "FFB45309"];
const RESULT: Record<RowResult["state"], string> = { new: "New", fill: "Changed", person: "Another contact", same: "Already there", check: "Needs a decision", skip: "Left out", error: "Cannot be used" };
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const fileName = (s: string) => s.replace(/\.\w+$/, "").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 80) || "import";
const attach = (res: Response, name: string) => { res.setHeader("Content-Type", XLSX); res.setHeader("Content-Disposition", `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`); };

/** Files with records of every kind. Each kind has its own right; nobody gets around the rights of the records themselves. */
@Controller("imports")
export class ImportsController {
  constructor(private imports: ImportsService) {}

  /** Kinds this person may import. */
  @Get("kinds")
  kinds(@CurrentUser() u: AuthUser) { return IMPORT_KINDS.map((k) => ({ key: k, allowed: this.imports.allowed(u, k) })); }

  @Get()
  history(@CurrentUser() u: AuthUser, @Query() q: unknown) { return this.imports.history(u, q); }

  @Get("runs/:id")
  run(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.imports.run(u, id); }

  @Get("runs/:id/report")
  async report(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("format") format: string | undefined, @Res() res: Response) { return this.send(res, format, await this.imports.report(u, id)); }

  @Get(":kind/template")
  async template(@CurrentUser() u: AuthUser, @Param("kind") kindKey: string, @Query("format") format: string | undefined, @Query("list") list: string | undefined, @Res() res: Response) {
    const kind = this.imports.kind(u, kindKey), def = IMPORTS[kind], fields = importFields(kind, list), label = kind === "master-data" ? masterList(list ?? "")?.label ?? def.label : def.label;
    if (format === "csv") return sendTable(res, "csv", `SampBidX ${label} template`, fields.map((f) => f.label), [fields.map((f) => f.example)]);
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(label.slice(0, 30)), groups = [...new Set(fields.map((f) => f.group))];
    ws.columns = fields.map((f) => ({ header: f.required ? `${f.label}` : f.label, key: f.key, width: Math.min(44, Math.max(16, f.label.length + 6, f.example.length + 2)) }));
    ws.addRow(Object.fromEntries(fields.map((f) => [f.key, f.example]))).font = { italic: true, color: { argb: "FF64748B" } };
    ws.getRow(1).eachCell((cell, i) => { cell.font = { bold: true, color: { argb: "FFFFFFFF" } }; cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TONES[groups.indexOf(fields[i - 1].group) % TONES.length] } }; });
    ws.getRow(1).height = 24; ws.views = [{ state: "frozen", ySplit: 1, xSplit: 1 }];
    const help = wb.addWorksheet("How to fill it in"); help.columns = [{ width: 28 }, { width: 12 }, { width: 90 }];
    const extra: Record<ImportKind, [string, string][]> = {
      clients: [["Several contacts", "Repeat the company name in the next row with another contact person. Both people are added to one client."]], vendors: [["Changing vendors", "Export your vendors, change the file and import it with \"Replace with the values of the file\"."]],
      bids: [["Existing bids", "They are never changed by a file. Every row becomes a new request with its own number."]], "master-data": [["Entries that exist", "They stay as they are, also in another spelling."]],
    };
    for (const [a, c] of [["Start", `Replace the grey example row, then enter one ${def.one} per row.`], ...extra[kind], ["Your own columns", "Other headings and another order are fine. You match the columns after the upload."], ["Limits", `Up to ${def.maxRows.toLocaleString("en-US")} rows and 8 MB for each file.`]]) help.addRow([a, "", c]);
    help.addRow([]); help.addRow(["Column", "Required", "How to write it"]).font = { bold: true };
    for (const f of fields) help.addRow([f.label, f.required ? "Yes" : "No", f.hint ?? (f.list ? "Choose a value of your Master Data, or write a new one" : f.example ? `For example ${f.example}` : "")]);
    help.getColumn(1).font = { bold: true }; help.getColumn(3).alignment = { wrapText: true };
    attach(res, `SampBidX-${label.replace(/\W+/g, "-").toLowerCase()}-import.xlsx`); return res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  /** Checks every row and saves nothing. */
  @HttpCode(200)
  @Post(":kind/check")
  check(@CurrentUser() u: AuthUser, @Param("kind") kind: string, @Body() body: unknown) { rateLimit(`import-check:${u.id}`, 240, 10 * 60_000, "Too many checks. Please wait a few minutes."); return this.imports.check(u, kind, body); }

  /** Rows of a file that need work, before anything was imported. */
  @HttpCode(200)
  @Post(":kind/report")
  async before(@CurrentUser() u: AuthUser, @Param("kind") kind: string, @Query("format") format: string | undefined, @Body() body: unknown, @Res() res: Response) { rateLimit(`import-check:${u.id}`, 240, 10 * 60_000, "Too many checks. Please wait a few minutes."); return this.send(res, format, await this.imports.preview(u, kind, body)); }

  @HttpCode(202)
  @Post(":kind/run")
  async start(@CurrentUser() u: AuthUser, @Param("kind") kind: string, @Body() body: unknown) { rateLimit(`import:${u.id}`, 40, 10 * 60_000, "Too many imports. Please wait a few minutes."); return { id: (await this.imports.start(u, kind, body)).id }; }

  /** The original columns first, so that the corrected file can be uploaded as it is. */
  private async send(res: Response, format: string | undefined, r: Awaited<ReturnType<ImportsService["report"]>>) {
    const name = `${fileName(r.name)}-report`, why = (x: RowResult) => [x.match ? [x.match.reason, [x.match.name, x.match.code && `(${x.match.code})`].filter(Boolean).join(" ")].filter(Boolean).join(": ") : "", x.sameAsRow ? `Same as row ${x.sameAsRow}` : "", ...x.notes].filter(Boolean).join("; ");
    // Corrections for fields without a column of their own stand behind the last column of the file.
    const width = Math.max(r.headers.length, ...Object.values(r.mapping).map((i) => i + 1), 0), keys = Object.fromEntries(Object.entries(r.mapping).map(([k, i]) => [i, k]));
    const heads = Array.from({ length: width }, (_, i) => r.headers[i] ?? keys[i] ?? `Column ${i + 1}`), header = [...heads, ...REPORT_COLUMNS];
    const line = (x: (typeof r.rows)[number]) => [...heads.map((_, i) => x.cells[i] ?? ""), x.row, RESULT[x.state], why(x)];
    if (format === "csv") return sendTable(res, "csv", name, header, r.rows.map(line));
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Report");
    ws.columns = header.map((h, i) => ({ header: h, width: i === header.length - 1 ? 70 : Math.min(36, Math.max(14, h.length + 4)) }));
    for (const x of r.rows) {
      const row = ws.addRow(line(x).map((v) => (typeof v === "number" ? v : safeCell(v)))); row.getCell(header.length).alignment = { wrapText: true, vertical: "top" };
      for (const k of x.bad ?? []) if (r.mapping[k] !== undefined) row.getCell(r.mapping[k] + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFECACA" } };
    }
    ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }];
    attach(res, `${name}.xlsx`); return res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }
}
