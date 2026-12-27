import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { DesignEvent, DesignSchedule, MailTemplate, Prisma } from "@prisma/client";
import {
  EMAIL_ACTIVITIES, EVENT_PRIORITY, FESTIVALS, OWN_EVENT_LOOK, SIGNATURE, activeOccurrence, appTheme, cleanLook, cleanTheme, festival, localParts, nextChange, renderEmailDoc,
  type ComponentMap, type EffectSettings, type EmailBrand, type EmailDoc, type FestivalLook, type OrgEvent, type ThemeSpec,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { EventsService } from "../realtime/events.service";
import { can, type AuthUser } from "../common/context";
import { sanitizeMailHtml } from "../smtp/sanitize";
import { cleanDesign, type DesignData, type Right } from "./settings";

export type VersionedEntity = "EMAIL" | "THEME" | "EVENT" | "COMPONENT" | "DOCUMENT" | "SETTINGS" | "BRANDING";
export interface LookEvent { id: string; key: string | null; name: string; look: FestivalLook; effect: string; animation: boolean; day: string; endsAt: string }
export interface Look {
  /** null: the original SampBidX appearance with the person's own palette */
  theme: { ref: string; name: string; spec: ThemeSpec } | null; themeSource: "SCHEDULE" | "ORG" | "TEAM" | "PERSONAL" | "DEFAULT";
  effects: EffectSettings; seasonalEffects: boolean; event: LookEvent | null; mode: DesignData["theme"]["mode"]; mayChoose: boolean; /** When the browser should ask again */ nextChangeAt: string | null;
}
interface Loaded { at: number; data: DesignData; version: number; events: OrgEvent[]; manual: OrgEvent | null; schedules: DesignSchedule[] }

/** A planned period in the year around `now`, moved to that year when it comes back every year. */
export function period(s: Pick<DesignSchedule, "startsAt" | "endsAt" | "yearly">, now: Date): { start: Date; end: Date | null }[] {
  if (!s.yearly) return [{ start: s.startsAt, end: s.endsAt }];
  const out: { start: Date; end: Date | null }[] = []; const base = now.getUTCFullYear() - s.startsAt.getUTCFullYear();
  for (const n of [base - 1, base, base + 1]) {
    if (n < 0) continue;
    // 29 February becomes 28 February in other years.
    const move = (d: Date) => { const x = new Date(d); x.setUTCFullYear(d.getUTCFullYear() + n); if (x.getUTCMonth() !== d.getUTCMonth()) x.setUTCDate(0); return x; };
    out.push({ start: move(s.startsAt), end: s.endsAt ? move(s.endsAt) : null });
  }
  return out;
}
const runs = (s: DesignSchedule, now: Date) => period(s, now).some((p) => p.start <= now && (!p.end || p.end > now));

export const toOrgEvent = (e: DesignEvent): OrgEvent => ({
  id: e.id, key: e.key, name: e.name, category: e.category as OrgEvent["category"], region: e.region, enabled: e.enabled, annual: e.annual, dates: (e.dates ?? {}) as Record<string, string>, before: e.before, after: e.after,
  startTime: e.startTime, endTime: e.endTime, priority: e.priority, effect: e.effect, animation: e.animation, look: cleanLook(e.look, festival(e.key)?.look ?? OWN_EVENT_LOOK),
});

/** An event that a Super Admin started by hand and that has not ended. It need not be switched on in the calendar. */
const byHand = (l: Loaded, now: Date) => { const s = l.data.seasonal; return s.mode === "MANUAL" && !!l.manual && !(s.manualUntil && new Date(s.manualUntil) <= now); };

@Injectable()
export class DesignService {
  private cache = new Map<string, Loaded>();
  constructor(private prisma: PrismaService, private events: EventsService) {}

  // ------------------------------------------------------------------ settings

  async load(tenantId: string): Promise<Loaded> {
    const had = this.cache.get(tenantId); if (had && Date.now() - had.at < 30_000) return had;
    const [row, events, schedules] = await Promise.all([
      this.prisma.designSettings.findUnique({ where: { tenantId } }), this.prisma.designEvent.findMany({ where: { tenantId } }), this.prisma.designSchedule.findMany({ where: { tenantId, enabled: true } }),
    ]);
    const data = cleanDesign(row?.data); const all = events.map(toOrgEvent); const v = { at: Date.now(), data, version: row?.version ?? 0, events: all.filter((e) => e.enabled), manual: all.find((e) => e.id === data.seasonal.manualEventId) ?? null, schedules };
    if (this.cache.size > 5000) this.cache.clear();
    this.cache.set(tenantId, v); return v;
  }
  async settings(tenantId: string) { return (await this.load(tenantId)).data; }
  /** Everyone who is signed in gets the new appearance at once. */
  async changed(tenantId: string) {
    this.cache.delete(tenantId);
    const users = await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, select: { id: true } });
    this.events.publish(users.map((u) => u.id), "design.changed", {});
  }
  async save(u: AuthUser, change: (d: DesignData) => void, note: string, action = "SAVED"): Promise<DesignData> {
    const tenantId = u.tenantId as string;
    const { data, version } = await this.prisma.$transaction(async (tx) => {
      const row = await tx.designSettings.findUnique({ where: { tenantId } }); const data = cleanDesign(row?.data); change(data); const clean = cleanDesign(data);
      const saved = await tx.designSettings.upsert({ where: { tenantId }, create: { tenantId, data: clean as object, updatedById: u.id }, update: { data: clean as object, version: { increment: 1 }, updatedById: u.id } });
      return { data: clean, version: saved.version };
    });
    await this.version(u, "SETTINGS", tenantId, version, "Studio settings", action, data, note);
    await this.changed(tenantId); return data;
  }

  isSuper = (u: AuthUser) => u.level === "super";
  /** May change every template of the organisation */
  manages = (u: AuthUser) => u.level === "super" || can(u, "design_studio", "full");
  async may(u: AuthUser, right: Right) { if (this.manages(u)) return true; const r = (await this.settings(u.tenantId as string)).rights; return (u.level === "admin" ? r.admin : r.member)[right]; }
  async need(u: AuthUser, right: Right, message: string) { if (!(await this.may(u, right))) throw new ForbiddenException(message); }
  needSuper(u: AuthUser, what = "Only Super Admins can change the design of the organisation") { if (!this.isSuper(u)) throw new ForbiddenException(what); }

  // ------------------------------------------------------------------ appearance

  async themeByRef(tenantId: string, ref: string | null | undefined, userId?: string): Promise<{ ref: string; name: string; spec: ThemeSpec } | null> {
    if (!ref || ref === SIGNATURE) return null;
    const lib = appTheme(ref); if (lib) return { ref, name: lib.name, spec: cleanTheme(lib.spec) };
    const own = await this.prisma.appTheme.findFirst({ where: { id: ref, tenantId, archivedAt: null, OR: [{ ownerId: null, status: "PUBLISHED" }, ...(userId ? [{ ownerId: userId }] : [])] } });
    return own ? { ref, name: own.name, spec: cleanTheme(own.spec) } : null;
  }
  /** Whether a person may choose this theme for themselves. */
  approved(d: DesignData, ref: string) { return ref === SIGNATURE || !d.theme.approved || d.theme.approved.includes(ref); }

  currentEvent(l: Loaded, now: Date): LookEvent | null {
    const s = l.data.seasonal; if (!s.on) return null;
    const own = (e: OrgEvent) => ({ id: e.id, key: e.key, name: e.name, effect: e.effect || e.look.effect, animation: e.animation });
    const today = localParts(now, s.timezone).date; const words = (look: FestivalLook, day: string): FestivalLook => ({ ...look, greeting: look.greeting.replace(/\{\{year\}\}/g, String(Number(day.slice(0, 4)) + (day.slice(5) >= "12-28" ? 1 : 0))) });
    if (byHand(l, now)) { const e = l.manual!; return { ...own(e), look: words(e.look, today), day: today, endsAt: s.manualUntil ?? "" }; }
    if (s.mode === "MANUAL" && !s.follow) return null;
    const o = activeOccurrence(l.events, now, s.timezone);
    return o ? { ...own(o.event), look: words(o.event.look, o.day), day: o.day, endsAt: o.end.toISOString() } : null;
  }

  /** What one person sees now. Seasonal looks and planned themes are worked out here, on the server, and end by themselves. */
  async look(tenantId: string, who: { id: string; workspaceId?: string | null; preferences?: unknown } | null, now = new Date()): Promise<Look> {
    const l = await this.load(tenantId); const d = l.data;
    const planned = l.schedules.filter((s) => s.kind === "THEME" && runs(s, now)).sort((a, b) => b.priority - a.priority || +b.startsAt - +a.startsAt)[0];
    const own = (who?.preferences as { appTheme?: unknown } | undefined)?.appTheme; const mayChoose = d.theme.mode === "PERSONAL";
    let theme: Look["theme"] = null, themeSource: Look["themeSource"] = "DEFAULT"; let decided = false;
    if (planned) { theme = await this.themeByRef(tenantId, planned.targetId); decided = !!theme; if (decided) themeSource = "SCHEDULE"; }
    if (!decided && mayChoose && typeof own === "string") {
      if (own === SIGNATURE) { decided = true; themeSource = "PERSONAL"; }
      else if (this.approved(d, own) || !appTheme(own)) { theme = await this.themeByRef(tenantId, own, who?.id); if (theme) { decided = true; themeSource = "PERSONAL"; } }
    }
    if (!decided && d.theme.mode === "WORKSPACE" && who?.workspaceId && d.theme.teams[who.workspaceId]) { const ref = d.theme.teams[who.workspaceId]; theme = await this.themeByRef(tenantId, ref); if (theme || ref === SIGNATURE) { decided = true; themeSource = "TEAM"; } }
    if (!decided) { theme = await this.themeByRef(tenantId, d.theme.org); themeSource = theme ? "ORG" : "DEFAULT"; }
    const changes = [d.seasonal.on ? (byHand(l, now) ? (d.seasonal.manualUntil ? new Date(d.seasonal.manualUntil) : null) : d.seasonal.mode === "MANUAL" && !d.seasonal.follow ? null : nextChange(l.events, now, d.seasonal.timezone)) : null,
      ...l.schedules.filter((s) => s.kind === "THEME").flatMap((s) => period(s, now).flatMap((p) => [p.start, p.end]))].filter((x): x is Date => !!x && x > now).sort((a, b) => +a - +b);
    return { theme, themeSource, effects: d.effects, seasonalEffects: d.seasonal.effects, event: this.currentEvent(l, now), mode: d.theme.mode, mayChoose, nextChangeAt: changes[0]?.toISOString() ?? null };
  }

  // ------------------------------------------------------------------ e-mail templates

  /** The template a business activity uses now: a planned one during its period, else the default. */
  async defaultFor(tenantId: string, activity: string, now = new Date()): Promise<MailTemplate | null> {
    const l = await this.load(tenantId);
    const planned = l.schedules.filter((s) => s.kind === "EMAIL_DEFAULT" && s.activity === activity && runs(s, now)).sort((a, b) => b.priority - a.priority);
    for (const id of [...planned.map((s) => s.targetId), l.data.defaults[activity]]) {
      if (!id) continue; const t = await this.prisma.mailTemplate.findFirst({ where: { id, tenantId, scope: "ORG", status: "PUBLISHED", active: true } }); if (t) return t;
    }
    return null;
  }
  /** The design chosen for a built-in account e-mail. */
  async systemTemplate(tenantId: string, key: string) { const a = EMAIL_ACTIVITIES.find((x) => x.systemKey === key); return a ? { activity: a, template: await this.defaultFor(tenantId, a.key) } : null; }

  async brand(tenantId: string): Promise<EmailBrand> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, branding: true } }); const b = (t.branding ?? {}) as { displayName?: string; accent?: string; secondary?: string; social?: EmailBrand["social"] };
    return { name: b.displayName || t.name, accent: b.accent || undefined, secondary: b.secondary || undefined, social: Array.isArray(b.social) ? b.social : [] };
  }
  async components(tenantId: string): Promise<ComponentMap> {
    const rows = await this.prisma.designComponent.findMany({ where: { tenantId, archivedAt: null } }); return Object.fromEntries(rows.map((c) => [c.id, { kind: c.kind, data: c.data as Record<string, unknown> }]));
  }
  async render(tenantId: string, doc: EmailDoc, ready?: { brand: EmailBrand; components: ComponentMap }) {
    const brand = ready?.brand ?? (await this.brand(tenantId)), components = ready?.components ?? (await this.components(tenantId));
    return sanitizeMailHtml(renderEmailDoc(doc, brand, { components }));
  }
  /** After a change of the branding or of a shared part: every designed template is made again. Own versions of a part stay. */
  async refreshTemplates(tenantId: string, only?: string) {
    const rows = await this.prisma.mailTemplate.findMany({ where: { tenantId, design: { not: null } } }); const ready = { brand: await this.brand(tenantId), components: await this.components(tenantId) }; let n = 0;
    for (const t of rows) {
      if (!t.doc || (only && !JSON.stringify(t.doc).includes(only))) continue;
      const html = await this.render(tenantId, t.doc as unknown as EmailDoc, ready); if (html !== t.html) { await this.prisma.mailTemplate.update({ where: { id: t.id }, data: { html } }); n++; }
    }
    return n;
  }

  // ------------------------------------------------------------------ history

  /** Keeps the earlier branding in the history and makes every linked e-mail template again. */
  async brandingChanged(u: Pick<AuthUser, "id">, tenantId: string, branding: unknown) {
    const n = await this.prisma.designVersion.count({ where: { tenantId, entity: "BRANDING" } });
    await this.version(u, "BRANDING", tenantId, n + 1, "Branding", "SAVED", branding, null, tenantId); await this.refreshTemplates(tenantId);
  }
  async version(u: Pick<AuthUser, "id"> | null, entity: VersionedEntity, entityId: string, version: number, name: string, action: string, data: unknown, note?: string | null, tenantId?: string) {
    await this.prisma.designVersion.create({ data: { tenantId: tenantId ?? ((u as AuthUser).tenantId as string), entity, entityId, version, name, action, note: note ?? null, data: JSON.parse(JSON.stringify(data ?? {})) as Prisma.InputJsonValue, byId: u?.id ?? null } });
  }
  async history(tenantId: string, where: Prisma.DesignVersionWhereInput, take = 100) {
    const rows = await this.prisma.designVersion.findMany({ where: { tenantId, ...where }, orderBy: [{ at: "desc" }], take, select: { id: true, entity: true, entityId: true, version: true, name: true, action: true, note: true, byId: true, at: true } });
    const names = await this.names(rows.map((r) => r.byId)); return rows.map((r) => ({ ...r, by: r.byId ? names[r.byId] ?? null : "SampBidX" }));
  }
  async names(ids: (string | null | undefined)[]) { const x = [...new Set(ids.filter((i): i is string => !!i))]; return Object.fromEntries((await this.prisma.user.findMany({ where: { id: { in: x } }, select: { id: true, name: true } })).map((u) => [u.id, u.name])) as Record<string, string>; }
  async versionData(tenantId: string, id: string) { const v = await this.prisma.designVersion.findFirst({ where: { id, tenantId } }); if (!v) throw new NotFoundException("Version not found"); return v; }

  // ------------------------------------------------------------------ events

  /** Every library event has a row, switched off, so that it can be planned and changed. */
  async allEvents(tenantId: string, userId: string) {
    let rows = await this.prisma.designEvent.findMany({ where: { tenantId } }); const have = new Set(rows.map((r) => r.key)); const missing = FESTIVALS.filter((f) => !have.has(f.key));
    if (missing.length) {
      await this.prisma.designEvent.createMany({ skipDuplicates: true, data: missing.map((f) => ({ tenantId, key: f.key, name: f.name, category: f.category, region: f.region, before: f.before, after: f.after, priority: EVENT_PRIORITY[f.category], effect: f.look.effect, look: f.look as object, createdById: userId })) });
      rows = await this.prisma.designEvent.findMany({ where: { tenantId } });
    }
    return rows;
  }
}
