import { limitRefusal } from "../company/limits";
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { ImportRun, Prisma } from "@prisma/client";
import { allowsAction, guessImportColumns, importFields, importHeaderRow, IMPORTS, IMPORT_KINDS, isImportKind, masterKey, masterList, type ImportKind } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, type AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";
import { MasterService } from "../master/master";
import { ensurePlaces } from "../master/places";
import { BidsAdapter } from "./bids.adapter";
import { ClientsAdapter } from "./clients.adapter";
import { readFile } from "./file";
import { type FileRow, type ImportAdapter, type NewValues, type Plan, type PlanInput, type RowResult } from "./kinds";
import { MasterAdapter } from "./master.adapter";
import { VendorsAdapter } from "./vendors.adapter";

export const importBody = z.object({
  name: z.string().trim().min(1).max(200), dataBase64: z.string().min(1).max(11_500_000), sheet: z.string().max(100).optional(),
  /** Master Data: the list the entries belong to */
  list: z.string().max(40).optional(),
  mapping: z.record(z.string().max(40), z.number().int().min(0).max(199)).optional(),
  /** What happens with a record that is there already */
  existing: z.enum(["skip", "fill", "update"]).optional(),
  /** Which rules recognise a record that is there already. All of them when left out. */
  rules: z.array(z.string().max(20)).min(1, "Keep at least one rule to find duplicates").max(10).optional(),
  /** Row number of the file: what a person decided for it */
  decisions: z.record(z.string().regex(/^\d+$/), z.enum(["new", "fill", "update", "skip"])).default({}),
  /** Row number: field: corrected value */
  edits: z.record(z.string().regex(/^\d+$/), z.record(z.string().max(40), z.string().max(50_000))).default({}),
  /** Adds values that Master Data does not have yet to their lists */
  addValues: z.boolean().default(false),
  /** Imports a file that was imported before */
  again: z.boolean().default(false),
});
/** A run without a sign of life for this long was interrupted. Its transaction was undone by the database. */
const LOST_AFTER = 3 * 60_000;
const BIG = new Set(["states", "cities", "designations", "countries"]);
type Prepared = Awaited<ReturnType<ImportsService["prepare"]>>;

/** Whether a person may import this kind of record */
export function mayImport(u: AuthUser, kind: ImportKind) { const d = IMPORTS[kind]; return !!u.tenantId && can(u, d.feature, "edit") && allowsAction(u.access[d.feature], "import") && (!d.needs || (can(u, d.needs, "edit") && allowsAction(u.access[d.needs], "create") && (kind === "master-data" || allowsAction(u.access[d.needs], "edit")))); }
/** Files can name records a colleague may not open: everybody sees their own imports, Admins those of shared lists, Super Admins all. */
export function importScope(u: AuthUser): Prisma.ImportRunWhereInput {
  const kinds = IMPORT_KINDS.filter((k) => mayImport(u, k)), tenantId = u.tenantId as string;
  if (u.level === "super") return { tenantId, kind: { in: kinds } };
  return { tenantId, kind: { in: kinds }, OR: [{ createdById: u.id }, ...(u.level === "admin" ? [{ kind: { in: kinds.filter((k) => k !== "bids") } }] : [])] };
}

/** One way in for files of every kind. An adapter knows the records; everything else is the same for all of them. */
@Injectable()
export class ImportsService {
  private log = new Logger("Import"); private adapters: Record<ImportKind, ImportAdapter>;
  constructor(private prisma: PrismaService, private audit: AuditService, private master: MasterService, clients: ClientsAdapter, vendors: VendorsAdapter, bids: BidsAdapter, entries: MasterAdapter) {
    this.adapters = { clients, vendors, bids, "master-data": entries };
  }

  allowed(u: AuthUser, kind: ImportKind) { return mayImport(u, kind); }
  kind(u: AuthUser, kind: string): ImportKind {
    if (!isImportKind(kind)) throw new NotFoundException("Unknown kind of import");
    if (!this.allowed(u, kind)) throw new ForbiddenException(`You may not import ${IMPORTS[kind].label.toLowerCase()}. A Super Admin can give you this right.`);
    return kind;
  }

