import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { allowsAction, similarEntries, type EnabledEntry } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { CatalogueService, ENTRY, ENTRY_CHANGE } from "./catalogue.service";

const OWN_KINDS = ["SERVICE", "SUBSERVICE", "FIELD"];
/**
 * The catalogue as one client sees it. Whatever the Console has not shared does not exist here: it is not listed, and naming its key gives the
 * same answer as a key nobody ever used.
 */
@Controller("catalogue")
export class CatalogueController {
  constructor(private prisma: PrismaService, private audit: AuditService, private cat: CatalogueService) {}

  private staff(u: AuthUser) { if (!u.tenantId || !(can(u, "bids") || can(u, "rfqs") || can(u, "rate_cards") || can(u, "master_data"))) throw new ForbiddenException("You cannot open the catalogue"); }
  private manage(u: AuthUser) { this.staff(u); if (!can(u, "master_data", "full")) throw new ForbiddenException("You may not change the catalogue. A Super Admin can give you this right."); }
  private show({ ownerTenantId: _o, ...e }: EnabledEntry) { return e; }

  /** Everything a person can choose from now. */
  @Get()
  async all(@CurrentUser() u: AuthUser) {
    this.staff(u); const t = u.tenantId as string; const [entries, policy] = await Promise.all([this.cat.enabled(t), this.cat.policy(t)]);
    return { canAdd: policy.mayAddServices && can(u, "master_data", "edit") && allowsAction(u.access.master_data, "create"), canManage: can(u, "master_data", "full"), entries: entries.map((e) => this.show(e)) };
  }
  /** The same with what the organisation switched off itself, for the Master Data page. */
  @Get("manage")
  async managed(@CurrentUser() u: AuthUser) { this.manage(u); const t = u.tenantId as string; const [entries, policy] = await Promise.all([this.cat.enabled(t, true), this.cat.policy(t)]); return { canAdd: policy.mayAddServices, entries: entries.map((e) => this.show(e)) }; }

  @HttpCode(200)
  @Post("similar")
  async similar(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.staff(u); const b = parse(z.object({ kind: z.enum(["SERVICE", "SUBSERVICE"]).default("SERVICE"), name: z.string().trim().min(1).max(160) }), body);
    return similarEntries(b.name, (await this.cat.enabled(u.tenantId as string, true)).filter((e) => e.kind === b.kind)).slice(0, 5).map((x) => ({ key: x.entry.key, name: x.entry.name, exact: x.exact, clientOff: x.entry.clientOff }));
  }

  /** "+ Add New Service". It belongs to this organisation alone until the Console takes it into the global catalogue. */
  @Post()
  async add(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.staff(u); if (!can(u, "master_data", "edit")) throw new ForbiddenException("You may choose services, not add them. A Super Admin can give you this right.");
    const t = u.tenantId as string; await this.cat.mayAdd(t); const b = parse(ENTRY.extend({ subs: z.array(z.string().trim().min(2).max(160)).max(60).default([]), active: z.boolean().default(true) }), body);
    if (!OWN_KINDS.includes(b.kind)) throw new ForbiddenException("Industries, categories and products are kept by the Console");
    if (b.kind === "FIELD" && !b.serviceKeys.length && !b.industryKeys.length) throw new ForbiddenException("Choose the service or industry this field belongs to");
    const all = await this.cat.enabled(t, true); const { subs, active, ...e } = b; const r = await this.cat.create(e, all, u, t);
    const made = b.kind === "SERVICE" ? subs.filter((s, i) => subs.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i) : [];
    for (const name of made) await this.cat.create({ ...e, kind: "SUBSERVICE", name, description: null, industryKeys: [], serviceKeys: [], productKeys: [], parentKey: r.key, data: {}, confirm: true }, [...all, { ...e, key: r.key, sort: 0, active: true, locked: false, own: true, clientOff: false } as unknown as EnabledEntry], u, t);
    if (!active) await this.setOff(u, r.key, true);
    await this.audit.log(u, "catalogue.added", { entityType: "catalogue", entityId: r.key, after: { kind: r.kind, name: r.name, subs: made } });
    return { key: r.key, name: r.name };
  }

  /** Own entries can be changed; shared ones can only be switched off and on again, inside what the Console allows. */
  @Patch(":key")
  async change(@CurrentUser() u: AuthUser, @Param("key") key: string, @Body() body: unknown) {
    this.manage(u); const t = u.tenantId as string; const all = await this.cat.enabled(t, true); const e = all.find((x) => x.key === key); if (!e) throw new NotFoundException("Entry not found");
    const { on, ...b } = parse(ENTRY_CHANGE.omit({ active: true, locked: true }).extend({ on: z.boolean().optional() }), body);
    if (Object.keys(b).some((k) => k !== "confirm")) {
      if (!e.own) throw new ForbiddenException("This entry is kept by the Console. You can switch it off for your organisation, not change it.");
      const r = await this.cat.change(await this.cat.row(key), b, all, u); await this.audit.log(u, "catalogue.changed", { entityType: "catalogue", entityId: key, before: { name: e.name, description: e.description, data: e.data }, after: { name: r.name, description: r.description, data: r.data } });
    }
    if (on !== undefined) {
      if (e.locked && !on) throw new ForbiddenException("The Console has locked this entry");
      await this.setOff(u, key, !on); await this.audit.log(u, on ? "catalogue.switched_on" : "catalogue.switched_off", { entityType: "catalogue", entityId: key, details: { kind: e.kind, name: e.name } });
    }
    return this.managed(u);
  }
  private setOff(u: AuthUser, entryKey: string, clientOff: boolean) { const tenantId = u.tenantId as string; return this.prisma.catalogueAccess.upsert({ where: { tenantId_entryKey: { tenantId, entryKey } }, create: { tenantId, entryKey, clientOff, updatedById: u.id }, update: { clientOff, updatedById: u.id } }); }

  @Delete(":key")
  async drop(@CurrentUser() u: AuthUser, @Param("key") key: string) {
    this.manage(u); const e = (await this.cat.enabled(u.tenantId as string, true)).find((x) => x.key === key); if (!e) throw new NotFoundException("Entry not found"); if (!e.own) throw new ForbiddenException("This entry is kept by the Console");
    await this.cat.remove(await this.cat.row(key)); await this.audit.log(u, "catalogue.deleted", { entityType: "catalogue", entityId: key, before: { kind: e.kind, name: e.name } }); return { deleted: true };
  }
}
