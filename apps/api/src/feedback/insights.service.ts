import { ForbiddenException, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { FEEDBACK_DONE, feedbackWords, isNegative, isPositive, similarity, statusKeys, statusOf, type FeedbackConfig, type FeedbackPart, type FeedbackStage } from "@sampbidx/core";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { parse } from "../common/zod";
import { FeedbackService, FILTER, type Filter } from "./feedback.service";
import { FeedbackSettingsService } from "./settings.service";

const HOUR = 3600_000; const avg = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null); const round = (n: number | null, d = 1) => (n === null ? null : Math.round(n * 10 ** d) / 10 ** d); const month = (d: Date) => d.toISOString().slice(0, 7);
const LEAN = { id: true, ref: true, title: true, category: true, kind: true, module: true, priority: true, rating: true, status: true, tenantId: true, tenantName: true, topicId: true, createdAt: true, resolvedAt: true, closedAt: true, firstResponseAt: true } as const;
type Lean = Prisma.FeedbackGetPayload<{ select: typeof LEAN }>;
export interface Group { key: string; title: string; count: number; companies: number; open: number; topicId: string | null; /** Grouped by the program because the words are alike; nobody confirmed it */ suggested: boolean; items: { id: string; ref: string; title: string }[] }

/** Figures about feedback. Everything is counted from the submissions at the moment of asking; without submissions there is no figure. */
@Injectable()
export class FeedbackInsights {
  constructor(private prisma: PrismaService, private settings: FeedbackSettingsService, private svc: FeedbackService) {}

