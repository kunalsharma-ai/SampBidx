import { ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma, type IncomingRfq, type Rfq } from "@prisma/client";
import { readRfq, rfqTarget, TERMINAL_STAGES, type MapRules, type FieldMap, type ReadRfq, type RfqStage } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { nextRef } from "../common/counters";
import { openRfq, textHash } from "../ops/flow";
import { NotifyService } from "../notifications/notify.service";
import { FilesService, MAX_FILE_BYTES } from "../files/files.service";
import { ClientIntakeService, type CompanyIndex } from "../directory/client-intake.service";
import { wasDeleted } from "../records/deleted";
import { SendersService } from "../performance/senders.service";
import { fetchBytes } from "../onboarding/safe-fetch";

type Tx = Prisma.TransactionClient;
type Item = Record<string, unknown>;
export type IntakeResult = "created" | "updated" | "unchanged" | "duplicates" | "conflicts" | "deleted" | "waiting" | "failed";
export interface IntakeRules { rfqMap?: FieldMap; rfqRules?: MapRules; auto: boolean; clients: boolean }
export interface SavedFile { name: string; url: string | null; size?: number | null; mime?: string | null; state: "SAVED" | "WAITING" | "FAILED"; attachmentId?: string; error?: string }

const MAX_TRIES = 8;
/** 2, 4, 8 … minutes, at most six hours */
export const nextTry = (n: number) => (n >= MAX_TRIES ? null : new Date(Date.now() + Math.min(2 ** n, 360) * 60_000));
const DATES = ["dueAt", "receivedAt", "projectStartAt"], SPEC = ["sampleSize", "audience", "methodology", "ir", "loi", "targetCompletes", "languages", "timeline"];
const COLUMNS = ["title", "clientCompany", "contactName", "contactEmail", "contactPhone", "priority", "description", "instructions", "countries", "industry", "projectCategory", "projectDuration", "budget", "currency", ...DATES];
/** How a bid remembers its request. Two applications may use the same number, so an API request carries its key as well. */
const bidOrigin = (source: string, externalId: string): [string, string] => (source === "SAMPFORCE" ? [source, externalId] : ["API", `${source.slice(4)}:${externalId}`]);
export const sourceName = (source: string) => (source === "SAMPFORCE" ? "SampForce" : "API");

/** Bid fields as one flat list, so what was received can be compared with what the bid says now. */
function flat(x: ReadRfq): Item {
  const { reference: _r, salesRep: _s, salesRepEmail: _e, sourceStatus: _t, scope, ...v } = x.values;
  return { ...v, ...(scope !== undefined ? { notes: scope } : {}) };
}
function ofRfq(r: Rfq): Item {
  const spec = (r.spec ?? {}) as Item;
  return { ...Object.fromEntries(COLUMNS.map((k) => [k, (r as unknown as Item)[k]])), ...Object.fromEntries([...SPEC, "notes"].map((k) => [k, spec[k]])) };
}
const norm = (k: string, v: unknown) => (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length) ? "" : k === "projectStartAt" ? new Date(v as string).toISOString().slice(0, 10) : DATES.includes(k) ? new Date(v as string).toISOString() : Array.isArray(v) ? [...v].sort().join("|") : k === "budget" ? String(Number(v)) : String(v).trim());
/** Splits flat bid fields into columns and the specification. */
function columns(f: Item, spec: Item = {}) {
  const out: Item = {}, s: Item = { ...spec };
  for (const [k, v] of Object.entries(f)) { if (k === "notes" || SPEC.includes(k)) s[k] = v; else if (COLUMNS.includes(k)) out[k] = DATES.includes(k) ? new Date(v as string) : k === "budget" ? String(v) : v; }
  return { ...out, spec: s as object } as Item;
}

/**
 * The one way in for requests from another application. A request is written to a list first; it becomes a bid by itself or when
 * somebody chooses it. The same request never becomes two bids, and what a person changed on a bid is never overwritten.
 */
