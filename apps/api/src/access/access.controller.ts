import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Response } from "express";
import { ACCESS_ACTIONS, ACTION_INFO, featureActions } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import { CurrentUser, Platform, RequireFeature } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { PeopleService } from "../organisation/people.service";
import { AccessService, statusOf } from "./access.service";
import { AccessViews } from "./access.views";
import { batch } from "./access.plan";

type Query_ = Record<string, string | undefined>;
const why = z.object({ reason: z.string().trim().max(500).optional() });

/** User & Access Management of an organisation. Each address checks again what the person may do with the people concerned. */
@RequireFeature("users", "view")
@Controller("org/access")
export class AccessController {
  constructor(private desk: AccessService, private views: AccessViews) {}

  @Get("overview") overview(@CurrentUser() u: AuthUser) { return this.views.overview(u); }
  @Get("holders") holders(@CurrentUser() u: AuthUser) { return this.views.holders(u); }
  @Get("restrictions") restrictions(@CurrentUser() u: AuthUser) { return this.views.restrictions(u); }
  @Get("history") history(@CurrentUser() u: AuthUser, @Query() q: Query_) { return this.views.history(u, q); }
  @Get("sign-ins") signIns(@CurrentUser() u: AuthUser, @Query() q: Query_) { return this.views.signIns(u, q); }
  @Get("requests") requests(@CurrentUser() u: AuthUser, @Query("status") status?: string) { return this.views.requests(u, status); }
  @Get("templates") templates(@CurrentUser() u: AuthUser) { return this.views.templates(u); }
  @Get("export") export(@CurrentUser() u: AuthUser, @Query() q: Query_, @Res() res: Response) { return this.views.export(u, res, q); }

  /** What a change would do to these people and to everyone below them. Nothing is saved. */
  @Post("plan") @HttpCode(200)
  plan(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = parse(batch, body); return this.desk.plan(u, b.userIds, b.op); }
  @Post("apply") @HttpCode(200)
  apply(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = parse(batch, body); return this.desk.apply(u, b.userIds, b.op, b.reason); }

  @Post("people/:id/manager/plan") @HttpCode(200)
  planManager(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.desk.setManager(u, id, parse(why.extend({ managerId: z.string().uuid().nullable() }), body).managerId, undefined, true); }
  @Put("people/:id/manager")
  async manager(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { const b = parse(why.extend({ managerId: z.string().uuid().nullable() }), body); await this.desk.setManager(u, id, b.managerId, b.reason); return { ok: true }; }
  @Post("history/:id/restore") @HttpCode(200)
  restore(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { const b = parse(why.extend({ features: z.array(z.string()).max(200).optional() }), body); return this.desk.restore(u, id, b.features, b.reason); }
  @Post("sessions/:id/end") @HttpCode(200)
  endSession(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.views.endSession(u, id); }
  @Post("requests/:id/decide") @HttpCode(200)
  decide(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.desk.decide(u, id, body); }

  @Post("templates") addTemplate(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.views.saveTemplate(u, null, body); }
  @Put("templates/:id") putTemplate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.views.saveTemplate(u, id, body); }
  @Delete("templates/:id") removeTemplate(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.views.removeTemplate(u, id); }
}

/** Everybody: what I have, and asking for more. */
@Controller("access")
export class MyAccessController {
  constructor(private desk: AccessService, private views: AccessViews) {}
  private inside(u: AuthUser) { if (!u.tenantId) throw new BadRequestException("The Console Admin has no access list"); return u; }
  @Get("mine") mine(@CurrentUser() u: AuthUser) { return this.views.mine(this.inside(u)); }
  @Post("requests") request(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.desk.request(this.inside(u), body); }
  @Post("requests/:id/cancel") @HttpCode(200) cancel(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.views.cancelRequest(this.inside(u), id); }
}

/** The Console Admin: every user of the platform, and the people and limits of one organisation. No bids, prices or clients. */
@Platform()
@Controller("console/access")
export class ConsoleAccessController {
  constructor(private prisma: PrismaService, private catalog: CatalogService, private people: PeopleService, private desk: AccessService, private views: AccessViews) {}

