import { ForbiddenException, HttpException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { blockedAction, type RecordKind } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { can, type AuthUser } from "../common/context";
import { bidWhere, rfqWhere, workspaceScope } from "../common/scope";
import { CompaniesService } from "../directory/companies.service";
import { DesignService } from "../design/design.service";
import { HubService } from "../onboarding/hub.service";
import { OwnershipService } from "../ops/ownership.guard";
import { PeopleService } from "../organisation/people.service";
import { AccessService } from "../access/access.service";
import type { Removal } from "./removal";

type Tx = Prisma.TransactionClient;
type Db = PrismaService | Tx;

export interface Target<R = unknown> {
  id: string;
  name: string;
  ref: string | null;
  /** One line that tells records with the same name apart */
  detail?: string | null;
  archivedAt: Date | null;
  row: R;
}
export interface DeleteOptions { withBids?: boolean; handOverTo?: string | null }

interface Kind<R> {
  /** Which records this person may see at all */
  where(u: AuthUser): object | Promise<object>;
  /** Narrows to what is in the archive */
  archived: object;
  search(q: string): object;
  table: string;
  include?: object;
  /** Leaves large columns out of lists */
  omit?: object;
  order?: object;
  target(row: R): Target<R>;
  /** Null when the person may archive, restore and (with "Permanent Delete") delete it. Otherwise why not. */
  problem(u: AuthUser, t: Target<R>, forDelete: boolean): string | null | Promise<string | null>;
  /** Puts it in the archive or takes it out. Missing: this kind is archived on its own page only. */
  set(tx: Tx, u: AuthUser, t: Target<R>, on: boolean): Promise<void>;
  canArchiveHere?: boolean;
  after?(u: AuthUser, t: Target<R>, on: boolean): Promise<void>;
  /** In place of all of the above, for a kind that has one place of its own where everything about it changes. */
  change?(u: AuthUser, t: Target<R>, on: boolean, reason?: string): Promise<void>;
  /** After a permanent deletion */
  gone?(u: AuthUser, ids: string[]): Promise<void> | void;
  remove(r: Removal, tx: Tx, u: AuthUser, all: Target<R>[], o: DeleteOptions): Promise<void>;
  /** Names in the activity log */
  log: { entity: string; archived: string; restored: string; deleted: string };
  /** What is typed to confirm: the number people know, or else the name */
  byRef?: boolean;
}

const has = (q: string) => ({ contains: q, mode: "insensitive" as const });
const when = (on: boolean) => ({ archivedAt: on ? new Date() : null });
const IN_ARCHIVE = { archivedAt: { not: null } };
const need = (ok: boolean, why: string) => (ok ? null : why);
const why = async (check: () => unknown): Promise<string | null> => {
  try { await check(); return null; } catch (e) { if (e instanceof HttpException) return e.message; throw e; }
};
/** Closed bids need no new owner. */
const CLOSED_BID = ["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"];

const RFQ_ROW = { bids: { select: { id: true, ref: true, status: true, archivedAt: true } }, client: { select: { name: true } } } satisfies Prisma.RfqInclude;
type RfqRow = Prisma.RfqGetPayload<{ include: typeof RFQ_ROW }>;
type CompanyRow = Prisma.CompanyGetPayload<{ include: { _count: { select: { bids: true; rfqs: true } } } }>;

@Injectable()
export class RecordKinds {
  constructor(private prisma: PrismaService, private companies: CompaniesService, private people: PeopleService, private access: AccessService, private own: OwnershipService, private hub: HubService, private design: DesignService) {}

  // ------------------------------------------------------------------ reading

  private rows(db: Db, k: Kind<unknown>) {
    return (db as unknown as Record<string, { findMany(a: object): Promise<unknown[]>; count(a: object): Promise<number> }>)[k.table];
  }
  private extra(k: Kind<unknown>) { return { ...(k.include ? { include: k.include } : {}), ...(k.omit ? { omit: k.omit } : {}) }; }

  /** The records with these ids that the person may see. */
  async load(u: AuthUser, kind: RecordKind, ids: string[], db: Db = this.prisma): Promise<Target[]> {
    const k = this.of(kind), id = { in: ids };
    // A bid and its request are one thing with two ids.
    const mine = kind === "bid" ? { OR: [{ id }, { bids: { some: { id } } }] } : { id };
    const found = (await this.rows(db, k).findMany({ where: { AND: [await k.where(u), mine] }, ...this.extra(k) })).map((r) => k.target(r));
    return found.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }
  async archive(u: AuthUser, kind: RecordKind, q: string, skip: number, take: number) {
    const k = this.of(kind), where = { AND: [await k.where(u), k.archived, ...(q ? [k.search(q)] : [])] };
    const [total, rows] = await Promise.all([this.rows(this.prisma, k).count({ where }), this.rows(this.prisma, k).findMany({ where, ...this.extra(k), orderBy: k.order ?? [{ archivedAt: "desc" }, { id: "asc" }], skip, take })]);
    return { total, items: rows.map((r) => k.target(r)) };
  }
  async count(u: AuthUser, kind: RecordKind) { const k = this.of(kind); return this.rows(this.prisma, k).count({ where: { AND: [await k.where(u), k.archived] } }); }

  of(kind: RecordKind): Kind<unknown> { return this.kinds[kind] as Kind<unknown>; }

  /** Whether the person may open this archive at all. */
  sees(u: AuthUser, kind: RecordKind): boolean {
    const f: Record<RecordKind, string> = {
      client: "clients", vendor: "vendors", bid: "rfqs", user: "users", team: "users", rate_card: "rate_cards", template: "templates", terms: "terms", contract: "contracts", vendor_request: "procurement", purchase_order: "procurement",
      client_onboarding: "client_onboarding", vendor_onboarding: "vendor_onboarding", workflow: "workflows", report: "reports", email_template: "design_studio", design_document: "design_studio", theme: "design_studio", component: "design_studio", master: "master_data",
    };
    if (kind === "team") return u.level === "super";
    return can(u, f[kind]) || (kind === "bid" && can(u, "bids"));
  }

  /** Why this person may not archive, restore or delete the record, or null. The single actions of their access come first, then the rules of the kind. */
  async problem(u: AuthUser, kind: RecordKind, t: Target, forDelete: boolean): Promise<string | null> {
    if (blockedAction(u.access, kind)) return "Your access does not let you archive or delete here. Ask your administrator, or request it under My access.";
    return this.of(kind).problem(u, t, forDelete);
  }

  // ------------------------------------------------------------------ the kinds

  private company(side: "clients" | "vendors"): Kind<CompanyRow> {
    const type: Prisma.CompanyWhereInput = side === "clients" ? { type: { not: "VENDOR" } } : { type: { in: ["VENDOR", "BOTH"] } };
    return {
      table: "company", archived: IN_ARCHIVE, include: { _count: { select: { bids: true, rfqs: true } } },
      where: (u) => ({ tenantId: u.tenantId, ...type }), search: (q) => ({ OR: [{ name: has(q) }, { code: has(q) }] }),
      target: (c) => ({ id: c.id, name: c.name, ref: c.code, archivedAt: c.archivedAt, row: c }),
      problem: (u, t, del) => {
        // Someone who is client and vendor at once disappears from both lists.
        if (del && t.row.type === "BOTH" && !(can(u, "clients", "full") && can(u, "vendors", "full"))) return `${t.name} is a client and a vendor. Deleting it needs full access to both.`;
        return why(() => this.companies.assertAccess(u, t.row.type, "archive"));
      },
      set: async (tx, _u, t, on) => { await tx.company.update({ where: { id: t.id }, data: when(on) }); },
      remove: async (r, tx, u, all, o) => {
        const clientId = { in: all.map((t) => t.id) }, tenantId = u.tenantId as string;
        const units = await tx.rfq.findMany({ where: { tenantId, OR: [{ clientId }, { bids: { some: { clientId } } }] }, select: { id: true, bids: { select: { id: true } } } });
        const loose = await tx.bid.findMany({ where: { tenantId, clientId, rfqId: null }, select: { id: true } }); const n = units.length + loose.length;
        if (n && !o.withBids) throw new ForbiddenException(`${n === 1 ? "There is 1 bid" : `There are ${n} bids`} of ${all.length === 1 ? all[0].name : "these clients"}. Confirm that they are deleted too, or keep the client in the archive.`);
        if (n) {
          const reach = await this.load(u, "bid", units.map((x) => x.id), tx);
          if (loose.length && u.level !== "super") throw new ForbiddenException("Some bids of this client can only be deleted by a Super Admin.");
          if (reach.length !== units.length) throw new ForbiddenException("Some bids belong to teams you do not look after. Ask a Super Admin to delete this client.");
          for (const t of reach) { const p = await this.problem(u, "bid", t, true); if (p) throw new ForbiddenException(p); }
          r.also("bids", n);
        }
        await r.bids(units.map((x) => x.id), [...units.flatMap((x) => x.bids.map((b) => b.id)), ...loose.map((b) => b.id)]);
        await r.companies(all.map((t) => t.id));
      },
      log: { entity: "company", archived: "company.archived", restored: "company.restored", deleted: "company.deleted_permanently" },
    };
  }

  private bid: Kind<RfqRow> = {
    table: "rfq", include: RFQ_ROW, omit: { sourceText: true, extracted: true, spec: true, review: true }, archived: IN_ARCHIVE, byRef: true,
    where: async (u) => ({ OR: [await rfqWhere(this.prisma, u), { tenantId: u.tenantId, bids: { some: await bidWhere(this.prisma, u) } }] }),
    search: (q) => ({ OR: [{ ref: has(q) }, { title: has(q) }, { clientCompany: has(q) }, { client: { name: has(q) } }, { bids: { some: { ref: has(q) } } }] }),
    target: (r) => ({ id: r.id, name: r.title, ref: r.bids[0]?.ref ?? r.ref, detail: r.client?.name ?? r.clientCompany, archivedAt: r.archivedAt, row: r }),
    problem: async (u, t) => {
      if (!can(u, "rfqs", "full") || !can(u, "bids", "full")) return "Archiving and deleting bids needs full access to bids.";
      return why(() => this.own.assert(u, { rfqId: t.id, bidId: null, ownerId: t.row.assigneeId }, "edit"));
    },
    set: async (tx, _u, t, on) => {
      const ids = t.row.bids.map((b) => b.id), at = when(on);
      await tx.rfq.update({ where: { id: t.id }, data: at });
      await tx.bid.updateMany({ where: { id: { in: ids } }, data: at });
      if (!on) return;
      // Nothing goes out to a client or vendor for an archived bid. After a restore a person starts these again.
      await tx.scheduledSend.updateMany({ where: { bidId: { in: ids }, status: "SCHEDULED" }, data: { status: "PAUSED", lastError: "The bid was archived" } });
      await tx.followUpSequence.updateMany({ where: { bidId: { in: ids }, status: { in: ["ACTIVE", "AWAITING_APPROVAL"] } }, data: { status: "PAUSED", stopReason: "The bid was archived", nextAt: null } });
      await tx.followUpTask.updateMany({ where: { bidId: { in: ids }, sequenceId: { not: null }, status: { in: ["PENDING", "RESCHEDULED"] } }, data: { status: "PAUSED" } });
    },
    remove: async (r, _tx, _u, all) => r.bids(all.map((t) => t.id), all.flatMap((t) => t.row.bids.map((b) => b.id))),
    log: { entity: "rfq", archived: "bid.archived", restored: "bid.restored", deleted: "bid.deleted_permanently" },
  };

  private user: Kind<Prisma.UserGetPayload<{ include: { workspace: { select: { name: true } } } }>> = {
    table: "user", include: { workspace: { select: { name: true } } }, archived: { status: "ARCHIVED" },
    where: (u) => this.people.visible(u), search: (q) => ({ OR: [{ name: has(q) }, { email: has(q) }] }),
    target: (p) => ({ id: p.id, name: p.name, ref: p.email, detail: `${this.people.roleLabel(p.role)}${p.workspace ? `, ${p.workspace.name}` : ""}`, archivedAt: p.status === "ARCHIVED" ? p.archivedAt ?? p.updatedAt : null, row: p }),
    problem: (u, t) => (can(u, "users", "edit") ? why(() => this.people.manageable(u, t.id)) : "You can view people but not manage them."),
    set: async () => { throw new Error("People change through AccessService"); },
    // Roles, access and accounts change in one place: it moves the people below one step up, counts seats, ends sessions and writes the history.
    change: async (u, t, on, reason) => { await this.access.apply(u, [t.id], { kind: "status", status: on ? "ARCHIVED" : "ACTIVE" }, reason); },
    gone: (_u, ids) => this.people.refresh(ids),
    remove: async (r, tx, u, all, o) => { await this.handOver(r, tx, u, all.map((t) => t.id), o.handOverTo ?? null); await this.access.stepOver(tx, u.tenantId as string, all.map((t) => t.id)); await r.people(all.map((t) => t.id), u.id); },
    log: { entity: "user", archived: "user.archived", restored: "user.restored", deleted: "user.deleted_permanently" },
  };

  /** Open work of people who leave for good. With a successor it all goes there. Without one, requests go back to "not assigned" and the rest to the person who deletes. */
  private async handOver(r: Removal, tx: Tx, u: AuthUser, ids: string[], to: string | null) {
    const tenantId = u.tenantId as string, gone = { in: ids };
    const next = to ? await tx.user.findFirst({ where: { AND: [{ id: to, status: "ACTIVE" }, await this.people.visible(u)] }, select: { id: true, name: true, workspaceId: true } }) : null;
    if (to && (!next || ids.includes(to))) throw new ForbiddenException("Choose an active person who takes over the open work");
    const heir = next?.id ?? u.id;
    const open = await tx.rfq.findMany({ where: { tenantId, assigneeId: gone, bids: { none: { status: { in: CLOSED_BID } } } }, select: { id: true } });
    const now = new Date();
    await tx.rfqAssignment.updateMany({ where: { tenantId, userId: gone, endedAt: null }, data: { endedAt: now, endReason: "The account was deleted" } });
    if (open.length) {
      const which = { id: { in: open.map((x) => x.id) } };
      await tx.rfq.updateMany({ where: which, data: { assigneeId: next?.id ?? null, assignedAt: next ? now : null } });
      if (next) {
        await tx.rfqAssignment.updateMany({ where: { rfqId: which.id, userId: next.id, endedAt: null }, data: { endedAt: now, endReason: "Assignment updated" } });
        await tx.rfqAssignment.createMany({ data: open.map((x) => ({ tenantId, rfqId: x.id, userId: next.id, role: "OWNER", assignedById: u.id })) });
      }
    }
    const bids = await tx.bid.updateMany({ where: { tenantId, ownerId: gone, status: { notIn: CLOSED_BID } }, data: { ownerId: heir } });
    const tasks = await tx.followUpTask.updateMany({ where: { tenantId, assigneeId: gone, status: { in: ["PENDING", "RESCHEDULED", "PAUSED"] } }, data: { assigneeId: heir } });
    await tx.followUpSequence.updateMany({ where: { tenantId, OR: [{ ownerId: gone }, { ownerId: null, createdById: gone }], status: { in: ["ACTIVE", "AWAITING_APPROVAL", "PAUSED"] } }, data: { ownerId: heir } });
    for (const f of ["salesOwnerId", "biddingOwnerId"] as const) await tx.company.updateMany({ where: { tenantId, [f]: gone }, data: { [f]: next?.id ?? null } });
    await tx.onboardingSubmission.updateMany({ where: { tenantId, assigneeId: gone }, data: { assigneeId: next?.id ?? null } });
    await tx.vendorInvite.updateMany({ where: { tenantId, assignedToId: gone }, data: { assignedToId: next?.id ?? null } });
    await tx.contract.updateMany({ where: { tenantId, ownerId: gone }, data: { ownerId: heir } });
    await tx.savedReport.updateMany({ where: { tenantId, ownerId: gone, shared: true }, data: { ownerId: heir } });
    r.moved("open bids handed over", Math.max(open.length, bids.count)); r.moved("open follow-up tasks handed over", tasks.count);
    if (open.length || bids.count || tasks.count) r.note(next ? `Open work goes to ${next.name}.` : "Open requests go back to \"not assigned\". Open quotations and tasks move to you.");
  }

  private team: Kind<Prisma.WorkspaceGetPayload<{ include: { _count: { select: { users: true } } } }>> = {
    table: "workspace", include: { _count: { select: { users: true } } }, archived: IN_ARCHIVE,
    where: async (u) => { const s = await workspaceScope(this.prisma, u); return { tenantId: u.tenantId, ...(s ? { id: { in: s } } : {}) }; }, search: (q) => ({ name: has(q) }),
    target: (w) => ({ id: w.id, name: w.name, ref: null, archivedAt: w.archivedAt, row: w }),
    problem: (u) => need(u.level === "super", "Only Super Admins can do this"),
    set: async (tx, _u, t, on) => { await tx.workspace.update({ where: { id: t.id }, data: when(on) }); },
    after: async (u, t) => this.people.refresh((await this.prisma.user.findMany({ where: { workspaceId: t.id, tenantId: u.tenantId }, select: { id: true } })).map((x) => x.id)),
    remove: (r, _tx, _u, all) => r.teams(all.map((t) => t.id)),
    gone: (u) => this.people.refreshOrganisation(u.tenantId as string),
    log: { entity: "team", archived: "team.archived", restored: "team.restored", deleted: "team.deleted_permanently" },
  };

  private rateCard: Kind<Prisma.RateCardGetPayload<object>> = {
    table: "rateCard", omit: { lines: true, segments: true, versions: true, markets: true }, archived: IN_ARCHIVE,
    where: (u) => ({ tenantId: u.tenantId, kind: { in: [...(can(u, "view_costs") ? ["VENDOR"] : []), ...(can(u, "view_selling") ? ["CLIENT"] : [])] } }), search: (q) => ({ name: has(q) }),
    target: (c) => ({ id: c.id, name: c.name, ref: null, detail: `${c.kind === "VENDOR" ? "Vendor" : "Client"}, version ${c.version}, ${c.currency}`, archivedAt: c.archivedAt, row: c }),
    problem: (u) => need(can(u, "rate_cards", "edit"), "You can only view rate cards"),
    set: async (tx, _u, t, on) => { await tx.rateCard.update({ where: { id: t.id }, data: when(on) }); },
    remove: async (r, _tx, _u, all) => { r.note("Prices already on bids stay as they are."); await r.rateCards({ id: { in: all.map((t) => t.id) } }, true); },
    log: { entity: "RateCard", archived: "ratecard.archived", restored: "ratecard.restored", deleted: "ratecard.deleted_permanently" },
  };

  private template: Kind<Prisma.TemplateGetPayload<object>> = {
    table: "template", omit: { blocks: true, versions: true }, archived: IN_ARCHIVE,
    // Personal signatures of other people stay private.
    where: (u) => ({ tenantId: u.tenantId, ...(can(u, "templates", "full") ? {} : { NOT: { kind: "SIGNATURE", scope: "USER", userId: { not: u.id } } }) }), search: (q) => ({ name: has(q) }),
    target: (t) => ({ id: t.id, name: t.name, ref: null, detail: t.kind.toLowerCase(), archivedAt: t.archivedAt, row: t }),
    problem: (u, t) => need((t.row.kind === "SIGNATURE" && (t.row.scope ?? "USER") === "USER" && (!t.row.userId || t.row.userId === u.id)) || can(u, "templates", "edit"), "You can view templates but not change them"),
    set: async (tx, _u, t, on) => { await tx.template.update({ where: { id: t.id }, data: { ...when(on), isDefault: false } }); },
    remove: async (_r, tx, u, all) => { await tx.template.deleteMany({ where: { tenantId: u.tenantId as string, id: { in: all.map((t) => t.id) } } }); },
    log: { entity: "Template", archived: "template.archived", restored: "template.restored", deleted: "template.deleted_permanently" },
  };

  private terms: Kind<Prisma.TermsDocGetPayload<object>> = {
    table: "termsDoc", omit: { versions: true }, archived: IN_ARCHIVE, where: (u) => ({ tenantId: u.tenantId }), search: (q) => ({ OR: [{ title: has(q) }, { category: has(q) }] }),
    target: (t) => ({ id: t.id, name: t.title, ref: t.ref, detail: t.mandatory ? "mandatory" : null, archivedAt: t.archivedAt, row: t }),
    problem: (u, t) => need(can(u, "terms", t.row.mandatory ? "full" : "edit"), t.row.mandatory ? "Mandatory clauses can only be removed with full access" : "You cannot edit terms"),
    set: async (tx, u, t, on) => {
      await tx.termsDoc.update({ where: { id: t.id }, data: when(on) });
      await tx.termsChange.create({ data: { tenantId: u.tenantId as string, kind: "CLAUSE", itemId: t.id, ref: t.row.ref, name: t.row.title, version: t.row.version, action: on ? "ARCHIVED" : "RESTORED", byId: u.id } });
    },
    remove: async (r, tx, u, all) => { r.note("Quotations already made keep their text."); 
      const gone = all.map((t) => t.id), tenantId = u.tenantId as string;
      // Templates and rules must not keep pointing at a clause that is no longer there.
      for (const t of await tx.termsTemplate.findMany({ where: { tenantId }, select: { id: true, clauses: true } })) { const l = t.clauses as { id: string }[], left = l.filter((c) => !gone.includes(c.id)); if (left.length < l.length) await tx.termsTemplate.update({ where: { id: t.id }, data: { clauses: left } }); }
      for (const r of await tx.termsRule.findMany({ where: { tenantId, OR: [{ include: { hasSome: gone } }, { exclude: { hasSome: gone } }] } })) await tx.termsRule.update({ where: { id: r.id }, data: { include: r.include.filter((x) => !gone.includes(x)), exclude: r.exclude.filter((x) => !gone.includes(x)) } });
      for (const c of await tx.termsDoc.findMany({ where: { tenantId, replaces: { hasSome: gone } }, select: { id: true, replaces: true } })) await tx.termsDoc.update({ where: { id: c.id }, data: { replaces: c.replaces.filter((x) => !gone.includes(x)) } });
      await tx.termsDoc.deleteMany({ where: { tenantId, id: { in: gone } } });
    },
    log: { entity: "TermsDoc", archived: "terms.archived", restored: "terms.restored", deleted: "terms.deleted_permanently" },
  };

  private contract: Kind<Prisma.ContractGetPayload<object>> = {
    table: "contract", omit: { terms: true, versions: true }, archived: IN_ARCHIVE, byRef: true,
    where: (u) => ({ tenantId: u.tenantId, ...(can(u, "contracts", "full") ? {} : { OR: [{ confidential: false }, { ownerId: u.id }] }) }), search: (q) => ({ OR: [{ ref: has(q) }, { title: has(q) }] }),
    target: (c) => ({ id: c.id, name: c.title, ref: c.ref, archivedAt: c.archivedAt, row: c }),
    problem: (u) => need(can(u, "contracts", "full"), "Archiving and deleting contracts needs full access to contracts"),
    set: async (tx, _u, t, on) => { await tx.contract.update({ where: { id: t.id }, data: when(on) }); },
    remove: (r, _tx, _u, all) => r.contracts(all.map((t) => t.id), true),
    log: { entity: "contract", archived: "contract.archived", restored: "contract.restored", deleted: "contract.deleted_permanently" },
  };

  private vendorRequest: Kind<Prisma.VendorRfqGetPayload<{ include: { _count: { select: { invites: true } } } }>> = {
    table: "vendorRfq", include: { _count: { select: { invites: true } } }, omit: { brief: true, requirements: true }, archived: IN_ARCHIVE, byRef: true,
    where: async (u) => ({ tenantId: u.tenantId, ...(u.level === "super" ? {} : { bidId: { in: (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } })).map((b) => b.id) } }) }),
    search: (q) => ({ OR: [{ ref: has(q) }, { title: has(q) }] }),
    target: (r) => ({ id: r.id, name: r.title, ref: r.ref, detail: `${r._count.invites} ${r._count.invites === 1 ? "vendor" : "vendors"}`, archivedAt: r.archivedAt, row: r }),
    problem: (u) => need(can(u, "procurement", "edit"), "You can only view procurement"),
    set: async (tx, _u, t, on) => { await tx.vendorRfq.update({ where: { id: t.id }, data: when(on) }); },
    remove: (r, _tx, _u, all) => r.vendorRequests(all.map((t) => t.id), true),
    log: { entity: "vendor_rfq", archived: "vendor_rfq.archived", restored: "vendor_rfq.restored", deleted: "vendor_rfq.deleted_permanently" },
  };

  private purchaseOrder: Kind<Prisma.PurchaseOrderGetPayload<object>> = {
    table: "purchaseOrder", omit: { lines: true, history: true }, archived: IN_ARCHIVE, byRef: true, where: (u) => ({ tenantId: u.tenantId }), search: (q) => ({ ref: has(q) }),
    target: (p) => ({ id: p.id, name: p.ref, ref: p.ref, detail: p.status.toLowerCase().replace(/_/g, " "), archivedAt: p.archivedAt, row: p }),
    problem: (u) => need(can(u, "procurement", "edit") && can(u, "view_costs"), "Purchase orders need edit access to procurement and to costs"),
    set: async (tx, _u, t, on) => { await tx.purchaseOrder.update({ where: { id: t.id }, data: when(on) }); },
    remove: (r, _tx, _u, all) => r.purchaseOrders(all.map((t) => t.id), true),
    log: { entity: "purchase_order", archived: "purchase_order.archived", restored: "purchase_order.restored", deleted: "purchase_order.deleted_permanently" },
  };

  private form(side: "CLIENT" | "VENDOR"): Kind<Prisma.OnboardingSubmissionGetPayload<object>> {
    return {
      table: "onboardingSubmission", omit: { data: true, profile: true, originalEnc: true, extraEnc: true, formProfileEnc: true, sensitiveEnc: true }, archived: IN_ARCHIVE, where: (u) => this.hub.where(u, side, true), search: (q) => ({ OR: [{ name: has(q) }, { ref: has(q) }, { email: has(q) }] }),
      target: (s) => ({ id: s.id, name: s.name, ref: s.ref, detail: s.status.toLowerCase().replace(/_/g, " "), archivedAt: s.archivedAt, row: s }),
      problem: (u) => why(() => this.hub.need(u, side, "full")),
      set: async (tx, u, t, on) => { await tx.onboardingSubmission.update({ where: { id: t.id }, data: when(on) }); await this.hub.act(tx, t.row, on ? "archived" : "restored", { actorId: u.id }); },
      remove: async (r, _tx, _u, all) => { if (all.some((t) => t.row.companyId)) r.note(`The ${side === "CLIENT" ? "client" : "vendor"} made from the form stays.`); await r.onboarding(all.map((t) => t.id)); },
      log: { entity: "onboarding", archived: "onboarding.archived", restored: "onboarding.restored", deleted: "onboarding.deleted_permanently" },
    };
  }

  private workflow: Kind<Prisma.WorkflowGetPayload<object>> = {
    table: "workflow", omit: { steps: true, versions: true }, archived: { status: "ARCHIVED" }, order: { updatedAt: "desc" }, where: (u) => ({ tenantId: u.tenantId }), search: (q) => ({ name: has(q) }),
    target: (w) => ({ id: w.id, name: w.name, ref: null, archivedAt: w.status === "ARCHIVED" ? w.updatedAt : null, row: w }),
    problem: (u) => need(can(u, "workflows", "full"), "Archiving and deleting workflows needs full access to workflows"),
    // Comes back as a draft: nothing starts to run by itself.
    set: async (tx, _u, t, on) => { await tx.workflow.update({ where: { id: t.id }, data: { status: on ? "ARCHIVED" : "DRAFT" } }); },
    remove: (r, _tx, _u, all) => r.workflows(all.map((t) => t.id)),
    log: { entity: "workflow", archived: "workflow.archive", restored: "workflow.restored", deleted: "workflow.deleted_permanently" },
  };

  private report: Kind<Prisma.SavedReportGetPayload<object>> = {
    table: "savedReport", archived: IN_ARCHIVE, where: (u) => ({ tenantId: u.tenantId, ...(can(u, "reports", "full") && u.level === "super" ? {} : { ownerId: u.id }) }), search: (q) => ({ name: has(q) }),
    target: (r) => ({ id: r.id, name: r.name, ref: null, detail: r.shared ? "shared" : null, archivedAt: r.archivedAt, row: r }),
    problem: (u) => need(can(u, "reports", "edit"), "You can only view reports"),
    set: async (tx, _u, t, on) => { await tx.savedReport.update({ where: { id: t.id }, data: when(on) }); },
    remove: (r, _tx, _u, all) => r.reports(all.map((t) => t.id), true),
    log: { entity: "saved_report", archived: "report.archived", restored: "report.restored", deleted: "report.deleted_permanently" },
  };

  // Design Studio: archiving happens on the studio's own pages, because templates, schedules and parts have to let go first.

  private emailTemplate: Kind<Prisma.MailTemplateGetPayload<object>> = {
    table: "mailTemplate", omit: { html: true, doc: true, draft: true }, archived: { status: "ARCHIVED" }, canArchiveHere: false, order: [{ archivedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
    where: (u) => ({ tenantId: u.tenantId, OR: [{ scope: "USER", ownerUserId: u.id }, ...(this.design.manages(u) ? [{ scope: "ORG" }] : [])] }), search: (q) => ({ name: has(q) }),
    target: (t) => ({ id: t.id, name: t.name, ref: null, detail: t.scope === "USER" ? "personal" : null, archivedAt: t.status === "ARCHIVED" ? t.archivedAt ?? t.updatedAt : null, row: t }),
    problem: () => null,
    set: async (tx, _u, t) => { await tx.mailTemplate.update({ where: { id: t.id }, data: { status: "DRAFT", active: false, archivedAt: null } }); },
    remove: (r, _tx, _u, all) => r.emailTemplates(all.map((t) => t.id), true),
    log: { entity: "MailTemplate", archived: "design.template_archived", restored: "design.template_restored", deleted: "design.template_deleted" },
  };

  private designDocument: Kind<Prisma.DesignDocumentGetPayload<object>> = {
    table: "designDocument", omit: { spec: true }, archived: { status: "ARCHIVED" }, canArchiveHere: false, order: { updatedAt: "desc" },
    where: (u) => ({ tenantId: u.tenantId, OR: [{ ownerId: u.id }, ...(this.design.manages(u) ? [{ ownerId: null }] : [])] }), search: (q) => ({ name: has(q) }),
    target: (d) => ({ id: d.id, name: d.name, ref: null, detail: d.ownerId ? "personal" : null, archivedAt: d.status === "ARCHIVED" ? d.updatedAt : null, row: d }),
    problem: () => null,
    set: async (tx, _u, t) => { await tx.designDocument.update({ where: { id: t.id }, data: { status: "DRAFT" } }); },
    remove: (r, _tx, _u, all) => r.designDocuments(all.map((t) => t.id), true),
    log: { entity: "DesignDocument", archived: "design.document_archived", restored: "design.document_restored", deleted: "design.document_deleted" },
  };

  private theme: Kind<Prisma.AppThemeGetPayload<object>> = {
    table: "appTheme", omit: { spec: true }, archived: IN_ARCHIVE, canArchiveHere: false, where: (u) => ({ tenantId: u.tenantId, OR: [{ ownerId: u.id }, ...(u.level === "super" ? [{ ownerId: null }] : [])] }), search: (q) => ({ name: has(q) }),
    target: (t) => ({ id: t.id, name: t.name, ref: null, detail: t.ownerId ? "personal" : null, archivedAt: t.archivedAt, row: t }),
    problem: () => null,
    set: async (tx, _u, t) => { await tx.appTheme.update({ where: { id: t.id }, data: { archivedAt: null } }); },
    after: (u) => this.design.changed(u.tenantId as string),
    gone: (u) => this.design.changed(u.tenantId as string),
    remove: (r, _tx, _u, all) => r.themes(all.map((t) => t.id), true),
    log: { entity: "AppTheme", archived: "design.theme_archived", restored: "design.theme_restored", deleted: "design.theme_deleted" },
  };

  private component: Kind<Prisma.DesignComponentGetPayload<object>> = {
    table: "designComponent", omit: { data: true }, archived: IN_ARCHIVE, canArchiveHere: false, where: (u) => ({ tenantId: u.tenantId, ...(this.design.manages(u) ? {} : { id: "-" }) }), search: (q) => ({ name: has(q) }),
    target: (c) => ({ id: c.id, name: c.name, ref: null, detail: c.kind.toLowerCase().replace(/_/g, " "), archivedAt: c.archivedAt, row: c }),
    problem: () => null,
    set: async (tx, _u, t) => { await tx.designComponent.update({ where: { id: t.id }, data: { archivedAt: null } }); },
    remove: async (r, _tx, _u, all) => { r.note("Templates that used it keep the last look as their own."); await r.components(all.map((t) => t.id)); },
    log: { entity: "DesignComponent", archived: "design.component_archived", restored: "design.component_restored", deleted: "design.component_deleted" },
  };

  /** Entries people added. The predefined ones can be removed and put back, but not deleted: they would only come back. */
  private master: Kind<Prisma.MasterItemGetPayload<object>> = {
    table: "masterItem", archived: { active: false, origin: { notIn: ["DEFAULT", "PREDEFINED"] } }, canArchiveHere: false, order: [{ list: "asc" }, { value: "asc" }],
    where: (u) => ({ tenantId: u.tenantId }), search: (q) => ({ value: has(q) }),
    target: (m) => ({ id: m.id, name: m.value, ref: null, detail: m.list, archivedAt: m.active ? null : m.updatedAt, row: m }),
    problem: (u, t, del) => (!can(u, "master_data", "full") ? "Removing entries needs full access to Master Data." : del && ["DEFAULT", "PREDEFINED"].includes(t.row.origin) ? `${t.name} is a predefined entry. It can be removed from the lists but not deleted.` : null),
    set: async (tx, _u, t) => { await tx.masterItem.update({ where: { id: t.id }, data: { active: true } }); },
    remove: async (r, tx, u, all) => { r.note("Records that use this value keep it as text."); await tx.masterItem.deleteMany({ where: { tenantId: u.tenantId as string, id: { in: all.map((t) => t.id) } } }); },
    log: { entity: "MasterItem", archived: "master.removed", restored: "master.restored", deleted: "master.deleted_permanently" },
  };

  private kinds: { [K in RecordKind]: unknown } = {
    client: this.company("clients"), vendor: this.company("vendors"), bid: this.bid, user: this.user, team: this.team, rate_card: this.rateCard, template: this.template, terms: this.terms, contract: this.contract, vendor_request: this.vendorRequest,
    purchase_order: this.purchaseOrder, client_onboarding: this.form("CLIENT"), vendor_onboarding: this.form("VENDOR"), workflow: this.workflow, report: this.report, email_template: this.emailTemplate, design_document: this.designDocument,
    theme: this.theme, component: this.component, master: this.master,
  };
}
