import { ConflictException, HttpException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { z } from "../common/zod";
import { limitRefusal } from "../company/limits";
import { MasterDesk } from "./desk";
import { hash, reasonOf, type Change, type List, type Page, type Planned, type Query, type Row } from "./kit";
import { COMMANDS, formOf, manifest } from "./manifest";
import { checkParams } from "./params";
import { DONE, REQUESTS } from "./sections/support";

export const commandSchema = z.object({
  /** The same id always gets the first answer. */
  id: z.string().min(8).max(100), mode: z.enum(["preview", "execute"]), type: z.string().max(64), targetId: z.string().min(1).max(200).nullable(),
  params: z.record(z.string().max(64), z.union([z.string().max(4000), z.number(), z.boolean(), z.null()])), baseVersion: z.string().max(200).nullable(),
});
type Request = z.infer<typeof commandSchema>;
export interface Result { outcome: "preview" | "applied" | "refused" | "conflict"; message?: string; changes: Change[]; warnings: string[]; version: string | null; client: { id: string; name: string } | null; targetLabel: string | null }

const ENDED = ["GRACE", "LOCKED"];
const CHANGED = "This record was changed in SampBidX meanwhile. Nothing was done. Look at it again first.";

/**
 * Serves the Master Samp Console. Lists and changes are described in ./sections and go through the services of the Console Admin,
 * so both show the same records and keep to the same rules. Nothing here reads RFQs or bids.
 */
@Injectable()
export class MasterConsoleService {
  private log = new Logger("MasterConsole");
  constructor(private prisma: PrismaService, private desk: MasterDesk, private audit: AuditService) {}

  async manifest() { return manifest(await this.desk.choices()); }

  /** Asked every minute, so only quick questions. */
  async health() {
    const late = new Date(Date.now() - 10 * 60_000);
    const [broken, mail] = await Promise.all([
      this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL`,
      // The mail queue runs every 15 seconds, so an e-mail that is ten minutes late means background work stands still.
      this.prisma.emailLog.count({ where: { status: "QUEUED", createdAt: { lt: late }, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lt: late } }], AND: { OR: [{ scheduledAt: null }, { scheduledAt: { lt: late } }] } } }),
    ]);
    const n = broken[0]?.n ?? 0;
    const checks = [
      { name: "Database", ok: true },
      { name: "Database updates", ok: n === 0, detail: n ? `${n} not finished` : undefined },
      { name: "Outgoing e-mail", ok: mail === 0, detail: mail ? `${mail} waiting for more than 10 minutes` : undefined },
    ];
    return { status: checks.every((c) => c.ok) ? "ok" : "degraded", checks };
  }

  /** The counting rules of the Console dashboard: archived clients are left out, and trials are not counted as active clients. */
  async stats() {
    const [subs, usersTotal, clientsPendingApproval, ticketsOpen, ticketsResolved, enquiriesNew] = await Promise.all([
      this.desk.subscriptions.list(), this.prisma.user.count({ where: { isPlatform: false, deletedAt: null } }),
      this.prisma.registration.count({ where: { status: "PENDING_APPROVAL", requestedLevel: "super" } }),
      this.prisma.supportTicket.count({ where: { ...REQUESTS, status: { notIn: DONE } } }), this.prisma.supportTicket.count({ where: { ...REQUESTS, status: { in: DONE } } }),
      this.prisma.siteEnquiry.count({ where: { status: "NEW" } }),
    ]);
    const clients = subs.items.filter((t) => t.status !== "ARCHIVED"), having = (s: string) => clients.filter((t) => t.status === s).length;
    return {
      clientsTotal: clients.length, clientsActive: having("ACTIVE"), clientsInactive: having("INACTIVE"), clientsSuspended: having("SUSPENDED"), clientsTrial: having("TRIAL"), clientsPendingApproval, usersTotal,
      subscriptionsActive: clients.filter((t) => t.status === "ACTIVE" && t.plan && !ENDED.includes(t.phase)).length,
      subscriptionsExpiringSoon: clients.filter((t) => t.phase === "EXPIRING").length, subscriptionsExpired: clients.filter((t) => ENDED.includes(t.phase)).length,
      ticketsOpen, ticketsResolved, enquiriesNew,
    };
  }

  async list(l: List, q: Query, u: AuthUser): Promise<Page> {
    const p = await l.page(this.desk, q, u);
    return { ...p, items: p.items.map((r) => this.offer(l, r)) };
  }
  async one(l: List, id: string, u: AuthUser) {
    const r = await l.one!(this.desk, id, u);
    return { row: this.offer(l, r.row), sections: r.sections.slice(0, 20) };
  }
  /** Names the changes that make sense for a record now. */
  private offer(l: List, r: Row): Row { return { ...r, commands: COMMANDS.filter((c) => c.target === l.resource && (!c.when || c.when(r.fields, r.id))).map((c) => c.type) }; }

  /**
   * A change is worked out first. The preview shows that and does nothing. To make it, the Master Console sends back the version
   * it was shown, so a newer edit is never overwritten. Its id is claimed before the change starts: whatever happens, it is
   * never made twice.
   */
  async command(u: AuthUser, c: Request): Promise<Result> {
    const request = hash([c.type, c.targetId, Object.entries(c.params).sort(([a], [b]) => (a < b ? -1 : 1)), c.baseVersion]);
    if (c.mode === "execute") { const before = await this.earlier(c.id, request); if (before) return before; }
    const def = COMMANDS.find((x) => x.type === c.type)!, form = formOf(def, await this.desk.choices());
    if (!form) return refused("This change is not possible in SampBidX at the moment.");
    if (!!def.target !== !!c.targetId) return refused("This change was asked for without the right record.");
    const p = checkParams({ fields: form }, c.params);
    if (!p.ok) return refused(Object.values(p.errors).join(". "));

    let plan: Planned;
    try { plan = await def.plan({ d: this.desk, u, id: c.targetId ?? "", p: p.params }); } catch (e) { return answer(e); }
    const version = hash(plan.basis);
    const result = (outcome: Result["outcome"], message?: string): Result => ({ outcome, message: message?.slice(0, 1000) || undefined, changes: plan.changes.slice(0, 200), warnings: (plan.warnings ?? []).slice(0, 50).map((w) => w.slice(0, 500)), version, client: plan.client ?? null, targetLabel: plan.label?.slice(0, 300) ?? null });
    if (c.mode === "preview") return result("preview");
    if (c.baseVersion !== version) return { ...result("conflict", CHANGED), changes: [] };

    const { count } = await this.prisma.masterCommand.createMany({ data: [{ id: c.id, type: c.type, request }], skipDuplicates: true });
    if (!count) return (await this.earlier(c.id, request)) as Result;
    const started = new Date();
    let done: Result;
    try {
      const said = await plan.run(), x = said && typeof said === "object" ? (said as { message?: unknown; client?: unknown }) : null;
      done = result("applied", typeof said === "string" ? said : typeof x?.message === "string" ? x.message : undefined);
      const made = x?.client as Result["client"] | undefined;
      if (made && typeof made.id === "string" && typeof made.name === "string") done.client = { id: made.id, name: made.name };
      // Every change stays on record, also where the Console itself writes none.
      if (!(await this.prisma.auditLog.count({ where: { actorId: u.id, at: { gte: new Date(started.getTime() - 1000) } } }))) await this.audit.log(u, "platform.master_console_change", { tenantId: done.client?.id ?? null, details: { change: c.type, target: c.targetId } });
    } catch (e) {
      // Without a clear answer nobody knows how far it got, so its id stays claimed and unfinished.
      done = answer(e, (x) => this.log.error(`${c.type} did not finish: ${x instanceof Error ? x.stack : String(x)}`));
    }
    await this.prisma.masterCommand.update({ where: { id: c.id }, data: { result: done as unknown as Prisma.InputJsonValue, finishedAt: new Date() } });
    return done;
  }

  private async earlier(id: string, request: string): Promise<Result | null> {
    const x = await this.prisma.masterCommand.findUnique({ where: { id } });
    if (!x) return null;
    if (x.request !== request) return refused("This change was already sent with other content.");
    if (!x.result) throw new ServiceUnavailableException("This change was started and has no result yet");
    return x.result as unknown as Result;
  }
}

const refused = (message: string): Result => ({ outcome: "refused", message: message.slice(0, 1000), changes: [], warnings: [], version: null, client: null, targetLabel: null });
/** What a service of SampBidX says no to is an answer. Anything else is a fault and goes on as one. */
function answer(e: unknown, fault?: (e: unknown) => void): Result {
  if (e instanceof ConflictException) return { ...refused(reasonOf(e)), outcome: "conflict" };
  if (e instanceof HttpException) return refused(reasonOf(e));
  const limit = limitRefusal(e, true);
  if (limit) return refused(String((limit as { message?: unknown }).message ?? "A limit of SampBidX does not allow this."));
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return refused("This record no longer exists in SampBidX.");
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return refused("A record with these details already exists in SampBidX.");
  // A rule the database itself keeps, such as the one that protects the primary Super Admin
  const rule = e instanceof Error && /code: "P0001", message: "([^"\\]{1,500})"/.exec(e.message)?.[1];
  if (rule) return refused(`${rule}.`.replace(/\.\.$/, "."));
  fault?.(e);
  throw e;
}