  @Get("users")
  async users(@Query() q: Query_) {
    const f = parse(z.object({ q: z.string().trim().max(120).optional(), client: z.string().optional(), role: z.enum(["PRIMARY", "SUPER_ADMIN", "ADMIN", "MEMBER"]).optional(), status: z.enum(["ACTIVE", "INVITED", "SUSPENDED", "INACTIVE", "ARCHIVED"]).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(40) }), q);
    const owners = (await this.prisma.tenant.findMany({ where: { primaryAdminId: { not: null } }, select: { primaryAdminId: true } })).map((t) => t.primaryAdminId as string);
    const c = f.q ? { contains: f.q, mode: "insensitive" as const } : null; const base: Prisma.UserWhereInput = { isPlatform: false, tenantId: { not: null }, deletedAt: null };
    const st: Record<string, Prisma.UserWhereInput> = { ACTIVE: { status: "ACTIVE", activatedAt: { not: null } }, INVITED: { status: "ACTIVE", activatedAt: null }, SUSPENDED: { status: "INACTIVE", suspendedAt: { not: null } }, INACTIVE: { status: "INACTIVE", suspendedAt: null }, ARCHIVED: { status: "ARCHIVED" } };
    const where: Prisma.UserWhereInput = { AND: [base, f.client ? { tenantId: f.client } : {}, f.role === "PRIMARY" ? { id: { in: owners } } : f.role ? { role: f.role } : {}, f.status ? st[f.status] : {}, c ? { OR: [{ name: c }, { email: c }, { tenant: { name: c } }] } : {}] };
    const count = (w: Prisma.UserWhereInput) => this.prisma.user.count({ where: { AND: [base, w] } });
    const [total, rows, all, active, invited, suspended, inactive, archived, clients] = await Promise.all([
      this.prisma.user.count({ where }), this.prisma.user.findMany({ where, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (f.page - 1) * f.pageSize, take: f.pageSize, include: { tenant: { select: { id: true, name: true, status: true, primaryAdminId: true } } } }),
      count({}), count(st.ACTIVE), count(st.INVITED), count(st.SUSPENDED), count(st.INACTIVE), count(st.ARCHIVED),
      this.prisma.tenant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, status: true, featureLimits: true, primaryAdminId: true, _count: { select: { users: { where: { status: { not: "ARCHIVED" } } } } } } }),
    ]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: owners } }, select: { id: true, name: true, status: true, suspendedAt: true } })).map((x) => [x.id, x]));
    return {
      total, page: f.page, pageSize: f.pageSize, counts: { all, active, invited, suspended, inactive, archived, owners: owners.length },
      items: rows.map((x) => ({ id: x.id, name: x.name, email: x.email, title: x.title, role: x.role, primary: x.tenant?.primaryAdminId === x.id, status: statusOf(x), pending: !x.activatedAt, mfaEnabled: x.mfaEnabled, lastLoginAt: x.lastLoginAt, createdAt: x.createdAt, client: x.tenant && { id: x.tenant.id, name: x.tenant.name, status: x.tenant.status } })),
      clients: clients.map((t) => { const o = names.get(t.primaryAdminId ?? ""); return { id: t.id, name: t.name, status: t.status, users: t._count.users, limits: Object.keys(t.featureLimits as object).length, owner: o ? { id: o.id, name: o.name, status: statusOf(o) } : null }; }),
    };
  }

  private as = (u: AuthUser, client: string) => this.people.asConsole(u, client);

  @Get(":client/overview") async overview(@CurrentUser() u: AuthUser, @Param("client") c: string) { return this.views.overview(await this.as(u, c)); }
  @Get(":client/users") async directory(@CurrentUser() u: AuthUser, @Param("client") c: string, @Query() q: Query_) { return this.views.directory(await this.as(u, c), q); }
  @Get(":client/users/:id") async person(@CurrentUser() u: AuthUser, @Param("client") c: string, @Param("id") id: string) { return this.views.person(await this.as(u, c), id); }
  @Get(":client/users/:id/activity") async activity(@CurrentUser() u: AuthUser, @Param("client") c: string, @Param("id") id: string) { return this.views.personActivity(await this.as(u, c), id); }
  @Post(":client/users") async create(@CurrentUser() u: AuthUser, @Param("client") c: string, @Body() body: unknown) { return this.views.create(await this.as(u, c), body); }
  @Patch(":client/users/:id") async update(@CurrentUser() u: AuthUser, @Param("client") c: string, @Param("id") id: string, @Body() body: unknown) { return this.views.update(await this.as(u, c), id, body); }
  @Post(":client/users/:id/reset-password") async resetPassword(@CurrentUser() u: AuthUser, @Param("client") c: string, @Param("id") id: string) { return this.views.resetPassword(await this.as(u, c), id); }
  @Post(":client/users/:id/unlock") @HttpCode(200) async unlock(@CurrentUser() u: AuthUser, @Param("client") c: string, @Param("id") id: string) { return this.views.unlock(await this.as(u, c), id); }
  @Post(":client/users/:id/invitation/resend") @HttpCode(200) async resend(@CurrentUser() u: AuthUser, @Param("client") c: string, @Param("id") id: string) { return this.views.resend(await this.as(u, c), id); }
  @Get(":client/features") async features(@CurrentUser() u: AuthUser, @Param("client") c: string) { return this.views.capabilities(await this.as(u, c)); }
  @Get(":client/holders") async holders(@CurrentUser() u: AuthUser, @Param("client") c: string) { return this.views.holders(await this.as(u, c)); }
  @Get(":client/restrictions") async restrictions(@CurrentUser() u: AuthUser, @Param("client") c: string) { return this.views.restrictions(await this.as(u, c)); }
  @Get(":client/history") async history(@CurrentUser() u: AuthUser, @Param("client") c: string, @Query() q: Query_) { return this.views.history(await this.as(u, c), q); }
  @Get(":client/sign-ins") async signIns(@CurrentUser() u: AuthUser, @Param("client") c: string, @Query() q: Query_) { return this.views.signIns(await this.as(u, c), q); }
  @Get(":client/templates") async templates(@CurrentUser() u: AuthUser, @Param("client") c: string) { return this.views.templates(await this.as(u, c)); }
  @Get(":client/export") async export(@CurrentUser() u: AuthUser, @Param("client") c: string, @Query() q: Query_, @Res() res: Response) { return this.views.export(await this.as(u, c), res, q); }
  @Post(":client/plan") @HttpCode(200) async plan(@CurrentUser() u: AuthUser, @Param("client") c: string, @Body() body: unknown) { const b = parse(batch, body); return this.desk.plan(await this.as(u, c), b.userIds, b.op); }
  @Post(":client/apply") @HttpCode(200) async apply(@CurrentUser() u: AuthUser, @Param("client") c: string, @Body() body: unknown) { const b = parse(batch, body); return this.desk.apply(await this.as(u, c), b.userIds, b.op, b.reason); }
  @Post(":client/people/:id/manager/plan") @HttpCode(200) async planManager(@CurrentUser() u: AuthUser, @Param("client") c: string, @Param("id") id: string, @Body() body: unknown) { return this.desk.setManager(await this.as(u, c), id, parse(why.extend({ managerId: z.string().uuid().nullable() }), body).managerId, undefined, true); }
  @Put(":client/people/:id/manager") async manager(@CurrentUser() u: AuthUser, @Param("client") c: string, @Param("id") id: string, @Body() body: unknown) { const b = parse(why.extend({ managerId: z.string().uuid().nullable() }), body); await this.desk.setManager(await this.as(u, c), id, b.managerId, b.reason); return { ok: true }; }
  @Post(":client/history/:id/restore") @HttpCode(200) async restore(@CurrentUser() u: AuthUser, @Param("client") c: string, @Param("id") id: string, @Body() body: unknown) { const b = parse(why.extend({ features: z.array(z.string()).max(200).optional() }), body); return this.desk.restore(await this.as(u, c), id, b.features, b.reason); }
  @Post(":client/sessions/:id/end") @HttpCode(200) async endSession(@CurrentUser() u: AuthUser, @Param("client") c: string, @Param("id") id: string) { return this.views.endSession(await this.as(u, c), id); }
  @Post(":client/owner") @HttpCode(200)
  async owner(@CurrentUser() u: AuthUser, @Param("client") c: string, @Body() body: unknown) { const b = parse(z.object({ userId: z.string().uuid(), reason: z.string().trim().min(3, "Give a reason").max(500) }), body); await this.desk.replaceOwner(await this.as(u, c), b.userId, b.reason); return { ok: true }; }

  /** Which modules and features the primary Super Admin has and can hand on, and how far each goes. */
  @Get(":client/limits")
  async limits(@CurrentUser() u: AuthUser, @Param("client") c: string) {
    const a = await this.as(u, c); const t = await this.desk.org(a); const alloc = new Set(this.catalog.allocation(t));
    const [features, modules] = await Promise.all([this.catalog.features(), this.prisma.featureModule.findMany({ orderBy: { sortOrder: "asc" } })]);
    return {
      client: { id: t.id, name: t.name, plan: t.plan?.name ?? null }, limits: t.featureLimits, modules, actions: ACCESS_ACTIONS.map((key) => ({ key, ...ACTION_INFO[key] })),
      features: features.filter((f) => f.enabled).map((f) => ({ key: f.key, module: f.module, name: f.name, description: f.description, icon: f.icon, levels: f.levels, maxLevel: f.maxLevel, dependsOn: f.dependsOn, actions: featureActions(f.key, f.maxLevel), inPlan: alloc.has(f.key), fixed: f.key === "users" })),
    };
  }
  private limitBody = why.extend({ limits: z.record(z.string(), z.object({ level: z.enum(["none", "view", "edit", "full"]), actions: z.array(z.enum(ACCESS_ACTIONS)).max(9).optional() }).nullable()) });
  @Post(":client/limits/plan") @HttpCode(200) async planLimits(@CurrentUser() u: AuthUser, @Param("client") c: string, @Body() body: unknown) { const b = parse(this.limitBody, body); return this.desk.limits(await this.as(u, c), b.limits, b.reason, true); }
  @Put(":client/limits") async putLimits(@CurrentUser() u: AuthUser, @Param("client") c: string, @Body() body: unknown) { const b = parse(this.limitBody, body); return this.desk.limits(await this.as(u, c), b.limits, b.reason); }
}