  private async rows(u: AuthUser, query: unknown) {
    const q = parse(FILTER, query) as Filter, x = await this.settings.config(), s = await this.svc.scope(u); if (s.side === "COMPANY" && !x.dashboard.company) throw new ForbiddenException("The Console Admin keeps these figures for itself");
    const rows = await this.prisma.feedback.findMany({ where: { AND: [s.where, this.svc.where(q, x, s.side)] }, select: LEAN, orderBy: { createdAt: "desc" } }); return { q, x, side: s.side, rows };
  }
  private stage(x: FeedbackConfig, r: Lean): FeedbackStage { return statusOf(x, r.status).stage; }
  /** The last twelve months, or the months of the chosen dates. */
  private months(q: Filter) { const end = q.to ? new Date(q.to) : new Date(), out: string[] = []; const first = q.from ? new Date(`${q.from.slice(0, 7)}-01`) : new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1)); for (let d = first; month(d) <= month(end) && out.length < 60; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) out.push(month(d)); return out; }

  async overview(u: AuthUser, query: unknown) {
    const { q, x, side, rows } = await this.rows(u, query); const n = (f: (r: Lean) => boolean) => rows.filter(f).length, at = (...s: FeedbackStage[]) => n((r) => s.includes(this.stage(x, r))); const open = (r: Lean) => !FEEDBACK_DONE.includes(this.stage(x, r)); const critical = new Set(x.priorities.filter((p) => p.critical).map((p) => p.key));
    const rated = rows.filter((r) => r.rating !== null), solved = rows.filter((r) => r.resolvedAt), answered = rows.filter((r) => r.firstResponseAt); const shows = (p: FeedbackPart) => side === "TEAM" || x.dashboard.parts.includes(p); const months = this.months(q);
    return {
      totals: { total: rows.length, new: at("new"), review: at("review"), progress: at("progress"), waiting: at("waiting"), planned: at("planned"), resolved: at("resolved"), rejected: at("rejected"), closed: at("closed"), withdrawn: at("withdrawn"), questions: n((r) => r.kind === "question" && open(r)), critical: n((r) => (r.kind === "bug" || r.kind === "performance") && critical.has(r.priority ?? "") && open(r)) },
      speed: shows("speed") ? { resolutionHours: round(avg(solved.map((r) => (+r.resolvedAt! - +r.createdAt) / HOUR))), resolvedCount: solved.length, answerHours: round(avg(answered.map((r) => (+r.firstResponseAt! - +r.createdAt) / HOUR))), answeredCount: answered.length } : null,
      satisfaction: shows("satisfaction") ? { average: round(avg(rated.map((r) => r.rating!)), 2), count: rated.length, spread: [5, 4, 3, 2, 1].map((v) => ({ value: v, count: rated.filter((r) => r.rating === v).length })) } : null,
      categories: shows("categories") ? x.categories.map((c) => ({ key: c.key, name: c.name, tone: c.tone, count: n((r) => r.category === c.key), open: n((r) => r.category === c.key && open(r)) })).filter((c) => c.count).sort((a, b) => b.count - a.count) : null,
      months: shows("trend") ? months.map((m) => ({ month: m, received: n((r) => month(r.createdAt) === m), resolved: n((r) => !!r.resolvedAt && month(r.resolvedAt) === m) })) : null,
      modules: shows("modules") ? this.count(rows.filter((r) => r.module), (r) => r.module!).slice(0, 10) : null,
      statuses: x.statuses.map((s) => ({ key: s.key, name: s.name, tone: s.tone, count: n((r) => r.status === s.key) })).filter((s) => s.count),
      companies: side === "TEAM" ? this.count(rows, (r) => r.tenantName).slice(0, 8) : null,
      attention: rows.filter((r) => open(r) && r.priority && critical.has(r.priority)).slice(0, 5).concat(rows.filter((r) => this.stage(x, r) === "new" && !critical.has(r.priority ?? "")).slice(-5)).slice(0, 6).map((r) => ({ id: r.id, ref: r.ref, title: r.title, category: r.category, priority: r.priority, status: r.status, company: r.tenantName, createdAt: r.createdAt })),
    };
  }
  private count(rows: Lean[], of: (r: Lean) => string) { const m = new Map<string, number>(); for (const r of rows) m.set(of(r), (m.get(of(r)) ?? 0) + 1); return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)); }

  /** Submissions about the same thing: those a person linked to one entry, and those whose titles are alike. Nothing is merged, changed or deleted. */
  groups(rows: Lean[], x: FeedbackConfig, topics: Map<string, string>, least = 1): Group[] {
    const make = (key: string, title: string, l: Lean[], topicId: string | null, suggested: boolean): Group => ({ key, title, count: l.length, companies: new Set(l.map((r) => r.tenantId)).size, open: l.filter((r) => !FEEDBACK_DONE.includes(this.stage(x, r))).length, topicId, suggested, items: l.slice(0, 8).map((r) => ({ id: r.id, ref: r.ref, title: r.title })) });
    const linked = new Map<string, Lean[]>(); for (const r of rows) if (r.topicId && topics.has(r.topicId)) linked.set(r.topicId, [...(linked.get(r.topicId) ?? []), r]); const out = [...linked].map(([id, l]) => make(id, topics.get(id)!, l, id, false));
    const free: { words: Set<string>; list: Lean[] }[] = []; for (const r of rows.filter((r) => !r.topicId).slice(0, 800)) { const words = feedbackWords(r.title); const g = free.find((g) => similarity(g.words, words) >= 0.6); if (g) g.list.push(r); else free.push({ words, list: [r] }); }
    return [...out, ...free.map((g) => make(g.list[0].id, g.list[0].title, g.list, null, g.list.length > 1))].filter((g) => g.count >= least).sort((a, b) => b.count - a.count || b.companies - a.companies).slice(0, 8);
  }

  async insights(u: AuthUser, query: unknown) {
    const { q, x, side, rows: all } = await this.rows(u, query); const rows = all.filter((r) => this.stage(x, r) !== "withdrawn"); const topics = new Map(side === "TEAM" ? (await this.prisma.feedbackTopic.findMany({ select: { id: true, title: true } })).map((t) => [t.id, t.title]) : []);
    const negative = rows.filter((r) => isNegative(r.kind, r.rating)), positive = rows.filter((r) => isPositive(r.kind, r.rating)), open = (r: Lean) => !FEEDBACK_DONE.includes(this.stage(x, r)), kind = (...k: string[]) => rows.filter((r) => k.includes(r.kind)); const pend = kind("feature", "improvement").filter(open).reverse(); const now = Date.now();
    return {
      total: rows.length, requests: this.groups(kind("feature"), x, topics), issues: this.groups(kind("bug", "performance"), x, topics), complaints: this.groups(negative, x, topics, 2), usability: this.groups(rows.filter((r) => r.kind === "ui" && !isPositive(r.kind, r.rating)), x, topics),
      negativeModules: this.count(negative.filter((r) => r.module), (r) => r.module!).slice(0, 8), appreciated: this.count(positive.filter((r) => r.module), (r) => r.module!).slice(0, 8), praise: positive.filter((r) => r.kind === "praise").slice(0, 6).map((r) => ({ id: r.id, ref: r.ref, title: r.title })),
      satisfaction: this.months(q).map((m) => { const l = rows.filter((r) => r.rating !== null && month(r.createdAt) === m); return { month: m, average: round(avg(l.map((r) => r.rating!)), 2), count: l.length }; }),
      pending: { count: pend.length, oldest: pend.slice(0, 8).map((r) => ({ id: r.id, ref: r.ref, title: r.title, status: r.status, company: r.tenantName, days: Math.floor((now - +r.createdAt) / 86400_000) })) },
      performance: x.categories.map((c) => { const l = rows.filter((r) => r.category === c.key), s = l.filter((r) => r.resolvedAt); return { key: c.key, name: c.name, received: l.length, resolved: s.length, open: l.filter(open).length, hours: round(avg(s.map((r) => (+r.resolvedAt! - +r.createdAt) / HOUR))), answerHours: round(avg(l.filter((r) => r.firstResponseAt).map((r) => (+r.firstResponseAt! - +r.createdAt) / HOUR))) }; }).filter((c) => c.received),
    };
  }

  /** The list as a file, with the same filters and the same limits as on the screen. */
  async submissions(u: AuthUser, query: unknown) {
    const q = parse(FILTER, query) as Filter, x = await this.settings.config(), s = await this.svc.scope(u); const rows = await this.prisma.feedback.findMany({ where: { AND: [s.where, this.svc.where(q, x, s.side)] }, orderBy: { createdAt: "desc" }, include: { topic: { select: { id: true, title: true } } } });
    const cat = new Map(x.categories.map((c) => [c.key, c.name])), pri = new Map(x.priorities.map((p) => [p.key, p.name])), team = s.side === "TEAM";
    const header = ["Reference", "Received", "Category", "Title", "Description", "Module", "Priority", "Status", "Rating", ...(team ? ["Company"] : []), "Workspace", "Name", "E-mail", "Responsible", "First answer", "Resolved", "Resolution", ...(team ? ["Linked to"] : [])];
    return { header, count: rows.length, rows: rows.map((f) => { const r = this.svc.row(f, s.side); return [f.ref, f.createdAt, cat.get(f.category) ?? f.category, f.title, f.description, f.module, pri.get(f.priority ?? "") ?? f.priority, statusOf(x, f.status).name, f.rating, ...(team ? [f.tenantName] : []), f.workspaceName, r.author ? r.author.name : "Anonymous", r.author?.email ?? "", r.assignee?.name ?? "", f.firstResponseAt, f.resolvedAt, f.resolution, ...(team ? [f.topic?.title ?? ""] : [])]; }), open: rows.filter((f) => !statusKeys(x, FEEDBACK_DONE).includes(f.status)).length };
  }
}