  /** Reads the file, finds the headings and puts corrections in their place. */
  private async prepare(kind: ImportKind, body: unknown) {
    const b = parse(importBody, body), def = IMPORTS[kind];
    if (kind === "master-data" && !masterList(b.list ?? "")) throw new BadRequestException("Choose the list the entries belong to");
    const list = kind === "master-data" ? b.list : undefined;
    const existing = b.existing ?? def.modes[0]; if (!def.modes.includes(existing)) throw new BadRequestException("This choice is not available for this kind of import");
    const file = await readFile(b.name, b.dataBase64);
    const sheet = file.sheets.find((s) => s.name === b.sheet) ?? file.sheets.find((s) => s.rows.length > 1 && importHeaderRow(kind, s.rows, list) >= 0 && Object.keys(guessImportColumns(kind, s.rows[importHeaderRow(kind, s.rows, list)] ?? [], list)).length > 0) ?? file.sheets.find((s) => s.rows.length > 1) ?? file.sheets[0];
    const at = importHeaderRow(kind, sheet.rows, list), headers = (sheet.rows[at] ?? []).map((h) => h.trim());
    const rows: FileRow[] = sheet.rows.map((cells, i) => ({ row: i + 1, cells })).slice(at + 1).filter((r) => r.cells.some((c) => c.trim()));
    if (!rows.length) throw new BadRequestException(`The file has headings but no ${def.many} below them`);
    if (rows.length > def.maxRows) throw new BadRequestException(`A file can have at most ${def.maxRows.toLocaleString("en-US")} rows. Split it into smaller files.`);
    const fields = importFields(kind, list), keys = new Set(fields.map((f) => f.key));
    const mapping = Object.fromEntries(Object.entries(b.mapping ?? guessImportColumns(kind, headers, list)).filter(([k, i]) => keys.has(k) && i < headers.length)) as Record<string, number>;
    // A correction for a field without a column gets a column of its own behind the last one.
    let width = Math.max(headers.length, ...rows.map((r) => r.cells.length)); const map = { ...mapping };
    for (const [row, change] of Object.entries(b.edits)) {
      const r = rows.find((x) => x.row === Number(row)); if (!r) continue; r.cells = [...r.cells];
      for (const [k, v] of Object.entries(change)) { if (!keys.has(k)) continue; if (map[k] === undefined) map[k] = width++; while (r.cells.length <= map[k]) r.cells.push(""); r.cells[map[k]] = v; }
    }
    const missing = fields.filter((f) => f.required && map[f.key] === undefined).map((f) => f.key);
    return { b, def, kind, list, existing, hash: file.hash, sheets: file.sheets.map((s) => s.name), sheet: sheet.name, headers, rows, fields, mapping, map, missing, rules: new Set(b.rules ?? def.rules.map((r) => r.key)) };
  }

  /** One spelling for the values of Master Data, and a memory of the ones it does not have. */
  private async speller(tenantId: string, p: Prepared) {
    const lists = [...new Set(p.fields.map((f) => f.list).filter((l): l is string => !!l && !BIG.has(l)))], unknown: NewValues = new Map();
    const rows = lists.length ? await this.master.rows(tenantId, { list: { in: lists } }) : [];
    const known = new Map(rows.filter((r) => r.active).map((r) => [`${r.list}:${r.valueKey}`, r.value])), off = new Set(rows.filter((r) => !r.active).map((r) => `${r.list}:${r.valueKey}`));
    const spell = (list: string, v: string) => {
      if (!v || !lists.includes(list)) return v; const key = `${list}:${masterKey(v)}`, have = known.get(key); if (have) return have;
      if (!off.has(key)) { const m = unknown.get(list) ?? new Map<string, string>(); if (!m.has(masterKey(v)) && m.size < 500) m.set(masterKey(v), v.slice(0, 200)); unknown.set(list, m); }
      return unknown.get(list)?.get(masterKey(v)) ?? v;
    };
    return { spell, unknown };
  }
  private async plan(tx: Prisma.TransactionClient, u: AuthUser, p: Prepared) {
    const tenantId = u.tenantId as string, { spell, unknown } = await this.speller(tenantId, p);
    const input: PlanInput = { tx, u, tenantId, fileName: p.b.name, list: p.list, fields: p.fields, rows: p.rows, mapping: p.map, existing: p.existing, rules: p.rules, decisions: p.b.decisions, spell };
    return { plan: await this.adapters[p.kind].plan(input), unknown };
  }
  private summary(plan: Plan) {
    const n = (s: string) => plan.results.filter((r) => r.state === s).length;
    return { rows: plan.results.length, added: plan.added, updated: plan.updated, contacts: plan.contacts, same: n("same"), check: n("check"), skipped: n("skip"), failed: n("error") };
  }
  private values(unknown: NewValues) { return [...unknown].map(([list, m]) => ({ list, label: masterList(list)?.label ?? list, values: [...m.values()] })).filter((x) => x.values.length); }

