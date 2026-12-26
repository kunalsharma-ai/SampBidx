import { BadRequestException, Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import type { Company, Contact, Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import { CLIENT_COLUMNS, companyDomain, guessClientColumns, headerRow, identityKeys, masterKey, MATCH_REASON, parseCsv, readClientRow, sameContact, type ClientRow, type ContactInput } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { MasterService } from "../master/master";
import { ClientIntakeService } from "./client-intake.service";
import { lockCompanies } from "./companies.service";

export const MAX_IMPORT_ROWS = 5000;
const KEYS = CLIENT_COLUMNS.map((c) => c.key) as [string, ...string[]];
export const importBody = z.object({
  name: z.string().trim().min(1).max(200), dataBase64: z.string().min(1).max(11_500_000), sheet: z.string().max(100).optional(),
  mapping: z.partialRecord(z.enum(KEYS), z.number().int().min(0).max(199)).optional(),
  /** What happens with a company that is in the list already */
  existing: z.enum(["fill", "skip"]).default("fill"),
  /** Row number of the file: what a person decided for it */
  decisions: z.record(z.string().regex(/^\d+$/), z.enum(["new", "fill", "skip"])).default({}),
  dryRun: z.boolean().default(true),
});
type Body = z.infer<typeof importBody>;

/** new: added. fill: completes a client. person: another contact of a client in the same file. same: nothing new. check: a person has to decide. skip: left out by a person. error: cannot be used. */
export type RowState = "new" | "fill" | "person" | "same" | "check" | "skip" | "error";
export interface RowResult { row: number; name: string; contact: string; state: RowState; notes: string[]; match?: { id: string; code: string; name: string; reason: string }; sameAsRow?: number }
type Target = { id: string; row?: number; code?: string; now: Record<string, unknown>; contacts: { name: string; email: string | null }[]; add: ContactInput[]; set: Record<string, unknown>; type?: "BOTH"; sources: string[] };

const cellText = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v !== "object") return String(v);
  if ("richText" in v) return v.richText.map((x) => x.text).join("");
  if ("text" in v) return typeof v.text === "object" ? cellText(v.text as ExcelJS.CellValue) : String(v.text ?? "");
  if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
  return "";
};
/** CSV as Excel saves it: UTF-8, UTF-16 or Windows letters, separated by comma, semicolon or tab. */
function csvRows(buf: Buffer): string[][] {
  let t: string;
  if (buf[0] === 0xff && buf[1] === 0xfe) t = buf.toString("utf16le");
  else { try { t = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { t = new TextDecoder("windows-1252").decode(buf); } }
  t = t.replace(/^\ufeff/, "");
  const first = t.split(/\r?\n/, 1)[0], n = (c: string) => first.split(c).length;
  const sep = [",", ";", "\t"].sort((a, b) => n(b) - n(a))[0];
  if (sep === ",") return parseCsv(t);
  // The reader knows commas only: outside quotation marks the two signs change places.
  let quoted = false, out = "";
  for (const ch of t) { if (ch === '"') quoted = !quoted; out += quoted ? ch : ch === sep ? "," : ch === "," ? "\u0001" : ch; }
  return parseCsv(out).map((r) => r.map((c) => c.replace(/\u0001/g, ",")));
}

@Injectable()
export class ClientImportService {
  constructor(private prisma: PrismaService, private audit: AuditService, private intake: ClientIntakeService, private master: MasterService) {}

  private async sheets(name: string, dataBase64: string): Promise<{ name: string; rows: string[][] }[]> {
    const buf = Buffer.from(dataBase64, "base64"), ext = name.toLowerCase().split(".").pop();
    if (ext === "csv" || ext === "txt") return [{ name: "CSV", rows: csvRows(buf) }];
    if (ext === "xls") throw new BadRequestException("Old .xls files cannot be read. Open the file, save it as .xlsx and upload it again.");
    if (ext !== "xlsx") throw new BadRequestException("Upload an Excel (.xlsx) or CSV file");
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw new BadRequestException("This Excel file could not be opened. Save it as .xlsx and try again. A file with a password cannot be read."); }
    return wb.worksheets.filter((w) => w.state === "visible").map((ws) => {
      const rows: string[][] = [];
      ws.eachRow({ includeEmpty: false }, (row, n) => { if (n > MAX_IMPORT_ROWS + 2000) return; const cells: string[] = []; for (let i = 1; i <= Math.min(row.cellCount, 200); i++) cells.push(cellText(row.getCell(i).value).trim()); rows[n - 1] = cells; });
      for (let i = 0; i < rows.length; i++) rows[i] ??= [];
      return { name: ws.name, rows };
    });
  }

  /** Spelling of the lists people choose from, so "market research" becomes "Market Research". Unknown values stay as they are. */
  private async spelling(tenantId: string) {
    const lists = { industry: "industries", clientCategory: "businessCategories", entityType: "companyTypes", companySize: "companySizes", paymentTerms: "paymentTerms", department: "departments" } as Record<string, string>;
    const known = new Map((await this.master.rows(tenantId, { list: { in: Object.values(lists) }, active: true })).map((r) => [`${r.list}:${r.valueKey}`, r.value]));
    return (field: string, v: string | null) => (v && lists[field] ? known.get(`${lists[field]}:${masterKey(v)}`) ?? v : v);
  }

  /** Reads and checks the file. With `dryRun` nothing is saved; otherwise everything is saved together or, after a failure, nothing at all. */
  async run(u: AuthUser, body: unknown) {
    const b = parse(importBody, body), tenantId = u.tenantId as string;
    const sheets = (await this.sheets(b.name, b.dataBase64)).filter((s) => s.rows.some((r) => r.some(Boolean)));
    if (!sheets.length) throw new BadRequestException("The file is empty");
    const sheet = sheets.find((s) => s.name === b.sheet) ?? sheets.find((s) => s.rows.length > 1) ?? sheets[0];
    const at = headerRow(sheet.rows), headers = sheet.rows[at].map((h) => h.trim());
    const list = sheet.rows.map((cells, i) => ({ row: i + 1, cells })).slice(at + 1).filter((r) => r.cells.some((c) => c.trim()));
    if (!list.length) throw new BadRequestException("The file has headings but no clients below them");
    if (list.length > MAX_IMPORT_ROWS) throw new BadRequestException(`A file can have at most ${MAX_IMPORT_ROWS.toLocaleString("en-US")} rows. Split it into smaller files.`);
    const mapping = Object.fromEntries(Object.entries(b.mapping ?? guessClientColumns(headers)).filter(([, i]) => (i as number) < headers.length)) as Record<string, number>;
    const out = { sheets: sheets.map((s) => s.name), sheet: sheet.name, headers, mapping, sample: list.slice(0, 3).map((r) => r.cells), rows: list.length };
    if (mapping.name === undefined) { if (b.dryRun) return { ...out, results: [], summary: null, importId: null }; throw new BadRequestException("Choose the column with the company name"); }
    const spell = await this.spelling(tenantId);
    const read = list.map((r) => {
      const x = readClientRow(r.cells, mapping);
      for (const k of Object.keys(x.company)) if (k !== "name" && k !== "type") x.company[k] = spell(k, x.company[k]);
      if (x.contact) x.contact.department = spell("department", x.contact.department);
      return { row: r.row, cells: r.cells, ...x };
    });
    const work = async (tx: Prisma.TransactionClient) => {
      if (!b.dryRun) await lockCompanies(tx, tenantId);
      const p = await this.plan(tx, tenantId, read, b);
      const importId = b.dryRun ? null : await this.save(tx, u, b, p, { headers, read });
      return { ...out, results: p.results, summary: p.summary, importId };
    };
    const done = b.dryRun ? await work(this.prisma) : await this.prisma.$transaction(work, { timeout: 120_000, maxWait: 20_000 });
    if (done.importId) await this.audit.log(u, "client.imported", { entityType: "ClientImport", entityId: done.importId, details: { file: b.name, ...done.summary } });
    return done;
  }

  private async plan(tx: Prisma.TransactionClient, tenantId: string, read: (ClientRow & { row: number })[], b: Body) {
    const index = await this.intake.index(tenantId);
    await this.intake.refresh(tx, tenantId, index);
    const hits = new Map(read.flatMap((r) => { const h = r.errors.length ? null : index.find(r.company); return h ? [[r.row, h] as const] : []; }));
    const known = new Map((await tx.company.findMany({ where: { tenantId, id: { in: [...new Set([...hits.values()].map((h) => h.company.id))] } }, include: { contacts: true } })).map((c) => [c.id, target(c)]));
    const fresh: Target[] = [], byKey = new Map<string, Target>(), results: RowResult[] = [];
    /** What the row adds to a company that is there already. Nothing written there is ever replaced. */
    const complete = (t: Target, r: ClientRow) => {
      let n = 0;
      for (const [k, v] of Object.entries(r.company)) if (v && k !== "type" && k !== "name" && !t.now[k]) { t.now[k] = v; t.set[k] = v; n++; }
      const person = !!r.contact && !t.contacts.some((c) => sameContact(c, r.contact as ContactInput));
      if (person) { t.contacts.push(r.contact as ContactInput); t.add.push(r.contact as ContactInput); }
      return { fields: n, person };
    };
    for (const r of read) {
      const base = { row: r.row, name: r.company.name, contact: r.contact?.name ?? "", notes: [...r.notes] };
      if (r.errors.length) { results.push({ ...base, state: "error", notes: [...r.errors, ...r.notes] }); continue; }
      const choice = b.decisions[String(r.row)], hit = hits.get(r.row), t = hit && known.get(hit.company.id);
      const match = hit ? { id: hit.company.id, code: hit.company.code, name: hit.company.name, reason: MATCH_REASON[hit.reason] } : undefined;
      if (choice === "skip") { results.push({ ...base, state: "skip", match }); continue; }
      if (hit && t && choice !== "new") {
        // Two companies can share a name. With different websites nobody but a person can tell.
        const a = companyDomain(r.company.website), z = companyDomain(hit.company.website);
        if (hit.reason === "name" && a && z && a !== z && choice !== "fill") { results.push({ ...base, state: "check", match, notes: [`Same name, but another website (${z})`, ...base.notes] }); continue; }
        if (b.existing === "skip" && choice !== "fill") { results.push({ ...base, state: "same", match }); continue; }
        if (t.now.type === "VENDOR") { t.type = "BOTH"; t.now.type = "BOTH"; }
        const c = complete(t, r);
        results.push({ ...base, state: c.fields || c.person || t.type ? "fill" : "same", match, notes: [...(c.fields ? [`Completes ${c.fields} empty ${c.fields === 1 ? "field" : "fields"}`] : []), ...(c.person ? ["Adds the contact"] : []), ...base.notes] });
        continue;
      }
      const keys = identityKeys(r.company), twin = choice === "new" ? undefined : keys.map((k) => byKey.get(k.key)).find(Boolean);
      if (twin) { const c = complete(twin, r); results.push({ ...base, state: c.person ? "person" : "same", sameAsRow: twin.row }); continue; }
      const made: Target = { id: randomUUID(), row: r.row, now: { ...r.company }, contacts: r.contact ? [r.contact] : [], add: r.contact ? [r.contact] : [], set: {}, sources: ["IMPORT"] };
      fresh.push(made); for (const k of keys) if (!byKey.has(k.key)) byKey.set(k.key, made);
      results.push({ ...base, state: "new", match });
    }
    const n = (...s: RowState[]) => results.filter((r) => s.includes(r.state)).length;
    const filled = [...known.values()].filter((t) => Object.keys(t.set).length || t.add.length || t.type);
    const summary = { rows: read.length, added: n("new"), filled: filled.length, contacts: fresh.reduce((a, t) => a + t.add.length, 0) + filled.reduce((a, t) => a + t.add.length, 0), same: n("same"), check: n("check"), skipped: n("skip"), problems: n("error") };
    return { results, summary, fresh, filled };
  }

  private async save(tx: Prisma.TransactionClient, u: AuthUser, b: Body, p: Awaited<ReturnType<ClientImportService["plan"]>>, file: { headers: string[]; read: { row: number; cells: string[] }[] }) {
    const tenantId = u.tenantId as string;
    if (p.fresh.length) {
      const codes = await this.codes(tx, tenantId, p.fresh.length);
      await tx.company.createMany({ data: p.fresh.map((t, i) => { const { currency, ...c } = t.now as Record<string, string | null>; return { ...(c as { name: string; type: "CLIENT" }), currency: currency ?? "USD", id: t.id, tenantId, code: codes[i], sources: t.sources, createdById: u.id }; }) });
    }
    for (const t of p.filled) await tx.company.update({ where: { id: t.id }, data: { ...t.set, ...(t.type ? { type: t.type } : {}), sources: [...new Set([...t.sources, "IMPORT"])] } });
    await tx.contact.createMany({ data: [...p.fresh, ...p.filled].flatMap((t) => { const had = t.contacts.length - t.add.length; return t.add.map((c, i) => ({ ...c, tenantId, companyId: t.id, isPrimary: !had && !i, defaultTo: !had && !i })); }) });
    const cells = new Map(file.read.map((r) => [r.row, r.cells]));
    // Kept with the import, so the rows that need work can be downloaded later: without the ones that simply went in.
    const rest = p.results.filter((r) => r.state === "error" || r.state === "check" || r.state === "same" || r.state === "skip" || r.notes.length).map((r) => ({ ...r, cells: cells.get(r.row) ?? [] }));
    const s = p.summary;
    return (await tx.clientImport.create({ data: { tenantId, fileName: b.name, rows: s.rows, added: s.added, filled: s.filled, contacts: s.contacts, skipped: s.same + s.check + s.skipped, problems: s.problems, report: { headers: file.headers, rows: rest } as object, createdById: u.id } })).id;
  }

  /** Free client numbers in one step, continuing the normal ones. */
  private async codes(tx: Prisma.TransactionClient, tenantId: string, n: number) {
    const year = new Date().getUTCFullYear(), name = `company:${year}`, out: string[] = [];
    while (out.length < n) {
      const want = n - out.length;
      const c = await tx.counter.upsert({ where: { tenantId_name: { tenantId, name } }, create: { tenantId, name, value: want }, update: { value: { increment: want } } });
      const list = Array.from({ length: want }, (_, i) => `CL-${year}-${String(c.value - want + 1 + i).padStart(4, "0")}`);
      const taken = new Set((await tx.company.findMany({ where: { tenantId, code: { in: list } }, select: { code: true } })).map((x) => x.code));
      out.push(...list.filter((x) => !taken.has(x)));
    }
    return out;
  }

  /** The Excel file people fill in: headings, one example, and the accepted values. */
  async template() {
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Clients");
    ws.columns = CLIENT_COLUMNS.map((c) => ({ header: c.label, key: c.key, width: Math.max(16, c.label.length + 6, c.example.length + 2) }));
    ws.addRow(Object.fromEntries(CLIENT_COLUMNS.map((c) => [c.key, c.example]))).font = { italic: true, color: { argb: "FF64748B" } };
    const tone = { Company: "FF4F46E5", Place: "FF0284C7", Commercial: "FF15803D", Contact: "FFDB2777" };
    ws.getRow(1).eachCell((cell, i) => { cell.font = { bold: true, color: { argb: "FFFFFFFF" } }; cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: tone[CLIENT_COLUMNS[i - 1].group] } }; });
    ws.getRow(1).height = 24; ws.views = [{ state: "frozen", ySplit: 1, xSplit: 1 }];
    const help = wb.addWorksheet("How to fill it in"); help.columns = [{ width: 24 }, { width: 100 }];
    const rows: [string, string][] = [["Start", "Delete the grey example row, then enter one client per row. Only the company name is required."], ["Several contacts", "Repeat the company name in the next row with another contact person. Both people are added to one client."], ["Relationship", "Client, Prospect, Partner, or Client and vendor. Empty means Client."], ["Country", "The English name or the two-letter code, for example India or IN."], ["Currency", "The three-letter code, for example USD, EUR or INR. Empty means USD."], ["Your own columns", "Other headings and another order are fine. You match the columns after the upload."], ["Limits", `Up to ${MAX_IMPORT_ROWS.toLocaleString("en-US")} rows and 8 MB for each file.`]];
    for (const r of rows) { const x = help.addRow(r); x.getCell(1).font = { bold: true }; x.getCell(2).alignment = { wrapText: true }; }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}

function target(c: Company & { contacts: Contact[] }): Target {
  return { id: c.id, code: c.code, now: { ...c }, contacts: c.contacts.map((x) => ({ name: x.name, email: x.email })), add: [], set: {}, sources: c.sources };
}
