import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AuthUser } from "../common/context";
import { CurrentUser, Platform, RequireFeature } from "../common/decorators";
import { AuditService } from "../common/audit.service";
import { sendTable, type TableSheet } from "../common/table";
import { FeedbackInsights } from "./insights.service";
import { FeedbackService } from "./feedback.service";
import { FeedbackSettingsService } from "./settings.service";

/** The Feedback Centre of every person: their own submissions and nothing else. */
@RequireFeature("feedback")
@Controller("feedback")
export class FeedbackController {
  constructor(private svc: FeedbackService) {}
  @Get("setup") setup(@CurrentUser() u: AuthUser) { return this.svc.setup(u); }
  @Get() mine(@CurrentUser() u: AuthUser, @Query() q: unknown) { return this.svc.mine(u, q); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.create(u, b); }
  @Post("files") upload(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.upload(u, b, u.tenantId); }
  @Get(":id") one(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.one(u, id); }
  @Post(":id/reply") reply(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.reply(u, id, b); }
  @Post(":id/withdraw") withdraw(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.withdraw(u, id, b); }
  @Post(":id/reopen") reopen(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.reopen(u, id, b); }
}

/** Files of the figures and of the list, for the Console and for companies. */
class Files {
  constructor(protected svc: FeedbackService, protected facts: FeedbackInsights, protected audit: AuditService) {}
  protected async file(u: AuthUser, res: Response, q: Record<string, string>) {
    const f = await this.facts.submissions(u, q); await this.audit.log(u, "feedback.exported", { tenantId: u.tenantId, entityType: "feedback", details: { rows: f.count, format: q.format ?? "xlsx" } });
    return sendTable(res, q.format ?? "xlsx", "feedback", f.header, f.rows, [], { by: u.name, company: "SampBidx Feedback & Suggestions", facts: [["Submissions", String(f.count)], ["Open", String(f.open)]] });
  }
  protected async report(u: AuthUser, res: Response, q: Record<string, string>) {
    const [o, i] = await Promise.all([this.facts.overview(u, q), this.facts.insights(u, q)]); const group = (name: string, l: typeof i.requests): TableSheet => ({ name, header: ["Topic", "Submissions", "Companies", "Open", "Grouped by", "References"], rows: l.map((g) => [g.title, g.count, g.companies, g.open, g.topicId ? "Linked by the team" : g.suggested ? "Similar words" : "", g.items.map((r) => r.ref).join(", ")]) }); const hours = (n: number | null | undefined) => (n === null || n === undefined ? "No data" : n);
    const totals: unknown[][] = [["Submissions", o.totals.total], ["New", o.totals.new], ["Under review", o.totals.review], ["In progress", o.totals.progress], ["Awaiting user response", o.totals.waiting], ["Planned", o.totals.planned], ["Resolved", o.totals.resolved], ["Rejected", o.totals.rejected], ["Closed", o.totals.closed], ["Withdrawn", o.totals.withdrawn], ["Unanswered questions", o.totals.questions], ["Critical problems", o.totals.critical], ...(o.speed ? [["Average time to a solution (hours)", hours(o.speed.resolutionHours)], ["Average time to the first answer (hours)", hours(o.speed.answerHours)]] : []), ...(o.satisfaction ? [["Average rating (1 to 5)", hours(o.satisfaction.average)], ["Ratings given", o.satisfaction.count]] : [])];
    await this.audit.log(u, "feedback.exported", { tenantId: u.tenantId, entityType: "feedback", details: { report: "insights", format: q.format ?? "xlsx" } });
    return sendTable(res, q.format ?? "xlsx", "feedback-insights", ["Figure", "Value"], totals, [
      group("Requested features", i.requests), group("Reported issues", i.issues), group("Usability", i.usability), group("Recurring complaints", i.complaints), { name: "Negative by module", header: ["Module", "Submissions"], rows: i.negativeModules.map((m) => [m.name, m.count]) }, { name: "Appreciated modules", header: ["Module", "Submissions"], rows: i.appreciated.map((m) => [m.name, m.count]) },
      { name: "Satisfaction", header: ["Month", "Average rating", "Ratings"], rows: i.satisfaction.map((m) => [m.month, m.average ?? "", m.count]) }, { name: "Pending suggestions", header: ["Reference", "Title", "Status", "Days open"], rows: i.pending.oldest.map((p) => [p.ref, p.title, p.status, p.days]) }, { name: "Performance", header: ["Category", "Received", "Resolved", "Open", "Hours to a solution", "Hours to the first answer"], rows: i.performance.map((p) => [p.name, p.received, p.resolved, p.open, p.hours ?? "", p.answerHours ?? ""]) },
    ], { by: u.name, company: "SampBidx Feedback & Suggestions", sheet: "Overview" });
  }
}