  /** Reads and checks the file. Nothing is saved. */
  async check(u: AuthUser, kindKey: string, body: unknown) {
    const kind = this.kind(u, kindKey), p = await this.prepare(kind, body), tenantId = u.tenantId as string;
    if (kind === "master-data" && (p.list === "states" || p.list === "cities")) await ensurePlaces(this.prisma);
    const before = await this.prisma.importRun.findFirst({ where: { tenantId, kind, list: p.list ?? null, fileHash: p.hash, status: "DONE" }, orderBy: { createdAt: "desc" } });
    const out = { sheets: p.sheets, sheet: p.sheet, headers: p.headers, mapping: p.mapping, sample: p.rows.slice(0, 3).map((r) => r.cells), rows: p.rows.length, missing: p.missing, before: before ? { id: before.id, at: before.createdAt, by: await this.nameOf(before.createdById), added: before.added, updated: before.updated } : null };
    if (p.missing.length) return { ...out, results: [], summary: null, newValues: [], canAddValues: false };
    const { plan, unknown } = await this.plan(this.prisma, u, p);
    const cells = new Map(p.rows.map((r) => [r.row, r.cells]));
    return { ...out, columns: p.map, results: plan.results.map((r) => ({ ...r, cells: p.fields.flatMap((f) => (p.map[f.key] === undefined ? [] : [String(cells.get(r.row)?.[p.map[f.key]] ?? "").slice(0, 500)])) })), summary: this.summary(plan), newValues: this.values(unknown), canAddValues: can(u, "master_data", "edit") };
  }

