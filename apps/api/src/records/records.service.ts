import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import * as argon2 from "argon2";
import { deletePhrase, PASSWORD_KINDS, phraseMatches, RECORD_KINDS, type RecordImpact, type RecordKind } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { can, type AuthUser } from "../common/context";
import { rateLimit } from "../common/ratelimit";
import { RecordKinds, type DeleteOptions, type Target } from "./kinds";
import { Removal } from "./removal";

const LONG = { timeout: 300_000, maxWait: 20_000 };
/** Carries the outcome of a rehearsal out of a transaction that is rolled back. */
class Rehearsed extends Error { constructor(readonly impact: RecordImpact) { super("rehearsed"); } }

export interface DeleteInput extends DeleteOptions { ids: string[]; confirm: string; reason: string; password?: string }

/** Archive, restore and permanent deletion for every kind of record. What differs between the kinds is in kinds.ts, what goes with a record in removal.ts. */
@Injectable()
export class RecordsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private kinds: RecordKinds) {}

  private staff(u: AuthUser, kind: RecordKind) {
    if (u.isPlatform || !u.tenantId) throw new ForbiddenException("Console accounts cannot open client business data");
    if (!this.kinds.sees(u, kind)) throw new ForbiddenException("You do not have access to this feature");
  }
  private async load(u: AuthUser, kind: RecordKind, ids: string[]) {
    this.staff(u, kind);
    const rows = await this.kinds.load(u, kind, [...new Set(ids)]);
    if (!rows.length) throw new NotFoundException(`${RECORD_KINDS[kind].one[0].toUpperCase()}${RECORD_KINDS[kind].one.slice(1)} not found`);
    return rows;
  }
  private confirmName = (kind: RecordKind, t: Target) => (this.kinds.of(kind).byRef && t.ref ? t.ref : t.name);

  // ------------------------------------------------------------------ the archive

  async list(u: AuthUser, kind: RecordKind, q: string, page: number, size: number) {
    this.staff(u, kind);
    const { total, items } = await this.kinds.archive(u, kind, q, (page - 1) * size, size);
    const notes = new Map((await this.prisma.recordArchive.findMany({ where: { kind, entityId: { in: items.map((t) => t.id) } } })).map((x) => [x.entityId, x]));
    const by = new Map((await this.prisma.user.findMany({ where: { id: { in: [...notes.values()].map((x) => x.archivedById).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const k = this.kinds.of(kind), purge = can(u, "permanent_delete");
    return {
      total, page, size, mayDelete: purge,
      items: await Promise.all(items.map(async (t) => {
        const n = notes.get(t.id), problem = await this.kinds.problem(u, kind, t, false), del = purge ? await this.kinds.problem(u, kind, t, true) : null;
        return { id: t.id, name: t.name, ref: t.ref, detail: t.detail ?? null, archivedAt: t.archivedAt, archivedBy: n?.archivedById ? by.get(n.archivedById) ?? null : null, reason: n?.reason ?? null, canRestore: !problem, canDelete: purge && !del, why: del ?? problem };
      })),
    };
  }
  async counts(u: AuthUser, kinds: RecordKind[]) {
    if (u.isPlatform || !u.tenantId) return {};
    return Object.fromEntries(await Promise.all(kinds.filter((k) => this.kinds.sees(u, k)).map(async (k) => [k, await this.kinds.count(u, k)] as const)));
  }

  // ------------------------------------------------------------------ archive and restore

  /** Several at once. Each one is judged on its own, and one that cannot be changed does not stop the others. */
  async change(u: AuthUser, kind: RecordKind, ids: string[], on: boolean, reason?: string) {
    const rows = await this.load(u, kind, ids);
    if (on && this.kinds.of(kind).canArchiveHere === false) throw new BadRequestException("Archive this on its own page");
    if (kind === "bid" && rows.length > 1 && !can(u, "bulk_operations", "edit")) throw new ForbiddenException("You may not change many bids at once");
    const results: { id: string; name: string; ok: boolean; message?: string }[] = [];
    for (const t of rows) {
      try { await this.set(u, kind, t, on, reason); results.push({ id: t.id, name: t.name, ok: true }); }
      catch (e) { if (!(e instanceof HttpException)) throw e; results.push({ id: t.id, name: t.name, ok: false, message: e.message }); }
    }
    return { done: results.filter((r) => r.ok).length, results };
  }
  /** One record, for the pages that have had their own archive button all along. Refusals are errors here. */
  async one(u: AuthUser, kind: RecordKind, id: string, on: boolean, reason?: string) { await this.set(u, kind, (await this.load(u, kind, [id]))[0], on, reason); }

  private async set(u: AuthUser, kind: RecordKind, t: Target, on: boolean, reason?: string) {
    const k = this.kinds.of(kind), problem = await this.kinds.problem(u, kind, t, false);
    if (problem) throw new ForbiddenException(problem);
    if (!!t.archivedAt === on) return;
    if (k.change) return k.change(u, t, on, reason);
    await this.prisma.$transaction(async (tx) => {
      await k.set(tx, u, t, on);
      const at = { kind_entityId: { kind, entityId: t.id } }, data = { name: t.name, reason: reason || null, archivedById: u.id, archivedAt: new Date() };
      // A company that is client and vendor has one archive, whichever list it was archived from.
      if (on) await tx.recordArchive.upsert({ where: at, create: { tenantId: u.tenantId as string, kind, entityId: t.id, ...data }, update: data });
      else await tx.recordArchive.deleteMany({ where: { tenantId: u.tenantId as string, entityId: t.id } });
    });
    await this.audit.log(u, on ? k.log.archived : k.log.restored, { entityType: k.log.entity, entityId: t.id, rfqId: kind === "bid" ? t.id : undefined, details: { name: t.name, ...(t.ref ? { ref: t.ref } : {}), ...(reason ? { reason } : {}) } });
    await k.after?.(u, t, on);
  }

  // ------------------------------------------------------------------ permanent deletion

  /** Which of the records could be archived or deleted, and what would go with them. Nothing is changed. */
  async preview(u: AuthUser, kind: RecordKind, ids: string[], action: "archive" | "delete", o: DeleteOptions) {
    const rows = await this.load(u, kind, ids), k = this.kinds.of(kind);
    const items = await Promise.all(rows.map(async (t) => ({
      id: t.id, name: t.name, ref: t.ref, detail: t.detail ?? null,
      problem: (await this.kinds.problem(u, kind, t, action === "delete")) ?? (action === "archive" ? (t.archivedAt ? "Already in the archive" : k.canArchiveHere === false ? "Archive this on its own page" : null) : !can(u, "permanent_delete") ? "Only people with the right \"Permanent Delete\" can do this" : t.archivedAt ? null : "Archive it first"),
    })));
    const ok = rows.filter((t) => !items.find((i) => i.id === t.id)?.problem);
    const missing = new Set(ids).size - rows.length;
    const base = { items, missing: Math.max(0, missing), allowed: ok.length };
    if (action === "archive" || !ok.length) return { ...base, impact: { removed: [], kept: [], notes: [] }, phrase: "", password: false, bids: 0, problem: null as string | null };
    let impact: RecordImpact = { removed: [], kept: [], notes: [] }, problem: string | null = null;
    // The rehearsal always counts the bids of a client; the person decides about them on the same screen.
    try { impact = await this.rehearse(u, kind, ok, { ...o, withBids: true }); } catch (e) { if (!(e instanceof HttpException)) throw e; problem = e.message; }
    return { ...base, impact, problem, phrase: deletePhrase(kind, ok.map((t) => this.confirmName(kind, t))), password: PASSWORD_KINDS.includes(kind), bids: ["client", "vendor"].includes(kind) ? impact.removed.find((l) => l.what === "bids")?.count ?? 0 : 0 };
  }

  private async run(tx: Prisma.TransactionClient, u: AuthUser, kind: RecordKind, rows: Target[], o: DeleteOptions) {
    // The database lets append-only history go only inside a transaction that says so.
    await tx.$executeRaw`SELECT set_config('sbx.purge', 'confirmed', true)`;
    const r = new Removal(tx, u.tenantId as string);
    await this.kinds.of(kind).remove(r, tx, u, rows, o);
    await r.sweepFiles();
    return r;
  }
  private async rehearse(u: AuthUser, kind: RecordKind, rows: Target[], o: DeleteOptions): Promise<RecordImpact> {
    try { await this.prisma.$transaction(async (tx) => { throw new Rehearsed((await this.run(tx, u, kind, rows, o)).result()); }, LONG); } catch (e) { if (e instanceof Rehearsed) return e.impact; throw e; }
    throw new Error("unreachable");
  }

  /** Everything on the list goes, or nothing does. */
  async remove(u: AuthUser, kind: RecordKind, b: DeleteInput) {
    this.staff(u, kind);
    const k = this.kinds.of(kind);
    const refuse = async (e: HttpException, cause: string) => { await this.audit.log(u, "record.delete_refused", { entityType: k.log.entity, entityId: b.ids.length === 1 ? b.ids[0] : undefined, details: { kind, count: b.ids.length, why: cause } }); return e; };
    if (!can(u, "permanent_delete")) throw await refuse(new ForbiddenException("Only people with the right \"Permanent Delete\" can delete for good. Archiving is still possible."), "right");
    rateLimit(`purge:${u.id}`, 30, 10 * 60_000);
    const rows = await this.load(u, kind, b.ids);
    if (rows.length !== new Set(b.ids).size) throw new ConflictException("The list has changed. Close this window and open it again.");
    if (kind === "bid" && rows.length > 1 && !can(u, "bulk_operations", "edit")) throw new ForbiddenException("You may not change many bids at once");
    for (const t of rows) {
      const problem = await this.kinds.problem(u, kind, t, true);
      if (problem) throw await refuse(new ForbiddenException(problem), "not allowed");
      if (!t.archivedAt) throw new ConflictException(`${t.name} is not in the archive. Archive it first, then it can be deleted for good.`);
    }
    const phrase = deletePhrase(kind, rows.map((t) => this.confirmName(kind, t)));
    if (!phraseMatches(b.confirm, phrase)) throw new BadRequestException({ message: `Type "${phrase}" to confirm`, fields: [{ path: "confirm", message: "Does not match" }] });
    if (PASSWORD_KINDS.includes(kind)) {
      rateLimit(`purge-password:${u.id}`, 5, 15 * 60_000);
      const me = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { passwordHash: true } });
      if (!b.password || !(await argon2.verify(me.passwordHash, b.password).catch(() => false))) throw await refuse(new BadRequestException({ message: "Your password is not correct", fields: [{ path: "password", message: "Not correct" }] }), "password");
    }
    const tenantId = u.tenantId as string, by = { deletedById: u.id, deletedByName: u.name };
    const impact = await this.prisma.$transaction(async (tx) => {
      const ids = rows.map((t) => t.id);
      // Someone may have restored one of them since the page was opened. The row stays locked until everything is gone.
      const now = await this.kinds.load(u, kind, ids, tx);
      if (now.length !== rows.length || now.some((t) => !t.archivedAt)) throw new ConflictException("The list has changed. Close this window and open it again.");
      const r = await this.run(tx, u, kind, now, b), impact = r.result();
      const stones = r.tombstones, own = new Set(stones.map((s) => s.entityId));
      for (const t of now) if (!own.has(t.id)) stones.push({ kind, entityId: t.id, name: t.name, ref: kind === "user" ? null : t.ref });
      const chosen = new Set(ids), one = rows.length === 1;
      await tx.deletedRecord.createMany({ data: stones.map(({ kind: sort, entityId, name, ref, externalSource, externalId }) => ({
        tenantId, kind: sort, entityId, name, ref, externalSource: externalSource ?? null, externalId: externalId ?? null, reason: b.reason, ...by,
        ...(chosen.has(entityId) && one ? { removed: Object.fromEntries(impact.removed.map((l) => [l.what, l.count])), kept: Object.fromEntries(impact.kept.map((l) => [l.what, l.count])) } : {}),
      })) });
      // Written in the same transaction: there is no deletion without a trace of it.
      await tx.auditLog.createMany({ data: stones.map((s) => { const log = this.kinds.of(s.kind).log; return {
        tenantId, actorId: u.id, actorEmail: u.email, actorName: u.name, actorRole: u.level, action: log.deleted, entityType: log.entity, entityId: s.entityId, rfqId: s.kind === "bid" ? s.entityId : null,
        details: { name: s.name, ...(s.ref ? { ref: s.ref } : {}), reason: b.reason, ...(chosen.has(s.entityId) ? { together: rows.length, impact } : { with: rows.map((t) => t.name).slice(0, 5) }) } as object,
      }; }) });
      await tx.recordArchive.deleteMany({ where: { tenantId, entityId: { in: stones.map((s) => s.entityId) } } });
      return impact;
    }, { ...LONG, isolationLevel: "RepeatableRead" }).catch((e) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && (["P2034", "P2003"].includes(e.code) || (e.code === "P2010" && e.meta?.code === "40001"))) throw new ConflictException("Someone worked on one of these records at the same moment. Nothing was deleted. Try again.");
      throw e;
    });
    await k.gone?.(u, rows.map((t) => t.id));
    return { deleted: rows.length, impact };
  }
}
