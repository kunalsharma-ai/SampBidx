import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import type { DesignSchedule } from "@prisma/client";
import {
  APP_THEMES, EFFECTS, EMAIL_ACTIVITIES, EVENT_CATEGORIES, EVENT_PRIORITY, EVENT_REGIONS, FESTIVALS, OWN_EVENT_LOOK, SIGNATURE, SIGNATURE_LAYOUTS, activeOccurrence, appTheme, cleanLook, cleanTheme, emailActivity, eventClashes, festival, isDay, occurrences, renderSignatureHtml, themeContrast,
  type EmailDoc, type EventCategory, type SignatureData, type SignatureLayout,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { sanitizeMailHtml } from "../smtp/sanitize";
import { DesignService, period, toOrgEvent } from "./design.service";
import { RIGHTS, isZone, type Right } from "./settings";

const rights = z.object(Object.fromEntries(Object.keys(RIGHTS).map((k) => [k, z.boolean()])) as Record<Right, z.ZodBoolean>).partial();
const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time such as 09:00");
const eventSchema = z.object({
  name: z.string().trim().min(2, "Name the event").max(80), category: z.enum(Object.keys(EVENT_CATEGORIES) as [EventCategory, ...EventCategory[]]), region: z.string().max(20).refine((r) => r in EVENT_REGIONS, "Unknown region"), enabled: z.boolean(), annual: z.boolean(),
  dates: z.record(z.string().regex(/^\d{4}$/), z.string()).refine((d) => Object.entries(d).every(([y, v]) => !v || (isDay(v) && v.startsWith(y))), "Each date must lie in its year"), before: z.number().int().min(0).max(30), after: z.number().int().min(0).max(30), startTime: hm, endTime: hm,
  priority: z.number().int().min(1).max(1000), effect: z.string().max(20).refine((e) => !e || e in EFFECTS, "Unknown effect"), animation: z.boolean(), look: z.unknown(),
});
export const COMPONENT_KINDS = { HEADER: "E-mail header", FOOTER: "E-mail footer", BUTTON: "Button", CTA: "Call to action", INFO_CARD: "Information card", PRICING_TABLE: "Pricing table", QUOTE_TABLE: "Quotation table", SIGNATURE_BLOCK: "Signature block", BADGE: "Status badge", BANNER: "Notification banner", DOC_HEADER: "Document header", SIGNATURE: "Standard signature" } as const;
export const SIGNATURE_FIELDS = ["name", "designation", "department", "company", "email", "phone", "mobile", "website", "social", "disclaimer", "photoUrl", "handwrittenUrl"] as const;
type SignatureComponent = { layout: string; color: string; fields: Record<string, string>; allowed: string[]; social?: { network: string; url: string }[]; isDefault?: boolean };

/** Settings, landing page, themes, events, schedules, shared parts, signatures and history of the studio. */
@RequireFeature("design_studio", "view")
@Controller("design")
export class DesignController {
  constructor(private prisma: PrismaService, private audit: AuditService, private design: DesignService) {}
  private tid = (u: AuthUser) => u.tenantId as string;

  // ------------------------------------------------------------------ landing page

  @Get("overview")
  async overview(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u), sup = this.design.manages(u); const d = await this.design.settings(tenantId); const now = new Date();
    const mine = sup ? { tenantId, OR: [{ scope: "ORG" }, { ownerUserId: u.id }] } : { tenantId, OR: [{ ownerUserId: u.id }, { editorIds: { has: u.id } }, { scope: "ORG", status: "PUBLISHED", active: true, sharedWith: { has: u.level } }] };
    const docsWhere = sup ? { tenantId, OR: [{ ownerId: null }, { ownerId: u.id }] } : { tenantId, OR: [{ ownerId: u.id }, { ownerId: null, status: "PUBLISHED" }] };
    const [mails, docs, themes, sent, logs, themeRows, look, auto, events] = await Promise.all([
      this.prisma.mailTemplate.findMany({ where: mine, select: { id: true, name: true, status: true, active: true, design: true, activity: true, updatedAt: true, publishedAt: true, favoriteBy: true }, orderBy: { updatedAt: "desc" } }),
      this.prisma.designDocument.findMany({ where: docsWhere, select: { id: true, name: true, kind: true, status: true, updatedAt: true, uses: true, usedAt: true }, orderBy: { updatedAt: "desc" } }),
      this.prisma.appTheme.count({ where: { tenantId, archivedAt: null, OR: [{ ownerId: null }, { ownerId: u.id }] } }),
      this.prisma.emailLog.groupBy({ by: ["templateId"], where: { tenantId, templateId: { not: null }, kind: { not: "TEST" }, status: { in: ["SENT", "DELIVERED", "BOUNCED"] } }, _count: true, _max: { createdAt: true } }),
      this.design.history(tenantId, { ...(sup ? {} : { byId: u.id }) }, 12),
      this.prisma.appTheme.findMany({ where: { tenantId, archivedAt: null, ownerId: null, status: "PUBLISHED" }, orderBy: { updatedAt: "desc" }, take: 5, select: { id: true, name: true, baseKey: true, updatedAt: true } }),
      this.design.look(tenantId, await this.me(u.id)), this.prisma.mailAutomation.count({ where: { tenantId, active: true } }), this.prisma.designEvent.findMany({ where: { tenantId, enabled: true } }),
    ]);
    const used = new Map(sent.map((s) => [s.templateId as string, { n: s._count, at: s._max.createdAt }])); const upcoming = occurrences(events.map(toOrgEvent), now, new Date(+now + 370 * 86400_000), d.seasonal.timezone);
    const items = [...mails.map((m) => ({ type: "email" as const, id: m.id, name: m.name, status: m.status, design: m.design, updatedAt: m.updatedAt, uses: used.get(m.id)?.n ?? 0, usedAt: used.get(m.id)?.at ?? null })), ...docs.map((x) => ({ type: "document" as const, id: x.id, name: x.name, status: x.status, design: null, updatedAt: x.updatedAt, uses: x.uses, usedAt: x.usedAt }))];
    const by = (f: (x: (typeof items)[number]) => number) => [...items].filter((x) => f(x) > 0).sort((a, b) => f(b) - f(a)).slice(0, 5);
    const inUse = new Set(Object.values(d.defaults));
    return {
      counts: { templates: items.filter((x) => x.status !== "ARCHIVED").length, active: items.filter((x) => x.status === "PUBLISHED").length, drafts: items.filter((x) => ["DRAFT", "PREVIEW", "TESTING"].includes(x.status)).length, inUse: mails.filter((m) => inUse.has(m.id)).length, favorites: mails.filter((m) => m.favoriteBy.includes(u.id)).length, themes: APP_THEMES.length + themes, scheduledThemes: upcoming.length, automations: auto, activities: EMAIL_ACTIVITIES.length },
      look, seasonal: { on: d.seasonal.on, mode: d.seasonal.mode }, upcoming: upcoming.slice(0, 6).map((o) => ({ id: o.event.id, name: o.event.name, category: o.event.category, day: o.day, start: o.start, end: o.end, look: o.event.look })),
      recent: items.sort((a, b) => +b.updatedAt - +a.updatedAt).slice(0, 5), mostUsed: by((x) => x.uses), recentlyUsed: by((x) => (x.usedAt ? +x.usedAt : 0)), themes: themeRows, activity: logs, manages: sup, super: this.design.isSuper(u), may: await this.mine(u),
    };
  }
  private async mine(u: AuthUser) { const out = {} as Record<Right, boolean>; for (const k of Object.keys(RIGHTS) as Right[]) out[k] = await this.design.may(u, k); return out; }
  private me(id: string) { return this.prisma.user.findUniqueOrThrow({ where: { id }, select: { id: true, workspaceId: true, preferences: true } }); }

  @Get("look")
  async look(@CurrentUser() u: AuthUser) { return this.design.look(this.tid(u), await this.me(u.id)); }

  // ------------------------------------------------------------------ settings

  @Get("settings")
  async settings(@CurrentUser() u: AuthUser) {
    const d = await this.design.settings(this.tid(u)); const teams = await this.prisma.workspace.findMany({ where: { tenantId: this.tid(u), archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    return { data: d, teams, rightNames: RIGHTS, super: this.design.isSuper(u), manages: this.design.manages(u), may: await this.mine(u) };
  }

  @Put("settings")
  async saveSettings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.design.needSuper(u);
    const b = parse(z.object({
      theme: z.object({ mode: z.enum(["ORG", "WORKSPACE", "PERSONAL"]), org: z.string().max(60), teams: z.record(z.string(), z.string().max(60)), approved: z.array(z.string().max(60)).max(200).nullable() }).partial().optional(), effects: z.record(z.string(), z.object({ on: z.boolean(), intensity: z.number(), duration: z.number(), every: z.number(), places: z.array(z.string()) }).partial()).optional(),
      seasonal: z.object({ on: z.boolean(), effects: z.boolean(), regions: z.array(z.string()).max(40), timezone: z.string().refine(isZone, "Unknown time zone") }).partial().optional(), rights: z.object({ admin: rights, member: rights }).partial().optional(), designs: z.array(z.string().max(40)).max(40).nullable().optional(), defaultDesign: z.string().max(40).optional(), note: z.string().max(200).optional(),
    }), body);
    if (b.theme) for (const ref of [b.theme.org, ...Object.values(b.theme.teams ?? {})]) if (ref && ref !== SIGNATURE && !(await this.design.themeByRef(this.tid(u), ref))) throw new BadRequestException("Publish this theme before the organisation uses it");
    const d = await this.design.save(u, (x) => {
      if (b.theme) Object.assign(x.theme, b.theme); if (b.effects) x.effects = { ...x.effects, ...Object.fromEntries(Object.entries(b.effects).map(([k, v]) => [k, { ...(x.effects as Record<string, object>)[k], ...v }])) } as typeof x.effects; if (b.seasonal) Object.assign(x.seasonal, b.seasonal);
      if (b.rights?.admin) Object.assign(x.rights.admin, b.rights.admin); if (b.rights?.member) Object.assign(x.rights.member, b.rights.member); if (b.designs !== undefined) x.designs = b.designs; if (b.defaultDesign) x.defaultDesign = b.defaultDesign;
    }, b.note ?? `Changed: ${Object.keys(b).filter((k) => k !== "note").join(", ")}`);
    await this.audit.log(u, "design.settings_saved", { details: { ...b, effects: b.effects ? Object.keys(b.effects) : undefined } }); return d;
  }

  // ------------------------------------------------------------------ themes

  @Get("themes")
  async themes(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u); const d = await this.design.settings(tenantId); const sup = this.design.isSuper(u);
    const rows = await this.prisma.appTheme.findMany({ where: { tenantId, archivedAt: null, OR: [{ ownerId: u.id }, { ownerId: null, ...(sup ? {} : { status: "PUBLISHED" }) }] }, orderBy: { updatedAt: "desc" } });
    return { own: rows.map((r) => ({ id: r.id, name: r.name, baseKey: r.baseKey, spec: cleanTheme(r.spec), status: r.status, personal: r.ownerId === u.id, version: r.version, updatedAt: r.updatedAt, usedAt: r.usedAt, canEdit: r.ownerId === u.id || sup })), look: await this.design.look(tenantId, await this.me(u.id)), theme: d.theme, super: sup, mayPersonal: d.theme.mode === "PERSONAL" && (await this.design.may(u, "personalTheme")) };
  }
  private themeSchema = z.object({ name: z.string().trim().min(2, "Name the theme").max(60), baseKey: z.string().max(60).default("corporate_blue"), spec: z.unknown(), personal: z.boolean().default(false), publish: z.boolean().default(false), note: z.string().max(200).optional() });
  private readable(spec: ReturnType<typeof cleanTheme>) { const bad = themeContrast(spec).filter((c) => !c.ok); if (bad.length) throw new BadRequestException({ message: `Not readable enough: ${bad.map((c) => `${c.what} (${c.ratio.toFixed(1)}, needed ${c.needed})`).join(", ")}`, contrast: bad }); }

  @Post("themes")
  async createTheme(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(this.themeSchema, body); const personal = b.personal || !this.design.isSuper(u); if (personal) await this.design.need(u, "personalTheme", "Your organisation has not allowed personal themes");
    if (personal && (await this.prisma.appTheme.count({ where: { tenantId: this.tid(u), ownerId: u.id, archivedAt: null } })) >= 30) throw new BadRequestException("You can keep up to 30 own themes"); const spec = cleanTheme(b.spec); this.readable(spec);
    const t = await this.prisma.appTheme.create({ data: { tenantId: this.tid(u), ownerId: personal ? u.id : null, name: b.name, baseKey: b.baseKey, spec: spec as object, status: personal || b.publish ? "PUBLISHED" : "DRAFT", createdById: u.id } });
    await this.design.version(u, "THEME", t.id, 1, t.name, "CREATED", { name: t.name, spec }, b.note); await this.audit.log(u, "design.theme_created", { entityType: "AppTheme", entityId: t.id, details: { name: t.name, personal } }); return { id: t.id };
  }
  private async theme(u: AuthUser, id: string) { const t = await this.prisma.appTheme.findFirst({ where: { id, tenantId: this.tid(u), archivedAt: null, OR: [{ ownerId: u.id }, { ownerId: null }] } }); if (!t) throw new NotFoundException("Theme not found"); if (t.ownerId !== u.id) this.design.needSuper(u, "Only Super Admins change themes of the organisation"); return t; }

  @Put("themes/:id")
  async saveTheme(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.theme(u, id); const b = parse(this.themeSchema, body); const spec = cleanTheme(b.spec); this.readable(spec);
    const s = await this.prisma.appTheme.update({ where: { id }, data: { name: b.name, spec: spec as object, version: { increment: 1 }, ...(b.publish ? { status: "PUBLISHED" } : {}) } }); await this.design.version(u, "THEME", id, s.version, s.name, b.publish && t.status !== "PUBLISHED" ? "PUBLISHED" : "SAVED", { name: s.name, spec }, b.note); await this.design.changed(this.tid(u)); return { ok: true, version: s.version, status: s.status };
  }
  @Delete("themes/:id")
  async removeTheme(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.theme(u, id); const d = await this.design.settings(this.tid(u)); if (d.theme.org === id || Object.values(d.theme.teams).includes(id)) throw new BadRequestException("The organisation or a team uses this theme. Choose another one first.");
    if (await this.prisma.designSchedule.count({ where: { tenantId: this.tid(u), kind: "THEME", targetId: id, enabled: true } })) throw new BadRequestException("A schedule uses this theme. Remove the schedule first.");
    await this.prisma.appTheme.update({ where: { id }, data: { archivedAt: new Date() } }); await this.design.version(u, "THEME", id, t.version, t.name, "ARCHIVED", { name: t.name, spec: t.spec }); await this.design.changed(this.tid(u)); return { ok: true };
  }

  /** Puts a theme to use: for the person, a team or everyone. */
  @Post("themes/apply")
  @HttpCode(200)
  async apply(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ ref: z.string().max(60), scope: z.enum(["ME", "TEAM", "ORG"]).default("ME"), teamId: z.string().uuid().optional() }), body); const tenantId = this.tid(u); const t = await this.design.themeByRef(tenantId, b.ref, b.scope === "ME" ? u.id : undefined);
    if (!t && b.ref !== SIGNATURE) throw new BadRequestException(b.scope === "ME" ? "Theme not found" : "Publish this theme before the organisation uses it"); const name = t?.name ?? "SampBidX original";
    if (b.scope === "ME") {
      const d = await this.design.settings(tenantId); if (d.theme.mode !== "PERSONAL") throw new ForbiddenException("Your organisation has chosen the theme for everyone"); await this.design.need(u, "personalTheme", "Your organisation has not allowed personal themes");
      if (appTheme(b.ref) && !this.design.approved(d, b.ref)) throw new ForbiddenException("Your organisation has not released this theme"); const p = (await this.me(u.id)).preferences as object; await this.prisma.user.update({ where: { id: u.id }, data: { preferences: { ...p, appTheme: b.ref } } });
    } else {
      this.design.needSuper(u); if (b.scope === "TEAM" && !(await this.prisma.workspace.findFirst({ where: { id: b.teamId ?? "", tenantId } }))) throw new BadRequestException("Choose a team");
      await this.design.save(u, (d) => { if (b.scope === "ORG") d.theme.org = b.ref; else { d.theme.teams[b.teamId as string] = b.ref; d.theme.mode = "WORKSPACE"; } }, `${name} ${b.scope === "ORG" ? "for the organisation" : "for a team"}`, "PUBLISHED"); await this.audit.log(u, "design.theme_applied", { details: { theme: name, scope: b.scope, teamId: b.teamId } });
    }
    if (t && !appTheme(b.ref)) await this.prisma.appTheme.update({ where: { id: b.ref }, data: { usedAt: new Date() } }); return this.design.look(tenantId, await this.me(u.id));
  }
  /** Back to what the organisation has chosen. */
  @Post("themes/reset")
  @HttpCode(200)
  async reset(@CurrentUser() u: AuthUser) { const { appTheme: _, ...rest } = (await this.me(u.id)).preferences as Record<string, unknown>; await this.prisma.user.update({ where: { id: u.id }, data: { preferences: rest as object } }); return this.design.look(this.tid(u), await this.me(u.id)); }

  // ------------------------------------------------------------------ events

  @Get("events")
  async events(@CurrentUser() u: AuthUser, @Query("year") y?: string) {
    const tenantId = this.tid(u); const d = await this.design.settings(tenantId); const rows = await this.design.allEvents(tenantId, u.id); const now = new Date(); const year = Math.min(2100, Math.max(2020, Number(y) || now.getUTCFullYear())); const from = new Date(Date.UTC(year, 0, 1)), to = new Date(Date.UTC(year + 1, 0, 1)); const list = rows.map(toOrgEvent); const on = list.filter((e) => e.enabled);
    const next = occurrences(list, now, new Date(+now + 800 * 86400_000), d.seasonal.timezone); const active = activeOccurrence(on, now, d.seasonal.timezone); const look = d.seasonal.on ? this.design.currentEvent(await this.design.load(tenantId), now) : null;
    return {
      rows: list.map((e) => { const lib = festival(e.key); const n = next.find((o) => o.event.id === e.id); return { ...e, library: !!lib, tentative: !!lib?.tentative, version: rows.find((r) => r.id === e.id)!.version, next: n ? { day: n.day, start: n.start, end: n.end, source: n.source } : null, knownDates: lib && "dates" in lib.rule ? lib.rule.dates : null, custom: JSON.stringify(e.look) !== JSON.stringify(lib?.look ?? null) }; }).sort((a, b) => (a.next?.day ?? "9").localeCompare(b.next?.day ?? "9") || a.name.localeCompare(b.name)),
      calendar: occurrences(list, from, to, d.seasonal.timezone).map((o) => ({ id: o.event.id, name: o.event.name, enabled: o.event.enabled, day: o.day, start: o.start, end: o.end, category: o.event.category, colors: o.event.look.colors, source: o.source })), clashes: eventClashes(on, now, new Date(+now + 550 * 86400_000), d.seasonal.timezone).map((c) => ({ a: { id: c.a.event.id, name: c.a.event.name, day: c.a.day }, b: { id: c.b.event.id, name: c.b.event.name, day: c.b.day }, winner: c.winner })),
      current: look, dueNow: active ? { id: active.event.id, name: active.event.name } : null, seasonal: d.seasonal, year, regions: EVENT_REGIONS, categories: EVENT_CATEGORIES, super: this.design.isSuper(u),
    };
  }

  private async clash(tenantId: string, id: string) {
    const d = await this.design.settings(tenantId); const all = (await this.prisma.designEvent.findMany({ where: { tenantId, enabled: true } })).map(toOrgEvent); const now = new Date();
    return eventClashes(all, now, new Date(+now + 550 * 86400_000), d.seasonal.timezone).filter((c) => (c.a.event.id === id || c.b.event.id === id)).map((c) => ({ with: c.a.event.id === id ? c.b.event.name : c.a.event.name, day: c.a.day, winner: c.winner }));
  }
  @Post("events")
  async createEvent(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.design.needSuper(u, "Only Super Admins plan events"); const b = parse(eventSchema.partial({ look: true, effect: true, animation: true, before: true, after: true, startTime: true, endTime: true, annual: true, enabled: true, region: true, priority: true }), body); if (!Object.values(b.dates).some(Boolean)) throw new BadRequestException("Enter a date");
    if ((await this.prisma.designEvent.count({ where: { tenantId: this.tid(u), key: null } })) >= 200) throw new BadRequestException("You can plan up to 200 own events"); const look = cleanLook(b.look, OWN_EVENT_LOOK);
    const e = await this.prisma.designEvent.create({ data: { tenantId: this.tid(u), name: b.name, category: b.category, region: b.region ?? "WORLD", enabled: b.enabled ?? false, annual: b.annual ?? true, dates: b.dates, before: b.before ?? 0, after: b.after ?? 0, startTime: b.startTime ?? "00:00", endTime: b.endTime ?? "00:00", priority: b.priority ?? EVENT_PRIORITY[b.category], effect: b.effect ?? look.effect, animation: b.animation ?? true, look: look as object, createdById: u.id } });
    await this.design.version(u, "EVENT", e.id, 1, e.name, "CREATED", toOrgEvent(e)); await this.audit.log(u, "design.event_created", { entityType: "DesignEvent", entityId: e.id, details: { name: e.name } }); await this.design.changed(this.tid(u)); return { id: e.id, clashes: await this.clash(this.tid(u), e.id) };
  }
  @Put("events/:id")
  async saveEvent(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.design.needSuper(u, "Only Super Admins plan events"); const e = await this.prisma.designEvent.findFirst({ where: { id, tenantId: this.tid(u) } }); if (!e) throw new NotFoundException("Event not found"); const b = parse(eventSchema.partial(), body); const { look, dates, ...rest } = b;
    const s = await this.prisma.designEvent.update({ where: { id }, data: { ...rest, ...(dates ? { dates: Object.fromEntries(Object.entries(dates).filter(([, v]) => v)) } : {}), ...(look !== undefined ? { look: cleanLook(look, festival(e.key)?.look ?? OWN_EVENT_LOOK) as object } : {}), version: { increment: 1 } } });
    await this.design.version(u, "EVENT", id, s.version, s.name, b.enabled !== undefined && b.enabled !== e.enabled ? (b.enabled ? "ENABLED" : "DISABLED") : "SAVED", toOrgEvent(s)); await this.audit.log(u, "design.event_saved", { entityType: "DesignEvent", entityId: id, details: { name: s.name, enabled: s.enabled } }); await this.design.changed(this.tid(u)); return { ok: true, clashes: s.enabled ? await this.clash(this.tid(u), id) : [] };
  }
  /** Switches the events of the chosen regions on or off together. */
  @Post("events/bulk")
  @HttpCode(200)
  async bulk(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.design.needSuper(u, "Only Super Admins plan events"); const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(300), enabled: z.boolean() }), body); const r = await this.prisma.designEvent.updateMany({ where: { tenantId: this.tid(u), id: { in: b.ids } }, data: { enabled: b.enabled } });
    await this.audit.log(u, "design.events_switched", { details: { events: r.count, enabled: b.enabled } }); await this.design.changed(this.tid(u)); return { changed: r.count };
  }
  /** A library event gets its original dates and look back; an own event is removed. */
  @Delete("events/:id")
  async removeEvent(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    this.design.needSuper(u, "Only Super Admins plan events"); const e = await this.prisma.designEvent.findFirst({ where: { id, tenantId: this.tid(u) } }); if (!e) throw new NotFoundException("Event not found"); const lib = FESTIVALS.find((f) => f.key === e.key); await this.design.version(u, "EVENT", id, e.version, e.name, lib ? "RESET" : "DELETED", toOrgEvent(e));
    if (lib) await this.prisma.designEvent.update({ where: { id }, data: { name: lib.name, category: lib.category, region: lib.region, before: lib.before, after: lib.after, startTime: "00:00", endTime: "00:00", dates: {}, priority: EVENT_PRIORITY[lib.category], effect: lib.look.effect, animation: true, look: lib.look as object, version: { increment: 1 } } }); else await this.prisma.designEvent.delete({ where: { id } });
    await this.design.changed(this.tid(u)); return { ok: true, reset: !!lib };
  }

  /** Shows an event now, by hand, until a time or until it is ended. */
  @Post("events/:id/activate")
  @HttpCode(200)
  async activate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.design.needSuper(u, "Only Super Admins activate events"); const b = parse(z.object({ until: z.coerce.date().nullable().optional() }), body ?? {}); if (b.until && b.until <= new Date()) throw new BadRequestException("Choose an end in the future"); const e = await this.prisma.designEvent.findFirst({ where: { id, tenantId: this.tid(u) } }); if (!e) throw new NotFoundException("Event not found");
    if (!e.enabled) await this.prisma.designEvent.update({ where: { id }, data: { enabled: true } });
    await this.design.save(u, (d) => { d.seasonal.on = true; d.seasonal.mode = "MANUAL"; d.seasonal.manualEventId = id; d.seasonal.manualUntil = b.until?.toISOString() ?? null; }, `${e.name} shown by hand`, "ACTIVATED"); await this.audit.log(u, "design.event_activated", { entityType: "DesignEvent", entityId: id, details: { name: e.name, until: b.until } }); return { ok: true };
  }
  /** Back to the normal appearance: at once, and either following the calendar again or without seasonal looks. */
  @Post("events/normal")
  @HttpCode(200)
  async normal(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.design.needSuper(u, "Only Super Admins change seasonal looks"); const b = parse(z.object({ calendar: z.boolean().default(false) }), body ?? {}); await this.design.save(u, (d) => { d.seasonal.on = b.calendar; d.seasonal.mode = "AUTO"; d.seasonal.manualEventId = null; d.seasonal.manualUntil = null; }, b.calendar ? "Seasonal looks follow the calendar" : "Back to the default theme", "RESTORED"); await this.audit.log(u, b.calendar ? "design.calendar_on" : "design.default_restored", {}); return { ok: true };
  }

  // ------------------------------------------------------------------ schedules

  @Get("schedules")
  async schedules(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u); const now = new Date(); const rows = await this.prisma.designSchedule.findMany({ where: { tenantId }, orderBy: { startsAt: "asc" } }); const templates = await this.prisma.mailTemplate.findMany({ where: { tenantId, scope: "ORG", publishAt: { not: null } }, select: { id: true, name: true, publishAt: true, status: true } });
    const own = await this.prisma.appTheme.findMany({ where: { tenantId, ownerId: null, archivedAt: null }, select: { id: true, name: true, status: true } }); const mails = await this.prisma.mailTemplate.findMany({ where: { tenantId, scope: "ORG", status: "PUBLISHED", active: true, activity: { not: null } }, select: { id: true, name: true, activity: true } });
    return { rows: rows.map((s) => { const p = period(s, now); const cur = p.find((x) => x.start <= now && (!x.end || x.end > now)); const next = p.find((x) => x.start > now); return { ...s, target: s.kind === "THEME" ? appTheme(s.targetId)?.name ?? own.find((t) => t.id === s.targetId)?.name ?? null : mails.find((t) => t.id === s.targetId)?.name ?? null, state: !s.enabled ? "OFF" : cur ? "RUNNING" : next ? "PLANNED" : "ENDED", currentEnd: cur?.end ?? null, nextStart: next?.start ?? null }; }), templates, themes: [...APP_THEMES.map((t) => ({ id: t.key, name: t.name })), ...own.filter((t) => t.status === "PUBLISHED").map((t) => ({ id: t.id, name: t.name }))], mails, timezone: (await this.design.settings(tenantId)).seasonal.timezone, super: this.design.isSuper(u) };
  }
  private async scheduleInput(u: AuthUser, body: unknown, id?: string) {
    this.design.needSuper(u, "Only Super Admins plan changes"); const tenantId = this.tid(u);
    const b = parse(z.object({ kind: z.enum(["THEME", "EMAIL_DEFAULT"]), name: z.string().trim().min(2, "Name the schedule").max(80), targetId: z.string().max(60), activity: z.string().max(60).nullable().optional(), startsAt: z.coerce.date(), endsAt: z.coerce.date().nullable().optional(), yearly: z.boolean().default(false), priority: z.number().int().min(1).max(1000).default(100), enabled: z.boolean().default(true) }), body);
    if (b.endsAt && b.endsAt <= b.startsAt) throw new BadRequestException("The end must be after the start"); if (b.yearly && !b.endsAt) throw new BadRequestException("A schedule that comes back every year needs an end"); if (b.yearly && +b.endsAt! - +b.startsAt > 360 * 86400_000) throw new BadRequestException("A yearly schedule can last at most 360 days");
    if (b.kind === "THEME" ? !(await this.design.themeByRef(tenantId, b.targetId)) : !(await this.prisma.mailTemplate.findFirst({ where: { id: b.targetId, tenantId, scope: "ORG", status: "PUBLISHED" } }))) throw new BadRequestException(b.kind === "THEME" ? "Choose a published theme" : "Choose a published template"); if (b.kind === "EMAIL_DEFAULT" && !emailActivity(b.activity)) throw new BadRequestException("Choose the activity");
    if (b.enabled) {
      const others = await this.prisma.designSchedule.findMany({ where: { tenantId, kind: b.kind, enabled: true, priority: b.priority, ...(id ? { id: { not: id } } : {}), ...(b.kind === "EMAIL_DEFAULT" ? { activity: b.activity } : {}) } }); const me = { startsAt: b.startsAt, endsAt: b.endsAt ?? null, yearly: b.yearly };
      const spans = (s: Pick<DesignSchedule, "startsAt" | "endsAt" | "yearly">, at: Date) => period(s, at); const hit = others.find((o) => [0, 1, 2].some((n) => { const at = new Date(Date.UTC(Math.max(b.startsAt.getUTCFullYear(), o.startsAt.getUTCFullYear()) + n, 6, 1)); return spans(me, at).some((x) => spans(o, at).some((y) => x.start < (y.end ?? new Date(8.64e15)) && y.start < (x.end ?? new Date(8.64e15)))); }));
      if (hit) throw new BadRequestException({ message: `This overlaps "${hit.name}" with the same priority. Change the dates or give one of them a higher priority.`, conflict: hit.id });
    }
    return { ...b, activity: b.kind === "EMAIL_DEFAULT" ? b.activity : null, endsAt: b.endsAt ?? null };
  }
  @Post("schedules")
  async createSchedule(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = await this.scheduleInput(u, body); const s = await this.prisma.designSchedule.create({ data: { ...b, tenantId: this.tid(u), createdById: u.id } }); await this.audit.log(u, "design.schedule_created", { entityType: "DesignSchedule", entityId: s.id, details: { name: s.name } }); await this.design.changed(this.tid(u)); return { id: s.id }; }
  @Put("schedules/:id")
  async saveSchedule(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { const b = await this.scheduleInput(u, body, id); const r = await this.prisma.designSchedule.updateMany({ where: { id, tenantId: this.tid(u) }, data: b }); if (!r.count) throw new NotFoundException("Schedule not found"); await this.audit.log(u, "design.schedule_saved", { entityType: "DesignSchedule", entityId: id, details: { name: b.name, enabled: b.enabled } }); await this.design.changed(this.tid(u)); return { ok: true }; }
  @Delete("schedules/:id")
  async removeSchedule(@CurrentUser() u: AuthUser, @Param("id") id: string) { this.design.needSuper(u, "Only Super Admins plan changes"); const r = await this.prisma.designSchedule.deleteMany({ where: { id, tenantId: this.tid(u) } }); if (!r.count) throw new NotFoundException("Schedule not found"); await this.audit.log(u, "design.schedule_removed", { entityType: "DesignSchedule", entityId: id }); await this.design.changed(this.tid(u)); return { ok: true }; }

  // ------------------------------------------------------------------ shared parts and signatures

  @Get("components")
  async componentsList(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u); const rows = await this.prisma.designComponent.findMany({ where: { tenantId, archivedAt: null }, orderBy: { name: "asc" } }); const mails = await this.prisma.mailTemplate.findMany({ where: { tenantId, design: { not: null } }, select: { id: true, name: true, doc: true } }); const text = mails.map((m) => ({ id: m.id, name: m.name, doc: m.doc as unknown as EmailDoc | null }));
    const uses = (id: string) => text.flatMap((t) => { const d = t.doc; if (!d) return []; const blocks = d.blocks.filter((b) => b.component === id); const frame = d.settings.headerComponent === id || d.settings.footerComponent === id; return blocks.length || frame ? [{ id: t.id, name: t.name, own: !frame && blocks.every((b) => b.detached) }] : []; });
    return { rows: rows.map((r) => ({ ...r, uses: uses(r.id) })), kinds: COMPONENT_KINDS, manages: this.design.manages(u) };
  }
  private componentSchema = z.object({ kind: z.enum(Object.keys(COMPONENT_KINDS) as [string, ...string[]]), name: z.string().trim().min(2, "Name the component").max(80), data: z.record(z.string(), z.unknown()), note: z.string().max(200).optional() });
  private cleanComponent(kind: string, data: Record<string, unknown>) {
    if (JSON.stringify(data).length > 60_000) throw new BadRequestException("This component is too large");
    if (kind === "HEADER" || kind === "FOOTER") { const s = (data.settings ?? {}) as Record<string, unknown>; const keep = kind === "HEADER" ? ["headerHeight", "headerAlign", "tagline"] : ["footerText", "social"]; return { settings: Object.fromEntries(Object.entries(s).filter(([k]) => keep.includes(k))) }; }
    if (kind === "SIGNATURE") { const d = data as Partial<SignatureComponent>; if (!SIGNATURE_LAYOUTS.some((l) => l.key === d.layout)) throw new BadRequestException("Choose a signature layout"); return { layout: d.layout, color: /^#[0-9a-f]{6}$/i.test(d.color ?? "") ? d.color : "#ea580c", fields: Object.fromEntries(Object.entries(d.fields ?? {}).filter(([k, v]) => (SIGNATURE_FIELDS as readonly string[]).includes(k) || ["logoUrl", "bannerUrl", "bannerHref"].includes(k) ? typeof v === "string" : false).map(([k, v]) => [k, String(v).slice(0, 1000)])), allowed: (d.allowed ?? []).filter((k) => (SIGNATURE_FIELDS as readonly string[]).includes(k)), social: (d.social ?? []).slice(0, 8), isDefault: d.isDefault === true }; }
    if (kind === "DOC_HEADER") { const s = (data.settings ?? {}) as Record<string, unknown>; return { settings: Object.fromEntries(Object.entries(s).filter(([k]) => ["design", "accent", "logo", "footer", "pages", "font", "size"].includes(k))) }; }
    const b = data.block as { kind?: string; data?: object; style?: object } | undefined; if (!b?.kind || !b.data) throw new BadRequestException("The component has no content"); return { block: { id: "c", kind: b.kind, data: b.data, style: b.style ?? {} } };
  }
  @Post("components")
  async createComponent(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    if (!this.design.manages(u)) throw new ForbiddenException("Only Super Admins create shared parts"); const b = parse(this.componentSchema, body); const data = this.cleanComponent(b.kind, b.data); const c = await this.prisma.designComponent.create({ data: { tenantId: this.tid(u), kind: b.kind, name: b.name, data: data as object, createdById: u.id } });
    if (b.kind === "SIGNATURE" && (data as SignatureComponent).isDefault) await this.onlyDefault(this.tid(u), c.id); await this.design.version(u, "COMPONENT", c.id, 1, c.name, "CREATED", { kind: c.kind, name: c.name, data }, b.note); await this.audit.log(u, "design.component_created", { entityType: "DesignComponent", entityId: c.id, details: { name: c.name, kind: c.kind } }); return { id: c.id };
  }
  private async onlyDefault(tenantId: string, id: string) { for (const c of await this.prisma.designComponent.findMany({ where: { tenantId, kind: "SIGNATURE", id: { not: id } } })) if ((c.data as SignatureComponent).isDefault) await this.prisma.designComponent.update({ where: { id: c.id }, data: { data: { ...(c.data as object), isDefault: false } } }); }
  /** The change reaches every template that is linked to the part; templates with their own version of it keep it. */
  @Put("components/:id")
  async saveComponent(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    if (!this.design.manages(u)) throw new ForbiddenException("Only Super Admins change shared parts"); const c = await this.prisma.designComponent.findFirst({ where: { id, tenantId: this.tid(u), archivedAt: null } }); if (!c) throw new NotFoundException("Component not found"); const b = parse(this.componentSchema, { ...(body as object), kind: c.kind }); const data = this.cleanComponent(c.kind, b.data);
    const s = await this.prisma.designComponent.update({ where: { id }, data: { name: b.name, data: data as object, version: { increment: 1 } } }); if (c.kind === "SIGNATURE" && (data as SignatureComponent).isDefault) await this.onlyDefault(this.tid(u), id); const updated = c.kind === "SIGNATURE" ? 0 : await this.design.refreshTemplates(this.tid(u), id);
    await this.design.version(u, "COMPONENT", id, s.version, s.name, "SAVED", { kind: c.kind, name: s.name, data }, b.note); await this.audit.log(u, "design.component_saved", { entityType: "DesignComponent", entityId: id, details: { name: s.name, templates: updated } }); return { ok: true, updated };
  }
  /** Templates keep the last look of a removed part as their own. */
  @Delete("components/:id")
  async removeComponent(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    if (!this.design.manages(u)) throw new ForbiddenException("Only Super Admins remove shared parts"); const c = await this.prisma.designComponent.findFirst({ where: { id, tenantId: this.tid(u), archivedAt: null } }); if (!c) throw new NotFoundException("Component not found"); const v = (c.data as { block?: { kind: string; data: object; style: object }; settings?: object }) ?? {};
    for (const t of await this.prisma.mailTemplate.findMany({ where: { tenantId: this.tid(u), design: { not: null } } })) {
      const fix = (d: EmailDoc | null | undefined) => { if (!d) return null; const s = { ...d.settings }; let hit = false; for (const k of ["headerComponent", "footerComponent"] as const) if (s[k] === id) { Object.assign(s, v.settings ?? {}); delete s[k]; hit = true; } const blocks = d.blocks.map((b) => { if (b.component !== id) return b; hit = true; const { component: _c, detached, ...own } = b; return detached || !v.block ? own : { ...own, kind: v.block.kind, data: v.block.data, style: v.block.style }; }); return hit ? { ...d, settings: s, blocks } : null; };
      const doc = fix(t.doc as unknown as EmailDoc | null); const draft = t.draft as unknown as { doc?: EmailDoc } | null; const dd = fix(draft?.doc); if (doc || dd) await this.prisma.mailTemplate.update({ where: { id: t.id }, data: { ...(doc ? { doc: doc as object } : {}), ...(dd ? { draft: { ...draft, doc: dd } as object } : {}) } });
    }
    await this.prisma.designComponent.update({ where: { id }, data: { archivedAt: new Date() } }); await this.design.version(u, "COMPONENT", id, c.version, c.name, "ARCHIVED", { kind: c.kind, name: c.name, data: c.data }); return { ok: true };
  }

  /** The standard signature of the organisation, filled with the person's details and the fields they may change. */
  @Get("signature")
  async signature(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.designComponent.findMany({ where: { tenantId: this.tid(u), kind: "SIGNATURE", archivedAt: null }, orderBy: { name: "asc" } }); const me = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { name: true, title: true, department: true, email: true, phone: true, preferences: true } }); const mine = ((me.preferences as { designSignature?: { id?: string; fields?: Record<string, string> } }).designSignature) ?? {}; const current = await this.prisma.mailUserSettings.findUnique({ where: { userId: u.id }, select: { signatureHtml: true } });
    return { designs: rows.map((r) => ({ id: r.id, name: r.name, ...(r.data as SignatureComponent) })), chosen: mine.id ?? rows.find((r) => (r.data as SignatureComponent).isDefault)?.id ?? null, fields: mine.fields ?? {}, me: { name: me.name, designation: me.title ?? "", department: me.department ?? "", email: me.email, phone: me.phone ?? "", company: (await this.design.brand(this.tid(u))).name ?? "" }, inUse: current?.signatureHtml ?? null, may: await this.design.may(u, "personalSignature") };
  }
  @Put("signature")
  async saveSignature(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    await this.design.need(u, "personalSignature", "Your organisation has not allowed you to change your signature"); const b = parse(z.object({ id: z.string().uuid(), fields: z.record(z.string(), z.string().max(1000)) }), body); const c = await this.prisma.designComponent.findFirst({ where: { id: b.id, tenantId: this.tid(u), kind: "SIGNATURE", archivedAt: null } }); if (!c) throw new NotFoundException("Signature design not found"); const d = c.data as SignatureComponent; const s = await this.signature(u);
    // Only fields the organisation opened are taken from the person; everything else comes from the standard design.
    const fields = Object.fromEntries(Object.entries(b.fields).filter(([k]) => d.allowed.includes(k)));
    const html = sanitizeMailHtml(this.signatureHtml(d, { ...s.me, ...fields })); await this.prisma.mailUserSettings.upsert({ where: { userId: u.id }, create: { userId: u.id, tenantId: this.tid(u), signatureHtml: html }, update: { signatureHtml: html } }); const p = (await this.me(u.id)).preferences as object; await this.prisma.user.update({ where: { id: u.id }, data: { preferences: { ...p, designSignature: { id: b.id, fields } } } }); await this.audit.log(u, "design.signature_saved", { details: { design: c.name } }); return { ok: true, html };
  }
  private signatureHtml(d: SignatureComponent, mine: Record<string, string>) {
    const v = { ...mine, ...Object.fromEntries(Object.entries(d.fields).filter(([k, x]) => x && !(d.allowed.includes(k) && mine[k]))) } as Record<string, string>; const data: SignatureData = { name: v.name || mine.name, designation: [v.designation, v.department].filter(Boolean).join(", ") || undefined, company: v.company, email: v.email, phone: [v.phone, v.mobile].filter(Boolean).join(" / ") || undefined, website: v.website, logoUrl: v.logoUrl, photoUrl: v.photoUrl, handwrittenUrl: v.handwrittenUrl, bannerUrl: v.bannerUrl, bannerHref: v.bannerHref, social: d.social ?? [], disclaimer: v.disclaimer };
    return renderSignatureHtml(data, d.layout as SignatureLayout, d.color, process.env.WEB_ORIGIN ?? "http://localhost:3000");
  }

  // ------------------------------------------------------------------ history

  @Get("history")
  async history(@CurrentUser() u: AuthUser, @Query() q: Record<string, string | undefined>) {
    const own = this.design.manages(u) ? {} : { OR: [{ byId: u.id }, { entity: "EMAIL", entityId: { in: (await this.prisma.mailTemplate.findMany({ where: { tenantId: this.tid(u), editorIds: { has: u.id } }, select: { id: true } })).map((t) => t.id) } }] };
    return { rows: await this.design.history(this.tid(u), { AND: [own], ...(q.entity ? { entity: q.entity } : {}), ...(q.entityId ? { entityId: q.entityId } : {}), ...(q.q ? { name: { contains: q.q.slice(0, 100), mode: "insensitive" as const } } : {}), ...(q.from ? { at: { gte: new Date(q.from) } } : {}) }, Math.min(300, Number(q.take) || 150)), manages: this.design.manages(u), super: this.design.isSuper(u) };
  }
  /** The mail delivery log of designed templates and automatic rules. */
  @Get("deliveries")
  async deliveries(@CurrentUser() u: AuthUser) {
    if (!this.design.manages(u)) throw new ForbiddenException("Only Super Admins see all deliveries"); const rows = await this.prisma.emailLog.findMany({ where: { tenantId: this.tid(u), templateId: { not: null }, kind: { not: "ACCOUNT" } }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, templateId: true, kind: true, status: true, to: true, subject: true, error: true, createdAt: true, sentAt: true } }); const t = new Map((await this.prisma.mailTemplate.findMany({ where: { id: { in: rows.map((r) => r.templateId as string) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name])); return rows.map((r) => ({ ...r, template: t.get(r.templateId as string) ?? null }));
  }
  @Get("history/:id")
  async oneVersion(@CurrentUser() u: AuthUser, @Param("id") id: string) { const v = await this.design.versionData(this.tid(u), id); if (!this.design.manages(u) && v.byId !== u.id) throw new ForbiddenException("Only Super Admins see this version"); return v; }

  /** Brings an earlier state back as a new version; nothing in the history is lost. */
  @Post("history/:id/restore")
  @HttpCode(200)
  async restore(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const v = await this.design.versionData(this.tid(u), id); const tenantId = this.tid(u); const d = v.data as Record<string, unknown>; const note = `Version ${v.version} of ${v.at.toISOString().slice(0, 16).replace("T", " ")} UTC`; const gone = () => { throw new NotFoundException("This item no longer exists"); };
    if (v.entity === "EMAIL") {
      if (!this.design.manages(u) && v.byId !== u.id) throw new ForbiddenException("Only Super Admins restore templates"); const t = await this.prisma.mailTemplate.findFirst({ where: { id: v.entityId, tenantId } }); if (!d.html || !d.subject) throw new BadRequestException("This version has no content"); const doc = d.doc as EmailDoc | null; const html = doc ? await this.design.render(tenantId, doc) : String(d.html); const content = { name: String(d.name), subject: String(d.subject), doc, html };
      if (t && t.scope === "USER" && t.ownerUserId !== u.id) throw new ForbiddenException("This is a personal template of someone else");
      if (!t) { const n = await this.prisma.mailTemplate.create({ data: { id: v.entityId, tenantId, name: content.name, subject: content.subject, html, ...(doc ? { doc: doc as object, design: doc.design } : {}), activity: (d.activity as string) ?? null, folder: (d.folder as string) ?? "CUSTOM", category: "GENERAL", scope: d.scope === "USER" || !this.design.manages(u) ? "USER" : "ORG", ownerUserId: d.scope === "USER" || !this.design.manages(u) ? u.id : null, status: "DRAFT", active: false, createdById: u.id, version: v.version + 1 } }); await this.design.version(u, "EMAIL", n.id, n.version, n.name, "RESTORED", content, note); return { ok: true, status: "DRAFT" }; }
      // A published template goes back to the earlier version at once: that is what a rollback is for.
      const s = await this.prisma.mailTemplate.update({ where: { id: t.id }, data: { name: content.name, subject: content.subject, html, ...(doc ? { doc: doc as object, design: doc.design } : {}), draft: undefined, version: { increment: 1 }, updatedById: u.id, ...(t.status === "ARCHIVED" ? { status: "DRAFT", archivedAt: null } : {}) } }); await this.prisma.$executeRaw`UPDATE "MailTemplate" SET "draft" = NULL WHERE id = ${t.id}`; await this.design.version(u, "EMAIL", t.id, s.version, s.name, "RESTORED", content, note);
    } else if (v.entity === "THEME") { const t = await this.prisma.appTheme.findFirst({ where: { id: v.entityId, tenantId } }); if (!t) return gone(); if (t.ownerId !== u.id) this.design.needSuper(u); const s = await this.prisma.appTheme.update({ where: { id: t.id }, data: { name: String(d.name), spec: cleanTheme(d.spec) as object, archivedAt: null, version: { increment: 1 } } }); await this.design.version(u, "THEME", t.id, s.version, s.name, "RESTORED", d, note); await this.design.changed(tenantId); }
    else if (v.entity === "SETTINGS") { this.design.needSuper(u); await this.design.save(u, (x) => Object.assign(x, d), note, "RESTORED"); }
    else if (v.entity === "BRANDING") { this.design.needSuper(u); await this.prisma.tenant.update({ where: { id: tenantId }, data: { branding: d as object } }); const n = await this.prisma.designVersion.count({ where: { tenantId, entity: "BRANDING" } }); await this.design.version(u, "BRANDING", tenantId, n + 1, "Branding", "RESTORED", d, note); await this.design.refreshTemplates(tenantId); await this.design.changed(tenantId); }
    else if (v.entity === "EVENT") { this.design.needSuper(u); const { id: _i, key: _k, look, ...rest } = d as Record<string, unknown> & { look?: unknown }; const keep = Object.fromEntries(Object.entries(rest).filter(([k]) => ["name", "category", "region", "enabled", "annual", "dates", "before", "after", "startTime", "endTime", "priority", "effect", "animation"].includes(k))); const e = await this.prisma.designEvent.findFirst({ where: { id: v.entityId, tenantId } }); const s = e ? await this.prisma.designEvent.update({ where: { id: e.id }, data: { ...keep, look: look as object, version: { increment: 1 } } }) : await this.prisma.designEvent.create({ data: { ...(keep as { name: string; category: string }), id: v.entityId, tenantId, look: look as object, createdById: u.id, version: v.version + 1 } }); await this.design.version(u, "EVENT", s.id, s.version, s.name, "RESTORED", d, note); await this.design.changed(tenantId); }
    else if (v.entity === "COMPONENT") { if (!this.design.manages(u)) throw new ForbiddenException("Only Super Admins restore shared parts"); const c = await this.prisma.designComponent.findFirst({ where: { id: v.entityId, tenantId } }); if (!c) return gone(); const s = await this.prisma.designComponent.update({ where: { id: c.id }, data: { name: String(d.name), data: d.data as object, archivedAt: null, version: { increment: 1 } } }); await this.design.refreshTemplates(tenantId, c.id); await this.design.version(u, "COMPONENT", c.id, s.version, s.name, "RESTORED", d, note); }
    else if (v.entity === "DOCUMENT") { const c = await this.prisma.designDocument.findFirst({ where: { id: v.entityId, tenantId } }); if (!c) return gone(); if (c.ownerId !== u.id && !this.design.manages(u)) throw new ForbiddenException("Only Super Admins restore documents of the organisation"); const s = await this.prisma.designDocument.update({ where: { id: c.id }, data: { name: String(d.name), spec: d.spec as object, version: { increment: 1 }, ...(c.status === "ARCHIVED" ? { status: "DRAFT" } : {}) } }); await this.design.version(u, "DOCUMENT", c.id, s.version, s.name, "RESTORED", d, note); }
    await this.audit.log(u, "design.version_restored", { entityType: v.entity, entityId: v.entityId, details: { name: v.name, version: v.version } }); return { ok: true };
  }
}