  /** Starts an import. The work goes on after the answer, and `run` tells how far it is. */
  async start(u: AuthUser, kindKey: string, body: unknown): Promise<{ id: string; done: Promise<void> }> {
    const kind = this.kind(u, kindKey), p = await this.prepare(kind, body), tenantId = u.tenantId as string;
    if (p.missing.length) throw new BadRequestException(`Choose the column for: ${p.fields.filter((f) => p.missing.includes(f.key)).map((f) => f.label).join(", ")}`);
    if (p.b.addValues && !(can(u, "master_data", "edit") && allowsAction(u.access.master_data, "create"))) throw new ForbiddenException("You may not add entries to Master Data");
    if (p.list === "states" || p.list === "cities") await ensurePlaces(this.prisma);
    await this.sweep(tenantId);
    const run = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`import:${tenantId}:${kind}`}))`;
      if (await tx.importRun.findFirst({ where: { tenantId, kind, status: "RUNNING" }, select: { id: true } })) throw new ConflictException(`Another import of ${p.def.many} is running. Wait until it is finished.`);
      const before = p.b.again ? null : await tx.importRun.findFirst({ where: { tenantId, kind, list: p.list ?? null, fileHash: p.hash, status: "DONE" }, orderBy: { createdAt: "desc" } });
      if (before) throw new ConflictException({ message: "This file was imported before. Confirm that you want to import it again.", before: { id: before.id, at: before.createdAt, by: await this.nameOf(before.createdById) } });
      return tx.importRun.create({ data: { tenantId, kind, list: p.list, fileName: p.b.name, fileHash: p.hash, status: "RUNNING", rows: p.rows.length, createdById: u.id } });
    });
    return { id: run.id, done: this.execute(u, p, run) };
  }

  /** Everything is written in one transaction: after a failure nothing of the file is left behind. */
  private async execute(u: AuthUser, p: Prepared, run: ImportRun) {
    const tenantId = run.tenantId; let last = 0;
    try {
      const done = await this.prisma.$transaction(async (tx) => {
        await this.adapters[p.kind].lock(tx, tenantId);
        // Checked again inside the lock: somebody may have added the same records since the preview.
        const { plan, unknown } = await this.plan(tx, u, p), sum = this.summary(plan);
        // Written outside the transaction, so that others can see it while the work goes on.
        await plan.save(tx, async (n) => { if (Date.now() - last < 250) return; last = Date.now(); await this.prisma.importRun.update({ where: { id: run.id }, data: { progress: Math.min(n, run.rows) } }); });
        const added = p.b.addValues ? this.values(unknown) : [];
        for (const l of added) await tx.masterItem.createMany({ data: l.values.map((value) => ({ tenantId, list: l.list, value, valueKey: masterKey(value), data: l.list === "departments" ? { ref: value } : {}, createdById: u.id })), skipDuplicates: true });
        const cells = new Map(p.rows.map((r) => [r.row, r.cells]));
        // Kept with the import, so the rows that need work can be downloaded later: without the ones that simply went in.
        const rest = plan.results.filter((r) => r.state !== "new" && r.state !== "person" && (r.state !== "fill" || r.notes.length) || (r.state === "new" && r.notes.length)).map((r) => ({ ...r, cells: cells.get(r.row) ?? [] }));
        await tx.importRun.update({ where: { id: run.id }, data: { status: "DONE", progress: run.rows, rows: sum.rows, added: sum.added, updated: sum.updated, contacts: sum.contacts, skipped: sum.same + sum.check + sum.skipped, failed: sum.failed, finishedAt: new Date(), report: { headers: p.headers, mapping: p.map, rows: rest, newValues: added } as object } });
        return { plan, sum, added };
      }, { timeout: 10 * 60_000, maxWait: 30_000 });
      await this.audit.log(u, `${p.kind === "master-data" ? "master" : p.kind}.imported`, { entityType: "ImportRun", entityId: run.id, details: { file: p.b.name, list: p.list, ...done.sum, ...(done.added.length ? { newValues: Object.fromEntries(done.added.map((a) => [a.list, a.values.length])) } : {}) } });
      await done.plan.after?.();
    } catch (e) {
      this.log.error(`${p.kind} ${run.id}: ${(e as Error).stack ?? e}`);
      // The database's own words do not help anybody who uploads a list.
      const error = e instanceof HttpException ? e.message : limitRefusal(e)?.message ?? "The import was interrupted by a technical problem. Nothing was saved. Please try again.";
      await this.prisma.importRun.updateMany({ where: { id: run.id, status: "RUNNING" }, data: { status: "FAILED", error, failed: run.rows, finishedAt: new Date() } }).catch(() => undefined);
    }
  }
  private sweep(tenantId: string) {
    return this.prisma.importRun.updateMany({ where: { tenantId, status: "RUNNING", updatedAt: { lt: new Date(Date.now() - LOST_AFTER) } }, data: { status: "FAILED", error: "The import was interrupted. Nothing was saved. Please try again.", finishedAt: new Date() } });
  }

  private async nameOf(id: string) { return (await this.prisma.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? null; }
  private where(u: AuthUser) { return importScope(u); }
  async history(u: AuthUser, q: unknown) {
    const f = parse(z.object({ kind: z.string().max(20).optional(), status: z.enum(["RUNNING", "DONE", "FAILED"]).optional(), page: z.coerce.number().int().min(1).max(10_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }), q);
    if (!u.tenantId) throw new ForbiddenException("Not available here"); await this.sweep(u.tenantId);
    const where: Prisma.ImportRunWhereInput = { AND: [this.where(u), { ...(f.kind ? { kind: f.kind } : {}), ...(f.status ? { status: f.status } : {}) }] };
    const [total, rows] = await Promise.all([this.prisma.importRun.count({ where }), this.prisma.importRun.findMany({ where, orderBy: { createdAt: "desc" }, skip: (f.page - 1) * f.pageSize, take: f.pageSize, omit: { report: true } })]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return { total, page: f.page, pageSize: f.pageSize, items: rows.map((r) => this.view(r, names.get(r.createdById) ?? null)) };
  }
  private view(r: Omit<ImportRun, "report">, by: string | null) {
    return { id: r.id, kind: r.kind, list: r.list, fileName: r.fileName, status: r.status, progress: r.progress, rows: r.rows, added: r.added, updated: r.updated, contacts: r.contacts, skipped: r.skipped, failed: r.failed, error: r.error, by, createdAt: r.createdAt, finishedAt: r.finishedAt };
  }
  private async load(u: AuthUser, id: string) { const r = await this.prisma.importRun.findFirst({ where: { AND: [this.where(u), { id }] } }); if (!r) throw new NotFoundException("Import not found"); return r; }
  async run(u: AuthUser, id: string) { await this.sweep(u.tenantId ?? ""); const { report, ...r } = await this.load(u, id), x = report as { rows?: unknown[]; newValues?: { label: string; values: string[] }[] }; return { ...this.view(r, await this.nameOf(r.createdById)), reportRows: x.rows?.length ?? 0, newValues: x.newValues ?? [] }; }

  /** The rows that need work with their original cells, from a finished run or from a file that is being checked. */
  async report(u: AuthUser, id: string) { const r = await this.load(u, id), x = r.report as { headers?: string[]; mapping?: Record<string, number>; rows?: (RowResult & { cells: string[] })[] }; return { name: r.fileName, headers: x.headers ?? [], mapping: x.mapping ?? {}, rows: x.rows ?? [] }; }
  async preview(u: AuthUser, kindKey: string, body: unknown) {
    const kind = this.kind(u, kindKey), p = await this.prepare(kind, body); if (p.missing.length) throw new BadRequestException("Match the required columns first");
    const { plan } = await this.plan(this.prisma, u, p), cells = new Map(p.rows.map((r) => [r.row, r.cells]));
    return { name: p.b.name, headers: p.headers, mapping: p.map, rows: plan.results.filter((r) => r.state !== "new" && r.state !== "person" || r.notes.length).map((r) => ({ ...r, cells: cells.get(r.row) ?? [] })) };
  }
}