@Injectable()
export class RfqIntakeService {
  private log = new Logger("RfqIntake");
  private working = new Set<Promise<unknown>>();
  constructor(private prisma: PrismaService, private notify: NotifyService, private files: FilesService, private intake: ClientIntakeService, private senders: SendersService) {}

  /** Tests and a clean stop wait for downloads that still run. */
  async idle() { while (this.working.size) await Promise.all([...this.working]); }
  private later(p: Promise<unknown>) { const q = p.catch((e) => this.log.warn(String(e))).finally(() => this.working.delete(q)); this.working.add(q); }
  private lock(tx: Tx, tenantId: string, source: string, externalId: string) { return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`rfq:${tenantId}:${source}:${externalId}`}, 0))`; }
  private note(tenantId: string, source: string, d: { action: string; status: string; externalId?: string; entityId?: string; message: string }) {
    return this.prisma.integrationLog.create({ data: { tenantId, provider: source === "SAMPFORCE" ? "sampforce" : "api", direction: "INBOUND", ...(d.entityId ? { entityType: "Rfq" } : {}), ...d } });
  }

  async receive(tenantId: string, source: string, item: Item, rules: IntakeRules, o: { actorId?: string | null; index?: CompanyIndex } = {}): Promise<{ result: Exclude<IntakeResult, "deleted">; row: IncomingRfq } | { result: "deleted"; row: null }> {
    const externalId = String(item.id ?? "").trim().slice(0, 200);
    if (!externalId) throw new Error("The request has no id");
    // Deleted here for good: it does not come back
    if (await wasDeleted(this.prisma, tenantId, ...bidOrigin(source, externalId), "bid")) return { result: "deleted", row: null };
    const x = readRfq(item, rules.rfqMap, rules.rfqRules);
    const files = x.files.map((f): SavedFile => ({ name: f.name, url: f.url, size: f.size, mime: f.mime, state: f.url ? "WAITING" : "FAILED", ...(f.url ? {} : { error: "The request names this file without an address" }) }));
    const row = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, tenantId, source, externalId);
      const key = { tenantId, source, externalId }, old = await tx.incomingRfq.findUnique({ where: { tenantId_source_externalId: key } });
      const data = { externalRef: str(x.values.reference), title: str(x.values.title)?.slice(0, 300) ?? "Request without a name", clientName: str(x.values.clientCompany), dueAt: x.values.dueAt ? new Date(x.values.dueAt as string) : null, payload: item as Prisma.InputJsonValue, sourceStatus: str(x.values.sourceStatus) };
      if (!old) return tx.incomingRfq.create({ data: { ...key, ...data, files: files as object[] } });
      // A fresh address replaces one that ran out; a file that is saved already stays
      const had = old.files as unknown as SavedFile[], merged = [...had.map((f) => { const n = files.find((y) => y.name === f.name && y.url); return f.state !== "SAVED" && n ? n : f; }), ...files.filter((f) => !had.some((h) => h.name === f.name))];
      const more = merged.some((f) => f.state === "WAITING");
      return tx.incomingRfq.update({ where: { id: old.id }, data: { ...data, files: merged as unknown as Prisma.InputJsonValue, ...(more ? { filesAttempts: 0, filesNextAt: null } : {}), ...(old.state === "FAILED" ? { state: "WAITING", error: null, attempts: 0 } : {}) } });
    });
    if (source === "SAMPFORCE") await this.senders.request(row, x.values);
    if (row.state === "TRANSFERRED" && row.rfqId) return { row, result: await this.update(row, x, rules, o) };
    if (row.state === "SKIPPED") return { row, result: "unchanged" };
    const blocking = x.problems.filter((p) => p.blocking);
    if (blocking.length) return { result: "failed", row: await this.prisma.incomingRfq.update({ where: { id: row.id }, data: { state: "FAILED", error: `${blocking.map((p) => p.message).join(". ")}. Complete it in ${sourceName(source)}, or set a default in the field mapping.`, nextAttemptAt: null } }) };
    if (!rules.auto) return { row, result: "waiting" };
    return this.transfer(row, rules, o);
  }

  private async client(tenantId: string, source: string, item: Item, rules: IntakeRules, o: { actorId?: string | null; index?: CompanyIndex }): Promise<string | null> {
    if (source !== "SAMPFORCE") return null;
    const c = (item.client ?? (item.client_id ? { id: item.client_id, name: item.client_name } : undefined)) as Item | undefined;
    if (!c?.id) return null;
    // Without client sync only a client that is known already is linked
    if (!rules.clients) return (await this.prisma.company.findFirst({ where: { tenantId, externalSource: "SAMPFORCE", externalId: String(c.id), archivedAt: null }, select: { id: true } }))?.id ?? null;
    return (await this.intake.fromSampforce(tenantId, o.actorId ?? null, c, false, o.index, { wanted: true }).catch(() => null))?.companyId ?? null;
  }

  /** Makes the bid. Safe to call twice: the second call finds the bid that is there. */
  async transfer(row: IncomingRfq, rules: IntakeRules, o: { actorId?: string | null; index?: CompanyIndex } = {}): Promise<{ result: Exclude<IntakeResult, "deleted">; row: IncomingRfq }> {
    const { tenantId, source, externalId } = row, item = row.payload as Item, x = readRfq(item, rules.rfqMap, rules.rfqRules), actorId = o.actorId ?? null, name = sourceName(source), origin = bidOrigin(source, externalId);
    const blocking = x.problems.filter((p) => p.blocking);
    if (blocking.length) return { result: "failed", row: await this.prisma.incomingRfq.update({ where: { id: row.id }, data: { state: "FAILED", error: `${blocking.map((p) => p.message).join(". ")}.`, nextAttemptAt: null } }) };
    try {
      const clientId = await this.client(tenantId, source, item, rules, o);
      if (source === "SAMPFORCE") await this.senders.request(row, x.values);
      const done = await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, tenantId, source, externalId);
        const now = await tx.incomingRfq.findUniqueOrThrow({ where: { id: row.id } });
        if (now.state === "TRANSFERRED") return { row: now, rfq: null, dup: null, relationshipOwnerId: null };
        const { ownerId: relationshipOwnerId, later } = await this.senders.creditOf(tx, now);
        const f = flat(x), title = String(f.title).slice(0, 300);
        const dup = await tx.rfq.findFirst({ where: { tenantId, title: { equals: title, mode: "insensitive" }, clientId, archivedAt: null, createdAt: { gte: new Date(Date.now() - 30 * 86400_000) } }, select: { id: true, ref: true } });
        const ref = await nextRef(tx, tenantId, "bid", "BID"), sourceText = str(f.description)?.slice(0, 50_000) ?? null;
        const rfq = await tx.rfq.create({ data: {
          ...(columns(f) as object), tenantId, ref, title, source: source === "SAMPFORCE" ? "SAMPFORCE" : "API", status: "NEW", clientId, sourceText, textHash: textHash(sourceText), duplicateOf: dup?.id ?? null, externalSource: origin[0], externalId: origin[1], createdById: actorId, relationshipOwnerId,
          extracted: { [source === "SAMPFORCE" ? "sampforce" : "api"]: { referenceNumber: x.values.reference ?? null, salesRep: x.values.salesRep ?? null, status: x.values.sourceStatus ?? null, scopeOfWork: item.scope_of_work ?? null, projectLocation: item.project_location ?? null, requiredDocuments: item.required_documents ?? [] } } as object,
        } });
        await openRfq(tx, rfq, actorId, `Received from ${name}`, { ownerLater: later });
        await tx.senderActivity.updateMany({ where: { tenantId, incomingId: row.id }, data: { rfqId: rfq.id } });
        const saved = await tx.incomingRfq.update({ where: { id: row.id }, data: { state: "TRANSFERRED", rfqId: rfq.id, taken: f as Prisma.InputJsonValue, error: null, attempts: { increment: 1 }, nextAttemptAt: null, transferredAt: new Date(), transferredBy: actorId } });
        return { row: saved, rfq, dup, relationshipOwnerId };
      }, { timeout: 20_000, maxWait: 20_000 });
      if (!done.rfq) return { result: "unchanged", row: done.row };
      const { rfq, dup } = done;
      await this.notify.send(await this.notify.superAdmins(tenantId), { category: "rfq_received", type: "rfq.received", params: { ref: rfq.ref, title: rfq.title, source: name }, link: `/rfqs/${rfq.id}`, tenantId });
      if (done.relationshipOwnerId) await this.senders.arrived(tenantId, done.relationshipOwnerId, rfq);
      const soft = x.problems.map((p) => p.message);
      if (soft.length) await this.note(tenantId, source, { action: "mapping", status: "WARNING", externalId, entityId: rfq.id, message: soft.join(". ").slice(0, 900) });
      this.later(this.fetchFiles(done.row.id));
      if (dup) { await this.note(tenantId, source, { action: "duplicate", status: "DUPLICATE", externalId, entityId: rfq.id, message: `Possible duplicate of ${dup.ref}. Created and flagged for review.` }); return { result: "duplicates", row: done.row }; }
      return { result: "created", row: done.row };
    } catch (e) {
      const n = row.attempts + 1, error = e instanceof Prisma.PrismaClientKnownRequestError ? "SampBidx could not save this request. It is tried again automatically." : (e as Error).message.replace(/\s+/g, " ").slice(-500);
      this.log.warn(`${source} ${externalId}: ${(e as Error).message}`);
      return { result: "failed", row: await this.prisma.incomingRfq.update({ where: { id: row.id }, data: { state: "FAILED", error, attempts: n, nextAttemptAt: nextTry(n) } }) };
    }
  }

  /** A request that changed there: fields nobody touched here follow it, everything a person wrote stays. The bid's status never moves. */
  private async update(row: IncomingRfq, x: ReadRfq, rules: IntakeRules, o: { actorId?: string | null; index?: CompanyIndex }): Promise<Exclude<IntakeResult, "deleted">> {
    const name = sourceName(row.source);
    const clientId = await this.client(row.tenantId, row.source, row.payload as Item, rules, o);
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "Rfq" WHERE id = ${row.rfqId} FOR UPDATE`;
      const rfq = await tx.rfq.findUnique({ where: { id: row.rfqId as string } });
      if (!rfq) return { result: "unchanged" as const };
      const now = ofRfq(rfq), last = row.taken as Item, incoming = flat(x), set: Item = {}, kept: string[] = [], closed = !!rfq.archivedAt || TERMINAL_STAGES.includes(rfq.stage as RfqStage);
      for (const [k, v] of Object.entries(incoming)) {
        const n = norm(k, now[k]), i = norm(k, v), l = norm(k, last[k]);
        if (n === i || l === i) continue;
        if (!closed && (n ? l === n : true)) set[k] = v; else kept.push(k);
      }
      const { spec, ...cols } = columns(set, rfq.spec as Item), changed = Object.keys(set).length > 0 || (!rfq.clientId && !!clientId && !closed);
      if (changed) await tx.rfq.update({ where: { id: rfq.id }, data: { ...(cols as object), spec: spec as object, ...(!rfq.clientId && clientId ? { clientId } : {}), version: { increment: 1 } } });
      await tx.incomingRfq.update({ where: { id: row.id }, data: { taken: { ...last, ...incoming } as Prisma.InputJsonValue } });
      return { result: kept.length ? ("conflicts" as const) : changed ? ("updated" as const) : ("unchanged" as const), kept, closed, ref: rfq.ref };
    });
    if (r.kept?.length) await this.note(row.tenantId, row.source, { action: "conflict", status: "CONFLICT", externalId: row.externalId, entityId: row.rfqId as string, message: r.closed ? `${r.ref} is closed, so the change from ${name} was only noted` : `SampBidx kept its own value for ${r.kept.map((k) => (k === "notes" ? "Scope of work" : rfqTarget(k)?.label ?? k)).join(", ")}. The value from ${name} is shown on the bid.` });
    if ((row.files as unknown as SavedFile[]).some((f) => f.state === "WAITING")) this.later(this.fetchFiles(row.id));
    return r.result;
  }

  /** Copies the files of a request here. Their addresses run out, so a link alone would not last. */
  async fetchFiles(id: string) {
    const claim = await this.prisma.incomingRfq.updateMany({ where: { id, state: "TRANSFERRED", OR: [{ filesNextAt: null }, { filesNextAt: { lte: new Date() } }] }, data: { filesNextAt: new Date(Date.now() + 10 * 60_000) } });
    if (!claim.count) return;
    const row = await this.prisma.incomingRfq.findUniqueOrThrow({ where: { id } });
    const files = (row.files as unknown as SavedFile[]).map((f) => ({ ...f })), n = row.filesAttempts + 1; let got = 0;
    for (const f of files) {
      if (f.state !== "WAITING" || !f.url) continue;
      try {
        const { data, mime } = await fetchBytes(f.url, {}, MAX_FILE_BYTES, 30_000, sourceName(row.source));
        const a = await this.files.store({ id: "integration", tenantId: row.tenantId }, "rfq", { name: f.name, mime: f.mime ?? mime ?? "", dataBase64: data.toString("base64") });
        f.state = "SAVED"; f.attachmentId = a.id; f.size = a.size; f.url = null; delete f.error; got++;
      } catch (e) { f.error = (e as Error).message.slice(0, 200); if (n >= MAX_TRIES || /too large|not allowed|at most/i.test(f.error)) f.state = "FAILED"; }
    }
    const open = files.some((f) => f.state === "WAITING"), ids = files.map((f) => f.attachmentId).filter((x): x is string => !!x);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "Rfq" WHERE id = ${row.rfqId} FOR UPDATE`;
      const rfq = await tx.rfq.findUnique({ where: { id: row.rfqId as string }, select: { attachmentIds: true } });
      const had = new Set((row.files as unknown as SavedFile[]).map((f) => f.attachmentId));
      // Only new files are added: one that somebody removed from the bid stays removed
      if (rfq) await tx.rfq.update({ where: { id: row.rfqId as string }, data: { attachmentIds: [...new Set([...rfq.attachmentIds, ...ids.filter((x) => !had.has(x))])] } });
      await tx.incomingRfq.update({ where: { id }, data: { files: files as unknown as Prisma.InputJsonValue, filesAttempts: n, filesNextAt: open ? nextTry(n) : null } });
    });
    const failed = files.filter((f) => f.error);
    if (got || failed.length) await this.note(row.tenantId, row.source, { action: "documents", status: failed.length ? "FAILED" : "SUCCESS", externalId: row.externalId, entityId: row.rfqId as string, message: [got ? `${got} ${got === 1 ? "document" : "documents"} copied` : null, ...failed.map((f) => `${f.name}: ${f.error}`)].filter(Boolean).join(". ").slice(0, 900) });
  }

  async find(tenantId: string, id: string) {
    const r = await this.prisma.incomingRfq.findFirst({ where: { id, tenantId } });
    if (!r) throw new NotFoundException("Request not found");
    return r;
  }
  async skip(tenantId: string, id: string, on: boolean) {
    const n = await this.prisma.incomingRfq.updateMany({ where: { id, tenantId, state: on ? { in: ["WAITING", "FAILED"] } : "SKIPPED" }, data: { state: on ? "SKIPPED" : "WAITING", error: null, nextAttemptAt: null } });
    if (!n.count) throw new ConflictException(on ? "This request is a bid already" : "This request was not set aside");
  }
}
function str(v: unknown): string | null { const t = v === null || v === undefined ? "" : String(v).trim(); return t || null; }