/** For people of a company to whom the Console gave "Feedback Management": the feedback of their company, or of their teams. */
@RequireFeature("feedback_manage")
@Controller("feedback-desk")
export class FeedbackDeskController extends Files {
  constructor(svc: FeedbackService, facts: FeedbackInsights, audit: AuditService) { super(svc, facts, audit); }
  @Get("options") options(@CurrentUser() u: AuthUser) { return this.svc.options(u); }
  @Get("overview") overview(@CurrentUser() u: AuthUser, @Query() q: unknown) { return this.facts.overview(u, q); }
  @Get("insights") insights(@CurrentUser() u: AuthUser, @Query() q: unknown) { return this.facts.insights(u, q); }
  @Get("export") export(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>, @Res() res: Response) { return this.file(u, res, q); }
  @Get("insights/export") exportInsights(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>, @Res() res: Response) { return this.report(u, res, q); }
  @Get("items") list(@CurrentUser() u: AuthUser, @Query() q: unknown) { return this.svc.list(u, q); }
  @Get("items/:id") one(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.detail(u, id); }
  @Get("items/:id/people") people(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.people(u, id); }
  @Patch("items/:id") change(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.change(u, id, b); }
  @Post("items/:id/assign") assign(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.assign(u, id, b); }
  @Post("items/:id/messages") message(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.message(u, id, b); }
  @Post("items/:id/notes") note(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.addNote(u, id, b); }
  @Post("items/:id/files") async upload(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { const { f } = await this.svc.find(u, id); return this.svc.upload(u, b, f.tenantId, true); }
  @Post("items/:id/archive") archive(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.archive(u, id, true); }
  @Post("items/:id/restore") restore(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.archive(u, id, false); }
}

/** The Console Admin: all submissions, planned work and the settings of the Feedback Centre. */
@Platform()
@Controller("console/feedback")
export class ConsoleFeedbackController extends Files {
  constructor(svc: FeedbackService, facts: FeedbackInsights, audit: AuditService, private settings: FeedbackSettingsService) { super(svc, facts, audit); }
  @Get("options") options(@CurrentUser() u: AuthUser) { return this.svc.options(u); }
  @Get("overview") overview(@CurrentUser() u: AuthUser, @Query() q: unknown) { return this.facts.overview(u, q); }
  @Get("insights") insights(@CurrentUser() u: AuthUser, @Query() q: unknown) { return this.facts.insights(u, q); }
  @Get("export") export(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>, @Res() res: Response) { return this.file(u, res, q); }
  @Get("insights/export") exportInsights(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>, @Res() res: Response) { return this.report(u, res, q); }
  @Get("settings") read() { return this.settings.read(); }
  @Put("settings") save(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.settings.save(u, b); }
  @Get("topics") topics() { return this.svc.topics(); }
  @Post("topics") addTopic(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveTopic(u, null, b); }
  @Patch("topics/:id") changeTopic(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.saveTopic(u, id, b); }
  @Delete("topics/:id") dropTopic(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.dropTopic(u, id); }
  @Get("items") list(@CurrentUser() u: AuthUser, @Query() q: unknown) { return this.svc.list(u, q); }
  @Get("items/:id") one(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.detail(u, id); }
  @Get("items/:id/people") people(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.people(u, id); }
  @Get("items/:id/similar") similar(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.similar(u, id); }
  @Patch("items/:id") change(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.change(u, id, b); }
  @Put("items/:id/topic") link(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: { topicId?: string | null }) { return this.svc.link(u, id, typeof b?.topicId === "string" ? b.topicId : null); }
  @Post("items/:id/assign") assign(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.assign(u, id, b); }
  @Post("items/:id/messages") message(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.message(u, id, b); }
  @Post("items/:id/notes") note(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.addNote(u, id, b); }
  @Post("items/:id/files") async upload(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { const { f } = await this.svc.find(u, id); return this.svc.upload(u, b, f.tenantId, true); }
  @Post("items/:id/archive") archive(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.archive(u, id, true); }
  @Post("items/:id/restore") restore(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.archive(u, id, false); }
  @Delete("items/:id") purge(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.purge(u, id, b); }
}
