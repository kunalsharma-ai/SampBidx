import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type Feedback, type FeedbackEntry } from "@prisma/client";
import {
  FEEDBACK_DONE, FEEDBACK_STAGES, MY_FEEDBACK_FILTERS, checkAnswer, feedbackFileKind, feedbackWords, fieldsOfCategory, isBuiltinField, isDone, similarity, statusKeys, statusOf, withoutSecrets,
  type FeedbackConfig, type FeedbackEvent,
} from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { nextRef } from "../common/counters";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { workspaceScope } from "../common/scope";
import { parse, z } from "../common/zod";
import { FilesService } from "../files/files.service";
import { FeedbackNews, type FeedbackMail } from "./news.service";
import { FeedbackSettingsService } from "./settings.service";

type Tx = Prisma.TransactionClient;
/** TEAM: the Console. COMPANY: people of the company to whom the Console gave the management of feedback. */
export type Handler = "TEAM" | "COMPANY";
type Side = Handler | "USER";
interface NewEntry { kind: string; side: Side | "SYSTEM"; internal?: boolean; text?: string | null; details?: object; attachmentIds?: string[] }
const long = (n: number) => z.string().trim().min(1, "Please write something").max(n);
const ids = z.array(z.uuid()).max(10).default([]);
const invalid = (path: string, message: string) => new BadRequestException({ message: "Please check the highlighted fields", fields: [{ path, message }] });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date").optional().or(z.literal("").transform(() => undefined));
export const FILTER = z.object({
  q: z.string().trim().max(200).optional(), company: z.string().max(60).optional(), workspace: z.string().trim().max(120).optional(), category: z.string().max(40).optional(), module: z.string().max(120).optional(), priority: z.string().max(40).optional(),
  status: z.string().max(40).optional(), stage: z.enum(["open", ...FEEDBACK_STAGES]).optional(), from: day, to: day, assignee: z.string().max(80).optional(), topic: z.string().max(60).optional(), rating: z.coerce.number().int().min(1).max(5).optional(), critical: z.literal("1").optional(), archived: z.literal("1").optional(),
  sort: z.enum(["newest", "oldest", "updated", "priority"]).default("newest"), page: z.coerce.number().int().min(1).max(100000).default(1), size: z.coerce.number().int().min(5).max(100).default(20),
});
export type Filter = z.infer<typeof FILTER>;
/** The first bytes of a file must fit its name, so that nothing else hides behind a harmless ending. */
const MAGIC: [RegExp, (b: Buffer) => boolean, string][] = [
  [/\.png$/i, (b) => b.subarray(0, 4).toString("hex") === "89504e47", "image/png"], [/\.jpe?g$/i, (b) => b.subarray(0, 3).toString("hex") === "ffd8ff", "image/jpeg"], [/\.gif$/i, (b) => b.subarray(0, 4).toString("latin1") === "GIF8", "image/gif"], [/\.webp$/i, (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP", "image/webp"],
  [/\.pdf$/i, (b) => b.subarray(0, 1024).includes("%PDF-"), "application/pdf"], [/\.docx$/i, (b) => b.subarray(0, 2).toString("latin1") === "PK", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], [/\.xlsx$/i, (b) => b.subarray(0, 2).toString("latin1") === "PK", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], [/\.pptx$/i, (b) => b.subarray(0, 2).toString("latin1") === "PK", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  [/\.txt$/i, (b) => !b.includes(0), "text/plain"], [/\.csv$/i, (b) => !b.includes(0), "text/csv"], [/\.webm$/i, (b) => b.subarray(0, 4).toString("hex") === "1a45dfa3", "video/webm"], [/\.(mp4|mov)$/i, (b) => ["ftyp", "moov", "wide", "mdat"].includes(b.subarray(4, 8).toString("latin1")), "video/mp4"],
];

@Injectable()
export class FeedbackService {
  constructor(private prisma: PrismaService, private settings: FeedbackSettingsService, private news: FeedbackNews, private files: FilesService, private audit: AuditService, private catalog: CatalogService) {}

  // ================================================================ the person who sends feedback

  /** What the form, the landing page and the shortcut need. Nothing here says how the Console works with feedback. */
  async setup(u: AuthUser) {
    const x = await this.settings.config(); const [t, w] = await Promise.all([this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId! }, include: { plan: true } }), u.workspaceId ? this.prisma.workspace.findUnique({ where: { id: u.workspaceId }, select: { name: true } }) : null]); const files = can(u, "feedback_files");
    return {
      texts: x.texts, categories: x.categories.filter((c) => c.active), fields: x.fields.filter((f) => f.active && (files || (f.key !== "files" && f.key !== "recording"))), quick: x.quick.filter((q) => q.active && x.categories.some((c) => c.active && c.key === q.category)),
      statuses: x.statuses, priorities: x.priorities.filter((p) => p.active), allPriorities: x.priorities, ratings: x.ratings, anonymous: x.anonymous, technical: x.technical, files: files ? x.files : null, users: { ...x.users, documents: x.users.documents && files }, shortcut: x.shortcut,
      me: { name: u.name, email: u.email, company: t.name, workspace: w?.name ?? null, role: u.level }, companyReads: await this.catalog.available(t, "feedback_manage"), may: { send: mayDo(u, "feedback", "create"), answer: mayDo(u, "feedback", "edit"), withdraw: mayDo(u, "feedback", "delete") },
    };
  }

  /** Saves a file for a submission. It stays private to the person until it is sent, and goes away after a day when it never is. */
  async upload(u: AuthUser, body: unknown, tenantId: string | null, handler = false) {
    const b = parse(z.object({ name: z.string().min(1).max(200), mime: z.string().max(120).default(""), dataBase64: z.string().min(1, "The file is empty") }), body); const x = await this.settings.config();
    if (!handler) rateLimit(`feedback-file:${u.id}`, 60, 3600_000, "You uploaded many files. Please try again later.");
    const kind = feedbackFileKind(b.name); if (!kind || !(x.files.kinds.includes(kind) || (kind === "video" && x.fields.some((f) => f.key === "recording" && f.active)))) throw new BadRequestException("This kind of file is not allowed here");
    const data = Buffer.from(b.dataBase64, "base64"); if (data.length > x.files.maxMb * 1024 * 1024) throw new BadRequestException(`Files can be at most ${x.files.maxMb} MB`);
    const rule = MAGIC.find(([r]) => r.test(b.name)); if (!rule || !rule[1](data)) throw new BadRequestException("The content of this file does not fit its name");
    return this.files.store(u, "feedback", { ...b, mime: rule[2] }, tenantId);
  }

  async create(u: AuthUser, body: unknown) {
    const b = parse(z.object({
      submitKey: z.uuid(), category: z.string().max(40), title: z.string().trim().max(160).default(""), subject: z.string().trim().max(200).nullish(), module: z.string().max(120).nullish(), description: long(8000), priority: z.string().max(40).nullish(), rating: z.number().int().min(1).max(5).nullish(),
      answers: z.record(z.string().max(40), z.unknown()).default({}), anonymous: z.boolean().default(false), fileIds: ids, recordingId: z.uuid().nullish(),
      context: z.object({ browser: z.string().max(80), device: z.string().max(40), system: z.string().max(60), screen: z.string().max(40), language: z.string().max(20), version: z.string().max(40), route: z.string().max(300) }).partial().default({}),
    }), body);
    const before = await this.prisma.feedback.findUnique({ where: { userId_submitKey: { userId: u.id, submitKey: b.submitKey } } }); if (before) return this.receipt(before);
    const x = await this.settings.config(); const category = x.categories.find((c) => c.key === b.category && c.active); if (!category) throw invalid("category", "Choose a category");
    if (b.anonymous && !x.anonymous) throw invalid("anonymous", "Anonymous feedback is not possible at the moment");
    const fields = fieldsOfCategory(x, category.key), field = (k: string) => fields.find((f) => f.key === k); const problems: { path: string; message: string }[] = [];
    const needed = (k: string, v: unknown, message: string) => { if (field(k)?.required && (v === null || v === undefined || v === "" || v === false)) problems.push({ path: k, message }); };
    // What the Console switched off for this category is not stored, even when an old page still sends it
    const title = field("title") ? b.title : "", subject = field("subject") ? b.subject || null : null, module = field("module") ? b.module || null : null, priority = field("priority") ? b.priority || null : null, rating = field("rating") ? b.rating ?? null : null;
    needed("title", title, "Please enter a title"); needed("subject", subject, "Please enter a subject"); needed("module", module, "Choose the part it is about"); needed("priority", priority, "Choose a priority"); needed("rating", rating, "Please give a rating");
    if (title && title.length < 3) problems.push({ path: "title", message: "At least 3 characters" });
    if (b.description.length < 5) problems.push({ path: "description", message: "Please describe it in a few words" });
    if (module && !field("module")!.options.includes(module)) problems.push({ path: "module", message: "Choose one of the list" });
    if (priority && !x.priorities.some((p) => p.active && p.key === priority)) problems.push({ path: "priority", message: "Choose a priority" });
    const answers: { key: string; label: string; value: string | number | boolean }[] = []; let hidden = false; const clean = (s: string) => { const out = withoutSecrets(s); if (out !== s) hidden = true; return out; };
    for (const f of fields.filter((f) => !isBuiltinField(f.key))) { const r = checkAnswer(f, b.answers[f.key]); if ("problem" in r) problems.push({ path: `answers.${f.key}`, message: r.problem }); else if (r.value !== null) answers.push({ key: f.key, label: f.label, value: typeof r.value === "string" ? clean(r.value) : r.value }); }
    const mayFiles = can(u, "feedback_files"); const fileIds = field("files") && mayFiles ? [...new Set(b.fileIds)] : [], recordingId = field("recording") && mayFiles ? b.recordingId ?? null : null;
    if (mayFiles) { needed("files", fileIds.length > 0, "Please add a file"); needed("recording", recordingId, "Please add a recording"); } if (fileIds.length > x.files.maxCount) problems.push({ path: "files", message: `At most ${x.files.maxCount} files` });
    if (problems.length) throw new BadRequestException({ message: "Please check the highlighted fields", fields: problems });
    const used = [...fileIds, ...(recordingId ? [recordingId] : [])]; await this.ownFiles(u, used, u.tenantId);
    const back = rateLimit(`feedback:${u.id}`, 20, 3600_000, "You sent a lot of feedback in the last hour. Please try again later.");
    const [tenant, team] = await Promise.all([this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId! }, select: { name: true } }), u.workspaceId ? this.prisma.workspace.findUnique({ where: { id: u.workspaceId }, select: { name: true } }) : null]);
    const context = x.technical && !b.anonymous ? Object.fromEntries(Object.entries(b.context).map(([k, v]) => [k, k === "route" ? String(v).replace(/[?#].*$/, "") : v]).filter(([, v]) => v)) : {};
    const text = clean(b.description); const name = clean(title || subject || (text.length > 80 ? `${text.slice(0, 77)}...` : text)).replace(/\s+/g, " ");
    try {
      const { f, e } = await this.prisma.$transaction(async (tx) => {
        const now = new Date(); const ref = await nextRef(tx, "platform", "feedback", "FB");
        const f = await tx.feedback.create({ data: {
          ref, tenantId: u.tenantId!, tenantName: tenant.name, userId: u.id, submitKey: b.submitKey, anonymous: b.anonymous, ...(b.anonymous ? {} : { authorName: u.name, authorEmail: u.email, authorRole: u.level, workspaceId: u.workspaceId, workspaceName: team?.name }),
          category: category.key, kind: category.kind, title: name, subject: subject ? clean(subject) : null, module, description: text, answers, priority, rating, attachmentIds: fileIds, recordingId, context, status: "SUBMITTED", createdAt: now, updatedAt: now,
        } });
        const e = await tx.feedbackEntry.create({ data: { feedbackId: f.id, kind: "CREATED", side: "USER", actorId: b.anonymous ? null : u.id, actorName: b.anonymous ? null : u.name, at: now } });
        return { f, e };
      });
      await this.note(f, u, "USER", "feedback.created", { ref: f.ref, category: f.category });
      // The confirmation belongs to the entry; the message to the team follows it, so both are recorded there
      void this.news.tell("submitted", f, x, { entryId: e.id }).then(() => this.news.tell("received", f, x, { entryId: e.id }));
      return { ...(await this.receipt(f)), hidden };
    } catch (err) {
      back(); if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
      const same = await this.prisma.feedback.findUnique({ where: { userId_submitKey: { userId: u.id, submitKey: b.submitKey } } }); if (!same) throw err; return this.receipt(same);
    }
  }
  private async receipt(f: Feedback) { return { id: f.id, ref: f.ref, title: f.title, category: f.category, status: f.status, createdAt: f.createdAt, anonymous: f.anonymous, hidden: false }; }

  async mine(u: AuthUser, query: unknown) {
    const q = parse(z.object({ filter: z.string().max(20).default("all"), q: z.string().trim().max(200).optional(), page: z.coerce.number().int().min(1).max(10000).default(1) }), query); const x = await this.settings.config(), size = 15;
    const own: Prisma.FeedbackWhereInput = { userId: u.id, tenantId: u.tenantId! }; const stages = MY_FEEDBACK_FILTERS.find((f) => f.key === q.filter)?.stages ?? [];
    const where: Prisma.FeedbackWhereInput = { ...own, ...(stages.length ? { status: { in: statusKeys(x, stages) } } : {}), ...(q.q ? { OR: [{ ref: this.has(q.q) }, { title: this.has(q.q) }, { description: this.has(q.q) }] } : {}) };
    const [rows, total, groups] = await Promise.all([this.prisma.feedback.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * size, take: size }), this.prisma.feedback.count({ where }), this.prisma.feedback.groupBy({ by: ["status"], where: own, _count: true })]);
    const last = await this.lastAnswers(rows.map((r) => r.id));
    return {
      rows: rows.map((r) => ({ id: r.id, ref: r.ref, title: r.title, category: r.category, priority: r.priority, status: r.status, rating: r.rating, anonymous: r.anonymous, createdAt: r.createdAt, updatedAt: r.updatedAt, answer: last.get(r.id) ?? null })), total, page: q.page, size,
      counts: Object.fromEntries(MY_FEEDBACK_FILTERS.map((f) => [f.key, groups.filter((g) => !f.stages.length || f.stages.includes(statusOf(x, g.status).stage)).reduce((n, g) => n + g._count, 0)])),
    };
  }
  /** The newest message of the team for each submission. */
  private async lastAnswers(list: string[]) {
    const rows = list.length ? await this.prisma.feedbackEntry.findMany({ where: { feedbackId: { in: list }, internal: false, side: { in: ["TEAM", "COMPANY"] }, text: { not: null } }, orderBy: { at: "desc" }, distinct: ["feedbackId"], select: { feedbackId: true, text: true, at: true, side: true, actorName: true } }) : [];
    return new Map(rows.map((r) => [r.feedbackId, { text: r.text, at: r.at, by: r.side === "TEAM" ? "SampBidx team" : r.actorName }]));
  }

  private async own(u: AuthUser, id: string) { const f = await this.prisma.feedback.findFirst({ where: { id, userId: u.id, tenantId: u.tenantId! } }); if (!f) throw new NotFoundException("This feedback was not found"); return f; }
  async one(u: AuthUser, id: string) {
    const f = await this.own(u, id), x = await this.settings.config(); const entries = await this.prisma.feedbackEntry.findMany({ where: { feedbackId: id, internal: false }, orderBy: { at: "asc" } }); const files = await this.fileMap(f, entries); const s = statusOf(x, f.status), done = FEEDBACK_DONE.includes(s.stage);
    return {
      id: f.id, ref: f.ref, title: f.title, subject: f.subject, category: f.category, module: f.module, description: f.description, answers: f.answers, priority: f.priority, rating: f.rating, status: f.status, anonymous: f.anonymous, createdAt: f.createdAt, updatedAt: f.updatedAt, resolution: f.resolution, resolvedAt: f.resolvedAt, closedAt: f.closedAt, context: f.context,
      files: f.attachmentIds.map((i) => files.get(i)).filter(Boolean), recording: f.recordingId ? files.get(f.recordingId) ?? null : null,
      entries: entries.map((e) => ({ id: e.id, kind: e.kind, at: e.at, side: e.side, by: e.side === "USER" ? "You" : e.side === "TEAM" ? "SampBidx team" : e.side === "COMPANY" ? e.actorName : null, text: e.text, details: e.kind === "ASSIGNED" ? {} : e.details, files: e.attachmentIds.map((i) => files.get(i)).filter(Boolean) })),
      may: { reply: !done && mayDo(u, "feedback", "edit") && (s.stage === "waiting" ? x.users.reply : x.users.addInfo || (x.users.reply && entries.some((e) => e.kind === "MESSAGE" && e.side !== "USER"))), files: x.users.documents && can(u, "feedback_files"), withdraw: x.users.withdraw && mayDo(u, "feedback", "delete") && ["new", "review", "waiting"].includes(s.stage), reopen: mayDo(u, "feedback", "edit") && this.reopenable(f, x), waiting: s.stage === "waiting" },
    };
  }
  private reopenable(f: Feedback, x: FeedbackConfig) { return x.users.reopen && !!f.resolvedAt && ["resolved", "closed"].includes(statusOf(x, f.status).stage) && Date.now() - +f.resolvedAt < x.users.reopenDays * 86400_000; }

  async reply(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ text: long(5000), fileIds: ids, key: z.uuid().optional() }), body); const seen = await this.one(u, id); if (!seen.may.reply) throw new ForbiddenException(isDone(await this.settings.config(), seen.status) ? "This feedback is finished. Reopen it to go on" : "You cannot add anything to this feedback");
    if (b.fileIds.length && !seen.may.files) throw new ForbiddenException("Files cannot be added here"); await this.fileCount(b.fileIds); await this.ownFiles(u, b.fileIds, u.tenantId);
    const text = withoutSecrets(b.text);
    const r = await this.act(id, null, u, (f, x) => {
      // A double click sends the same message once
      if (isDone(x, f.status)) throw new ConflictException("This feedback was finished in the meantime"); const back = statusOf(x, f.status).stage === "waiting" ? f.waitFrom ?? "UNDER_REVIEW" : null;
      return { data: back ? { status: back, waitFrom: null } : {}, entries: [{ kind: "MESSAGE", side: "USER", text, attachmentIds: b.fileIds, details: b.key ? { key: b.key } : {} }, ...(back ? [{ kind: "STATUS", side: "SYSTEM" as const, details: { from: f.status, to: back } }] : [])], once: b.key };
    });
    if (r.repeated) return { ok: true }; await this.note(r.f, u, "USER", "feedback.answered", { ref: r.f.ref }); void this.news.tell("answered", r.f, r.x, { entryId: r.entries[0], message: text, only: r.f.assignee }); return { ok: true };
  }
  async withdraw(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ text: z.string().trim().max(1000).default("") }), body); if (!(await this.one(u, id)).may.withdraw) throw new ForbiddenException("This feedback cannot be withdrawn any more");
    const r = await this.act(id, null, u, (f, x) => { if (!["new", "review", "waiting"].includes(statusOf(x, f.status).stage)) throw new ConflictException("Work on this feedback has begun in the meantime"); return { data: { status: "WITHDRAWN", waitFrom: null, closedAt: new Date() }, entries: [{ kind: "STATUS", side: "USER", text: withoutSecrets(b.text) || null, details: { from: f.status, to: "WITHDRAWN" } }] }; });
    await this.note(r.f, u, "USER", "feedback.withdrawn", { ref: r.f.ref }); void this.news.tell("answered", r.f, r.x, { entryId: r.entries[0], message: b.text || statusOf(r.x, "WITHDRAWN").name, only: r.f.assignee }); return { ok: true };
  }
  async reopen(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ text: long(3000) }), body); if (!(await this.one(u, id)).may.reopen) throw new ForbiddenException("This feedback cannot be reopened");
    const r = await this.act(id, null, u, (f, x) => { if (!this.reopenable(f, x)) throw new ConflictException("This feedback was reopened already"); return { data: { status: "UNDER_REVIEW", waitFrom: null, resolution: null, resolvedAt: null, resolvedByName: null, closedAt: null, closedByName: null, reopened: { increment: 1 } }, entries: [{ kind: "STATUS", side: "USER", text: withoutSecrets(b.text), details: { from: f.status, to: "UNDER_REVIEW", reopened: true } }] }; });
    await this.note(r.f, u, "USER", "feedback.reopened", { ref: r.f.ref }); void this.news.tell("answered", r.f, r.x, { entryId: r.entries[0], message: b.text, only: r.f.assignee }); return { ok: true };
  }

  // ================================================================ the people who look after it

  /** Which submissions somebody looks after. Company administrators never find their own ones here: they would read notes about themselves. */
  async scope(u: AuthUser): Promise<{ side: Handler; where: Prisma.FeedbackWhereInput }> {
    if (u.isPlatform) return { side: "TEAM", where: {} }; const teams = await workspaceScope(this.prisma, u);
    return { side: "COMPANY", where: { tenantId: u.tenantId!, AND: [{ OR: [{ userId: null }, { userId: { not: u.id } }] }], ...(teams ? { workspaceId: { in: teams } } : {}) } };
  }
  private has(q: string) { return { contains: q, mode: "insensitive" as const }; }
  /** Range of days; the last one counts fully. */
  where(q: Partial<Filter>, x: FeedbackConfig, side: Handler): Prisma.FeedbackWhereInput {
    const and: Prisma.FeedbackWhereInput[] = [];
    // Names and addresses are not stored for anonymous feedback, so a search can never find it by its author
    if (q.q) and.push({ OR: [{ ref: this.has(q.q) }, { title: this.has(q.q) }, { subject: this.has(q.q) }, { description: this.has(q.q) }, { authorName: this.has(q.q) }, { authorEmail: this.has(q.q) }, ...(side === "TEAM" ? [{ tenantName: this.has(q.q) }] : [])] });
    if (q.company && side === "TEAM") and.push({ tenantId: q.company }); if (q.workspace) and.push({ workspaceName: this.has(q.workspace) }); if (q.category) and.push({ category: q.category }); if (q.module) and.push({ module: q.module }); if (q.priority) and.push({ priority: q.priority }); if (q.rating) and.push({ rating: q.rating });
    if (q.status) and.push({ status: q.status }); if (q.stage) and.push({ status: q.stage === "open" ? { notIn: statusKeys(x, FEEDBACK_DONE) } : { in: statusKeys(x, [q.stage]) } }); if (q.assignee) and.push({ assignee: q.assignee === "none" ? null : q.assignee }); if (q.topic && side === "TEAM") and.push({ topicId: q.topic === "none" ? null : q.topic });
    if (q.critical) and.push({ priority: { in: x.priorities.filter((p) => p.critical).map((p) => p.key) }, kind: { in: ["bug", "performance"] }, status: { notIn: statusKeys(x, FEEDBACK_DONE) } });
    if (q.from) and.push({ createdAt: { gte: new Date(`${q.from}T00:00:00Z`) } }); if (q.to) and.push({ createdAt: { lt: new Date(+new Date(`${q.to}T00:00:00Z`) + 86400_000) } });
    return { archivedAt: q.archived ? { not: null } : null, AND: and };
  }

  /** Fields a list or a file shows. Nothing that could tell who sent an anonymous one. */
  row(f: Feedback & { topic?: { id: string; title: string } | null }, side: Handler) {
    return {
      id: f.id, ref: f.ref, title: f.title, subject: f.subject, category: f.category, kind: f.kind, module: f.module, priority: f.priority, rating: f.rating, status: f.status, anonymous: f.anonymous, author: f.anonymous ? null : { name: f.authorName, email: f.authorEmail, role: f.authorRole }, company: { id: f.tenantId, name: f.tenantName }, workspace: f.workspaceName,
      // The company does not learn who works on it in the SampBidx team
      assignee: f.assignee ? { key: side === "COMPANY" && !f.assignee.startsWith("user:") ? "team" : f.assignee, name: side === "COMPANY" && !f.assignee.startsWith("user:") ? "SampBidx team" : f.assigneeName } : null, topic: side === "TEAM" ? f.topic ?? null : null,
      createdAt: f.createdAt, updatedAt: f.updatedAt, resolvedAt: f.resolvedAt, closedAt: f.closedAt, firstResponseAt: f.firstResponseAt, archivedAt: f.archivedAt, reopened: f.reopened, version: f.version,
    };
  }
  async list(u: AuthUser, query: unknown) {
    const q = parse(FILTER, query), x = await this.settings.config(), s = await this.scope(u); const where: Prisma.FeedbackWhereInput = { AND: [s.where, this.where(q, x, s.side)] };
    const order: Prisma.FeedbackOrderByWithRelationInput[] = q.sort === "oldest" ? [{ createdAt: "asc" }] : q.sort === "updated" ? [{ updatedAt: "desc" }] : [{ createdAt: "desc" }]; const skip = (q.page - 1) * q.size, topic = { select: { id: true, title: true } };
    const total = await this.prisma.feedback.count({ where }); let rows;
    if (q.sort === "priority") { // The order of the priorities is the one of the settings
      const rank = new Map(x.priorities.map((p, i) => [p.key, i])); const keys = (await this.prisma.feedback.findMany({ where, select: { id: true, priority: true }, orderBy: { createdAt: "desc" } })).sort((a, b) => (rank.get(b.priority ?? "") ?? -1) - (rank.get(a.priority ?? "") ?? -1)).slice(skip, skip + q.size).map((k) => k.id);
      const found = new Map((await this.prisma.feedback.findMany({ where: { id: { in: keys } }, include: { topic } })).map((r) => [r.id, r])); rows = keys.map((k) => found.get(k)!).filter(Boolean);
    } else rows = await this.prisma.feedback.findMany({ where, orderBy: order, skip, take: q.size, include: { topic } });
    return { rows: rows.map((r) => this.row(r, s.side)), total, page: q.page, size: q.size };
  }
  /** What the filters and the forms of the people who look after feedback offer. */
  async options(u: AuthUser) {
    const x = await this.settings.config(), s = await this.scope(u); const [modules, companies, topics, assignees] = await Promise.all([
      this.prisma.feedback.findMany({ where: { AND: [s.where, { module: { not: null } }] }, distinct: ["module"], select: { module: true } }), s.side === "TEAM" ? this.prisma.feedback.findMany({ distinct: ["tenantId"], select: { tenantId: true, tenantName: true }, orderBy: [{ tenantId: "asc" }, { createdAt: "desc" }] }) : [],
      s.side === "TEAM" ? this.prisma.feedbackTopic.findMany({ orderBy: { title: "asc" }, select: { id: true, title: true, kind: true, state: true } }) : [], this.prisma.feedback.findMany({ where: { AND: [s.where, { assignee: { not: null } }] }, distinct: ["assignee"], select: { assignee: true, assigneeName: true } }),
    ]);
    return {
      side: s.side, categories: x.categories, statuses: x.statuses.filter((k) => k.stage !== "withdrawn" || k.key === "WITHDRAWN"), priorities: x.priorities, parts: s.side === "TEAM" ? null : x.dashboard.parts, dashboard: s.side === "TEAM" || x.dashboard.company, labels: x.ratings.labels, files: s.side === "TEAM" || can(u, "feedback_files") ? x.files : null,
      modules: [...new Set([...(x.fields.find((f) => f.key === "module")?.options ?? []), ...modules.map((m) => m.module!)])], companies: companies.map((c) => ({ id: c.tenantId, name: c.tenantName })).sort((a, b) => a.name.localeCompare(b.name)), topics,
      assignees: s.side === "TEAM" ? assignees.map((a) => ({ key: a.assignee!, name: a.assigneeName ?? "" })) : assignees.filter((a) => a.assignee!.startsWith("user:")).map((a) => ({ key: a.assignee!, name: a.assigneeName ?? "" })),
      may: u.isPlatform ? { answer: true, change: true, assign: true, export: true, archive: true, purge: true } : { answer: mayDo(u, "feedback_manage", "create"), change: mayDo(u, "feedback_manage", "edit"), assign: mayDo(u, "feedback_manage", "manage"), export: mayDo(u, "feedback_manage", "export"), archive: mayDo(u, "feedback_manage", "delete"), purge: false },
    };
  }

  async find(u: AuthUser, id: string) { const s = await this.scope(u); const f = await this.prisma.feedback.findFirst({ where: { AND: [{ id }, s.where] }, include: { topic: { select: { id: true, title: true, kind: true, state: true } } } }); if (!f) throw new NotFoundException("This feedback was not found"); return { f, side: s.side }; }
  /** Notes of the Console are for the Console; notes of the company are for both. */
  private shows(e: Pick<FeedbackEntry, "internal" | "side">, side: Handler) { return !e.internal || side === "TEAM" || e.side === "COMPANY"; }
  async detail(u: AuthUser, id: string) {
    const { f, side } = await this.find(u, id), x = await this.settings.config(); const entries = (await this.prisma.feedbackEntry.findMany({ where: { feedbackId: id }, orderBy: { at: "asc" } })).filter((e) => this.shows(e, side)); const files = await this.fileMap(f, entries);
    const sent = entries.flatMap((e) => e.mails as unknown as FeedbackMail[]); const logs = new Map((await this.prisma.emailLog.findMany({ where: { id: { in: sent.map((m) => m.logId).filter((i): i is string => !!i) } }, select: { id: true, status: true, error: true, sentAt: true } })).map((l) => [l.id, l]));
    const state = (m: FeedbackMail) => { const l = m.logId ? logs.get(m.logId) : null; const s = l?.status ?? (m.problem ? "FAILED" : "UNKNOWN"); return { event: m.event, to: m.to, state: ["SENT", "DELIVERED"].includes(s) ? "sent" : ["FAILED", "BOUNCED", "CANCELLED"].includes(s) ? "failed" : s === "UNKNOWN" ? "handed_over" : "waiting", problem: side === "TEAM" ? l?.error ?? m.problem ?? null : null, at: l?.sentAt ?? null }; };
    const mask = (e: FeedbackEntry) => (e.side === "USER" ? (f.anonymous ? "Anonymous" : e.actorName) : e.side === "TEAM" && side === "COMPANY" ? "SampBidx team" : e.actorName);
    return {
      ...this.row(f, side), description: f.description, answers: f.answers, context: f.context, resolution: f.resolution, resolvedBy: f.resolvedByName && side === "COMPANY" && !([...entries].reverse().find((e) => (e.details as { to?: string }).to === "RESOLVED")?.side === "COMPANY") ? "SampBidx team" : f.resolvedByName, waitFrom: f.waitFrom,
      files: f.attachmentIds.map((i) => files.get(i)).filter(Boolean), recording: f.recordingId ? files.get(f.recordingId) ?? null : null,
      entries: entries.map((e) => ({ id: e.id, kind: e.kind, at: e.at, side: e.side, internal: e.internal, by: mask(e), text: e.text, details: e.kind === "ASSIGNED" && side === "COMPANY" && e.side === "TEAM" ? {} : e.details, files: e.attachmentIds.map((i) => files.get(i)).filter(Boolean), mails: (e.mails as unknown as FeedbackMail[]).filter((m) => side === "TEAM" || m.to === "user").map(state) })),
      done: isDone(x, f.status), questions: x.categories.find((c) => c.key === f.category)?.kind === "question",
    };
  }
  /** Who can be made responsible for this submission. */
  async people(u: AuthUser, id: string) {
    const { f, side } = await this.find(u, id), x = await this.settings.config(); const company = (await this.news.handlers(f, "edit")).map((p) => ({ key: `user:${p.id}`, name: p.name, group: f.tenantName })); if (side === "COMPANY") return company;
    const staff = await this.prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE" }, select: { id: true, name: true } }); return [...staff.map((p) => ({ key: `console:${p.id}`, name: p.name, group: "Console" })), ...x.team.map((t) => ({ key: `team:${t.key}`, name: t.name, group: "Team" })), ...company];
  }

  async change(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ version: z.number().int(), status: z.string().max(40).optional(), priority: z.string().max(40).nullable().optional(), category: z.string().max(40).optional(), module: z.string().max(120).nullable().optional(), message: z.string().trim().max(5000).default("") }), body); const { side } = await this.find(u, id); let event: FeedbackEvent | null = null;
    const r = await this.act(id, b.version, u, (f, x) => {
      const data: Prisma.FeedbackUpdateInput = {}, entries: NewEntry[] = [];
      if (b.priority !== undefined && b.priority !== f.priority) { if (b.priority && !x.priorities.some((p) => p.key === b.priority && p.active)) throw invalid("priority", "Choose a priority"); data.priority = b.priority; entries.push({ kind: "PRIORITY", side, details: { from: f.priority, to: b.priority } }); }
      if (b.category !== undefined && b.category !== f.category) { const c = x.categories.find((c) => c.key === b.category); if (!c) throw invalid("category", "Choose a category"); data.category = c.key; data.kind = c.kind; entries.push({ kind: "CATEGORY", side, details: { from: f.category, to: c.key } }); }
      if (b.module !== undefined && b.module !== f.module) { data.module = b.module; entries.push({ kind: "MODULE", side, internal: true, details: { from: f.module, to: b.module } }); }
      if (b.status !== undefined && b.status !== f.status) {
        const s = x.statuses.find((k) => k.key === b.status && k.active), was = statusOf(x, f.status); if (!s || s.stage === "withdrawn" || s.stage === "new") throw invalid("status", "Choose another status");
        // A status never says more than what happened: the person learns the answer, the reason or the question with it
        if (!b.message && ["waiting", "resolved", "rejected"].includes(s.stage)) throw invalid("message", s.stage === "waiting" ? "Write what you need to know" : s.stage === "resolved" ? "Write the answer or what was done" : "Explain why it was rejected");
        if (!b.message && s.stage === "closed" && !["resolved", "rejected"].includes(was.stage)) throw invalid("message", "Explain why it is closed without a solution");
        const now = new Date(); Object.assign(data, { status: s.key, waitFrom: s.stage === "waiting" ? (was.stage === "waiting" ? f.waitFrom : FEEDBACK_DONE.includes(was.stage) || was.stage === "new" ? "UNDER_REVIEW" : f.status) : null });
        if (s.stage === "resolved") Object.assign(data, { resolution: b.message, resolvedAt: now, resolvedByName: u.name, closedAt: null, closedByName: null });
        else if (s.stage === "rejected" || s.stage === "closed") Object.assign(data, { closedAt: now, closedByName: u.name, ...(s.stage === "rejected" ? { resolution: b.message, resolvedAt: null, resolvedByName: null } : {}) });
        else if (FEEDBACK_DONE.includes(was.stage)) Object.assign(data, { resolution: null, resolvedAt: null, resolvedByName: null, closedAt: null, closedByName: null, reopened: { increment: 1 } });
        if (b.message && !f.firstResponseAt) data.firstResponseAt = now;
        entries.unshift({ kind: "STATUS", side, text: b.message || null, details: { from: f.status, to: s.key } });
        event = s.key === "ACKNOWLEDGED" ? "acknowledged" : s.key === "ASSIGNED" ? "assigned" : s.stage === "waiting" ? "info" : s.stage === "resolved" ? "resolved" : s.stage === "closed" || s.stage === "rejected" ? "closed" : "status";
      }
      if (!entries.length) throw new BadRequestException("Nothing was changed"); return { data, entries };
    });
    await this.note(r.f, u, side, "feedback.changed", { ref: r.f.ref, changes: r.kinds, status: r.f.status, priority: r.f.priority }); if (event) void this.news.tell(event, r.f, r.x, { entryId: r.entries[0], message: b.message }); return this.detail(u, id);
  }

  async assign(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ version: z.number().int(), assignee: z.string().max(80).nullable() }), body); const { side } = await this.find(u, id); const p = b.assignee ? (await this.people(u, id)).find((p) => p.key === b.assignee) : null; if (b.assignee && !p) throw invalid("assignee", "This person cannot look after the feedback"); let told = false;
    const r = await this.act(id, b.version, u, (f, x) => {
      if (f.assignee === b.assignee) throw new BadRequestException("Nothing was changed"); const s = statusOf(x, f.status); const step = p && f.status !== "ASSIGNED" && ["new", "review"].includes(s.stage) && x.statuses.some((k) => k.key === "ASSIGNED" && k.active); told = !!step;
      return { data: { assignee: p?.key ?? null, assigneeName: p?.name ?? null, ...(step ? { status: "ASSIGNED" } : {}) }, entries: [{ kind: "ASSIGNED", side, internal: !p, details: { from: f.assigneeName, to: p?.name ?? null } }, ...(step ? [{ kind: "STATUS", side, details: { from: f.status, to: "ASSIGNED" } } as NewEntry] : [])] };
    });
    await this.note(r.f, u, side, "feedback.assigned", { ref: r.f.ref, assigned: !!p }); if (told) void this.news.tell("assigned", r.f, r.x, { entryId: r.entries[0] }); if (p) void this.news.tell("responsible", r.f, r.x, { entryId: r.entries[0], only: p.key, not: u.id }); return this.detail(u, id);
  }

  /** A message to the person; with `ask` the submission waits for an answer. */
  async message(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ text: long(5000), ask: z.boolean().default(false), fileIds: ids, key: z.uuid().optional() }), body); const { f: seen, side } = await this.find(u, id); if (b.fileIds.length && !u.isPlatform && !can(u, "feedback_files")) throw new ForbiddenException("Files cannot be added here"); await this.fileCount(b.fileIds); await this.ownFiles(u, b.fileIds, seen.tenantId);
    const r = await this.act(id, null, u, (f, x) => {
      const s = statusOf(x, f.status); if (s.stage === "withdrawn") throw new ConflictException("The person withdrew this feedback"); if (b.ask && FEEDBACK_DONE.includes(s.stage)) throw new ConflictException("This feedback is finished. Change its status first"); const wait = b.ask && s.stage !== "waiting";
      return { data: { ...(wait ? { status: "AWAITING_USER", waitFrom: s.stage === "new" ? "UNDER_REVIEW" : f.status } : {}), ...(f.firstResponseAt ? {} : { firstResponseAt: new Date() }) }, entries: [{ kind: "MESSAGE", side, text: b.text, attachmentIds: b.fileIds, details: { ...(b.ask ? { ask: true } : {}), ...(b.key ? { key: b.key } : {}) } }, ...(wait ? [{ kind: "STATUS", side, details: { from: f.status, to: "AWAITING_USER" } } as NewEntry] : [])], once: b.key };
    });
    if (!r.repeated) { await this.note(r.f, u, side, "feedback.message_sent", { ref: r.f.ref, asked: b.ask }); void this.news.tell(b.ask ? "info" : "reply", r.f, r.x, { entryId: r.entries[0], message: b.text }); } return this.detail(u, id);
  }
  async addNote(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ text: long(5000) }), body); const { side } = await this.find(u, id); const r = await this.act(id, null, u, () => ({ data: {}, entries: [{ kind: "NOTE", side, internal: true, text: b.text }] })); await this.note(r.f, u, side, "feedback.note_added", { ref: r.f.ref }); return this.detail(u, id);
  }
  async archive(u: AuthUser, id: string, on: boolean) {
    const { side } = await this.find(u, id); const r = await this.act(id, null, u, (f, x) => { if (!!f.archivedAt === on) throw new ConflictException(on ? "It is in the archive already" : "It is not in the archive"); if (on && !isDone(x, f.status)) throw new ConflictException("Finish this feedback before you archive it"); return { data: { archivedAt: on ? new Date() : null, archivedByName: on ? u.name : null }, entries: [{ kind: "ARCHIVED", side, internal: true, details: { archived: on } }] }; });
    await this.note(r.f, u, side, on ? "feedback.archived" : "feedback.restored", { ref: r.f.ref }); return this.detail(u, id);
  }
  /** Console only. The activity log keeps that it was deleted, by whom and why. */
  async purge(u: AuthUser, id: string, body: unknown) {
    const b = parse(z.object({ reason: z.string().trim().min(5, "Give a reason").max(500), ref: z.string() }), body); const { f } = await this.find(u, id); if (b.ref.trim().toUpperCase() !== f.ref) throw invalid("ref", `Enter ${f.ref} to confirm`); await this.erase([f.id]);
    await this.audit.log(u, "feedback.deleted", { tenantId: null, entityType: "feedback", entityId: f.id, details: { ref: f.ref, reason: b.reason } }); return { deleted: true };
  }
  /** Submissions with their history, their files and the notifications about them. */
  async erase(list: string[]) {
    const rows = await this.prisma.feedback.findMany({ where: { id: { in: list } }, include: { entries: { select: { attachmentIds: true } } } }); if (!rows.length) return 0; const files = rows.flatMap((f) => [...f.attachmentIds, ...(f.recordingId ? [f.recordingId] : []), ...f.entries.flatMap((e) => e.attachmentIds)]), links = rows.flatMap((f) => [`/feedback/${f.id}`, `/feedback/desk/items/${f.id}`, `/feedback/items/${f.id}`]);
    await this.prisma.$transaction([this.prisma.attachment.deleteMany({ where: { id: { in: files }, scope: "feedback" } }), this.prisma.notification.deleteMany({ where: { link: { in: links } } }), this.prisma.feedback.deleteMany({ where: { id: { in: rows.map((f) => f.id) } } })]); return rows.length;
  }

  // ---------------------------------------------------------------- planned work and similar submissions (Console)

  async similar(u: AuthUser, id: string) {
    const { f } = await this.find(u, id); const words = feedbackWords(`${f.title} ${f.title} ${f.description}`); const rows = await this.prisma.feedback.findMany({ where: { id: { not: id }, archivedAt: null }, orderBy: { createdAt: "desc" }, take: 1500, select: { id: true, ref: true, title: true, description: true, status: true, category: true, tenantName: true, topicId: true, createdAt: true } });
    return rows.map(({ description, ...r }) => ({ ...r, score: similarity(words, feedbackWords(`${r.title} ${description}`)) + (r.category === f.category ? 0.05 : 0) })).filter((r) => r.score >= 0.35).sort((a, b) => b.score - a.score).slice(0, 8).map(({ score, ...r }) => ({ ...r, percent: Math.min(100, Math.round(score * 100)) }));
  }
  async topics() {
    const x = await this.settings.config(); const rows = await this.prisma.feedbackTopic.findMany({ orderBy: { updatedAt: "desc" }, include: { feedback: { orderBy: { createdAt: "desc" }, select: { id: true, ref: true, title: true, status: true, tenantId: true, tenantName: true } } } });
    return rows.map((t) => ({ ...t, count: t.feedback.length, open: t.feedback.filter((f) => !isDone(x, f.status)).length, companies: new Set(t.feedback.map((f) => f.tenantId)).size }));
  }
  async saveTopic(u: AuthUser, id: string | null, body: unknown) {
    const b = parse(z.object({ kind: z.enum(["IMPROVEMENT", "FIX", "GROUP"]), title: z.string().trim().min(3, "At least 3 characters").max(160), text: z.string().trim().max(3000).nullish(), link: z.string().trim().max(500).regex(/^https?:\/\/\S+$/i, "Enter a web address that starts with https://").nullish().or(z.literal("")), targetVersion: z.string().trim().max(60).nullish(), state: z.enum(["OPEN", "PLANNED", "IN_PROGRESS", "DONE", "DROPPED"]), feedbackIds: z.array(z.uuid()).max(200).default([]) }), body);
    const { feedbackIds, ...rest } = b; const data = { ...rest, text: b.text || null, link: b.link || null, targetVersion: b.targetVersion || null };
    if (id && !(await this.prisma.feedbackTopic.findUnique({ where: { id } }))) throw new NotFoundException("This entry was not found"); const t = id ? await this.prisma.feedbackTopic.update({ where: { id }, data }) : await this.prisma.feedbackTopic.create({ data: { ...data, createdByName: u.name } });
    for (const f of feedbackIds) await this.link(u, f, t.id, false); await this.audit.log(u, id ? "feedback.topic_changed" : "feedback.topic_created", { tenantId: null, entityType: "feedback_topic", entityId: t.id, details: { title: t.title, state: t.state, linked: feedbackIds.length } }); return t;
  }
  async dropTopic(u: AuthUser, id: string) { const t = await this.prisma.feedbackTopic.findUnique({ where: { id } }); if (!t) throw new NotFoundException("This entry was not found"); await this.prisma.feedbackTopic.delete({ where: { id } }); await this.audit.log(u, "feedback.topic_deleted", { tenantId: null, entityType: "feedback_topic", entityId: id, details: { title: t.title } }); return { deleted: true }; }
  /** Linking changes nothing for the person who sent it: neither the text nor the status. */
  async link(u: AuthUser, id: string, topicId: string | null, answer = true) {
    const { f: was } = await this.find(u, id); const t = topicId ? await this.prisma.feedbackTopic.findUnique({ where: { id: topicId } }) : null; if (topicId && !t) throw new NotFoundException("This entry was not found");
    if (was.topicId !== topicId) { const r = await this.act(id, null, u, () => ({ data: { topic: t ? { connect: { id: t.id } } : { disconnect: true } }, entries: [{ kind: "TOPIC", side: "TEAM", internal: true, details: { from: was.topic?.title ?? null, to: t?.title ?? null } }] })); await this.note(r.f, u, "TEAM", "feedback.linked", { ref: r.f.ref, topic: t?.title ?? null }); }
    return answer ? this.detail(u, id) : null;
  }

  // ================================================================ shared

  /** One change at a time: the record is locked, checked against the version the person looked at, and changed together with its history. */
  private async act(id: string, version: number | null, u: AuthUser, fn: (f: Feedback, x: FeedbackConfig) => { data: Prisma.FeedbackUpdateInput; entries: NewEntry[]; once?: string }) {
    const x = await this.settings.config();
    return this.prisma.$transaction(async (tx: Tx) => {
      await tx.$queryRaw`SELECT id FROM "Feedback" WHERE id = ${id} FOR UPDATE`; const f = await tx.feedback.findUnique({ where: { id } }); if (!f) throw new NotFoundException("This feedback was not found");
      if (version !== null && f.version !== version) throw new ConflictException("Somebody else changed this feedback in the meantime. Load it again."); const { data, entries, once } = fn(f, x);
      if (once && (await tx.feedbackEntry.findFirst({ where: { feedbackId: id, details: { path: ["key"], equals: once } }, select: { id: true } }))) return { f, x, entries: [] as string[], kinds: [] as string[], repeated: true };
      const at = Date.now(); const next = await tx.feedback.update({ where: { id }, data: { ...data, version: { increment: 1 }, ...(entries.every((e) => e.internal) ? {} : { updatedAt: new Date(at) }) } }); const made: string[] = [];
      for (const [i, e] of entries.entries()) { const hide = f.anonymous && e.side === "USER"; made.push((await tx.feedbackEntry.create({ data: { feedbackId: id, kind: e.kind, side: e.side, internal: e.internal ?? false, text: e.text ?? null, details: e.details ?? {}, attachmentIds: e.attachmentIds ?? [], actorId: hide || e.side === "SYSTEM" ? null : u.id, actorName: hide || e.side === "SYSTEM" ? null : u.name, at: new Date(at + i) } })).id); }
      return { f: next, x, entries: made, kinds: entries.map((e) => e.kind), repeated: false };
    });
  }

  /**
   * The activity log. What the Console does is written into its own log, not into the one of the company; what happens to
   * anonymous feedback is written without a person and not into the log of the company, where the time alone could tell who it was.
   */
  private async note(f: Feedback, u: AuthUser, side: Side, action: string, details: Record<string, unknown>) { const hidden = f.anonymous && side === "USER"; await this.audit.log(hidden ? null : u, action, { tenantId: side === "TEAM" || f.anonymous ? null : f.tenantId, entityType: "feedback", entityId: f.id, details }); }

  private async fileCount(list: string[]) { if (list.length) { const { files } = await this.settings.config(); if (list.length > files.maxCount) throw new BadRequestException(`At most ${files.maxCount} files`); } }
  /** Files somebody uploaded for this and has not used anywhere else yet. */
  private async ownFiles(u: AuthUser, list: string[], tenantId: string | null) {
    if (!list.length) return; await this.files.ownIds(u, "feedback", list, tenantId);
    if ((await this.prisma.feedback.count({ where: { OR: [{ attachmentIds: { hasSome: list } }, { recordingId: { in: list } }] } })) || (await this.prisma.feedbackEntry.count({ where: { attachmentIds: { hasSome: list } } }))) throw new BadRequestException("This file was already sent with other feedback");
  }
  private async fileMap(f: Feedback, entries: { attachmentIds: string[] }[]) { return new Map((await this.files.meta([...f.attachmentIds, ...(f.recordingId ? [f.recordingId] : []), ...entries.flatMap((e) => e.attachmentIds)])).map((m) => [m.id, m])); }
}
