import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { FEEDBACK_EVENT_KEYS, FEEDBACK_FIELD_TYPES, FEEDBACK_FILE_KINDS, FEEDBACK_ICONS, FEEDBACK_KINDS, FEEDBACK_MAX_MB, FEEDBACK_PARTS, FEEDBACK_STAGES, feedbackConfig, feedbackProblems, type FeedbackConfig } from "@sampbidx/core";
import type { AuthUser } from "../common/context";
import { AuditService } from "../common/audit.service";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";

const key = z.string().regex(/^[A-Za-z][\w-]{0,39}$/, "Use letters, numbers and _"), name = z.string().trim().min(1, "Enter a name").max(80), text = z.string().trim().max(300), tone = z.string().regex(/^#[0-9a-f]{6}$/i, "Choose a colour"), on = z.boolean();
const keysOf = (o: object) => Object.keys(o) as [string, ...string[]]; const line = (n: number) => z.string().trim().min(1, "Enter a text").max(n);
const template = z.strictObject({ inApp: on, email: on, text: line(300), subject: line(200), body: line(3000) });
const SCHEMA = z.strictObject({
  texts: z.strictObject({ headline: line(120), message: line(400), motto: line(200), objective: line(200), thanksTitle: line(120), thanksText: line(400) }),
  categories: z.array(z.strictObject({ key, name, text, icon: z.enum(FEEDBACK_ICONS), tone, kind: z.enum(FEEDBACK_KINDS), active: on })).min(1).max(40),
  fields: z.array(z.strictObject({ key, label: name, help: text, type: z.enum(FEEDBACK_FIELD_TYPES), options: z.array(line(120)).max(60), required: on, active: on, categories: z.array(key).max(40) })).max(60),
  quick: z.array(z.strictObject({ key, text: line(80), category: key, emoji: z.string().max(12), active: on })).max(12),
  statuses: z.array(z.strictObject({ key, name, text, tone, stage: z.enum(FEEDBACK_STAGES), active: on })).max(30),
  priorities: z.array(z.strictObject({ key, name, tone, active: on, critical: on })).min(1).max(10),
  ratings: z.strictObject({ stars: on, emoji: on, words: on, labels: z.array(line(30)).length(5, "Five words are needed, from the best to the worst") }),
  anonymous: on, technical: on,
  files: z.strictObject({ maxMb: z.number().min(1).max(FEEDBACK_MAX_MB), maxCount: z.number().int().min(1).max(10), kinds: z.array(z.enum(keysOf(FEEDBACK_FILE_KINDS))).min(1, "Choose at least one kind of file"), recordingSeconds: z.number().int().min(10).max(180) }),
  users: z.strictObject({ addInfo: on, reply: on, documents: on, withdraw: on, reopen: on, reopenDays: z.number().int().min(1).max(365) }),
  events: z.strictObject(Object.fromEntries(FEEDBACK_EVENT_KEYS.map((k) => [k, template]))),
  shortcut: z.strictObject({ label: line(24), side: z.enum(["start", "end"]) }), retention: z.strictObject({ months: z.number().int().min(0).max(240), filesMonths: z.number().int().min(0).max(240) }),
  dashboard: z.strictObject({ parts: z.array(z.enum(keysOf(FEEDBACK_PARTS))), company: on }), team: z.array(z.strictObject({ key, name, email: z.email("Enter a valid e-mail address").or(z.literal("")) })).max(60),
});

/** The settings of the Feedback Centre. One set for all companies; only the Console Admin changes it. */
@Injectable()
export class FeedbackSettingsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async read() { const row = await this.prisma.feedbackSettings.findUnique({ where: { id: "one" } }); return { config: feedbackConfig(row?.data), version: row?.version ?? 0, updatedAt: row?.updatedAt ?? null, updatedBy: row?.updatedBy ?? null }; }
  async config() { return (await this.read()).config; }

  async save(u: AuthUser, body: unknown) {
    const b = parse(z.object({ version: z.number().int().min(0), config: SCHEMA }), body); const next = b.config as unknown as FeedbackConfig;
    const problems = feedbackProblems(next); if (problems.length) throw new BadRequestException({ message: problems[0].message, fields: problems });
    const before = await this.config(); await this.stillUsed(before, next);
    const data = JSON.parse(JSON.stringify(next)) as object;
    if (b.version === 0) { const made = await this.prisma.feedbackSettings.createMany({ data: [{ id: "one", data, version: 1, updatedBy: u.name }], skipDuplicates: true }); if (!made.count) throw this.stale(); }
    else if (!(await this.prisma.feedbackSettings.updateMany({ where: { id: "one", version: b.version }, data: { data, version: { increment: 1 }, updatedBy: u.name } })).count) throw this.stale();
    const changed = (Object.keys(next) as (keyof FeedbackConfig)[]).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(next[k]));
    await this.audit.log(u, "feedback.settings_changed", { tenantId: null, entityType: "feedback_settings", entityId: "one", details: { parts: changed }, before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, next[k]])) });
    return this.read();
  }
  private stale() { return new ConflictException("Somebody else changed these settings in the meantime. Load the page again."); }

  /** What submissions still carry can be switched off, but not deleted: its name would be lost. */
  private async stillUsed(before: FeedbackConfig, next: FeedbackConfig) {
    const lost = (k: "categories" | "statuses" | "priorities" | "team") => (before[k] as { key: string; name: string }[]).filter((x) => !(next[k] as { key: string }[]).some((y) => y.key === x.key)); const refuse = (n: string, path: string) => { throw new BadRequestException({ message: `${n} is still used by submissions. Switch it off instead of deleting it.`, fields: [{ path, message: `${n} is still in use` }] }); };
    for (const x of lost("categories")) if (await this.prisma.feedback.count({ where: { category: x.key } })) refuse(x.name, "categories");
    for (const x of lost("statuses")) if (await this.prisma.feedback.count({ where: { OR: [{ status: x.key }, { waitFrom: x.key }] } })) refuse(x.name, "statuses");
    for (const x of lost("priorities")) if (await this.prisma.feedback.count({ where: { priority: x.key } })) refuse(x.name, "priorities");
    for (const x of lost("team")) if (await this.prisma.feedback.count({ where: { assignee: `team:${x.key}` } })) throw new BadRequestException({ message: `${x.name} is still responsible for submissions. Assign them to somebody else first.`, fields: [{ path: "team", message: `${x.name} is still responsible for submissions` }] });
  }
}
