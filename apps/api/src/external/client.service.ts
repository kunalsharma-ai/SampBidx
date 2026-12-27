import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { Bid, ExternalRelease, ExternalWorkspace, Prisma } from "@prisma/client";
import { canTransition, CLIENT_ANSWERS, CLIENT_STATES, clientState, countryByCode, dayText, EXT_AUDIENCES, EXT_RESEARCH_TYPES, EXT_RFQ_DOCS, EXT_URGENCY, projectState, requestPlain, requestText, type ClientRequest, type ClientState } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { nextRef } from "../common/counters";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";
import { FilesService } from "../files/files.service";
import { assignOwner, openRfq, textHash } from "../ops/flow";
import { ClientResponses, type ResponseKind } from "../portal/client-response";
import { WorkflowService } from "../workflows/workflows";
import { extActor, type ExtUser } from "./context";
import { ownRfq } from "./messages.service";
import { ExternalNews } from "./news.service";

const text = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);
const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const pick = <T extends object>(o: T) => z.enum(keys(o)).optional().or(z.literal("").transform(() => undefined));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date").optional().or(z.literal("").transform(() => undefined));
const num = (min: number, max: number, int = false) => z.preprocess((v) => (v === "" || v === null || v === undefined ? null : Number(v)), (int ? z.number({ error: "Enter a number" }).int("Enter a whole number") : z.number({ error: "Enter a number" })).min(min, `At least ${min}`).max(max, `At most ${max.toLocaleString("en-US")}`).nullable());
/** A draft may be incomplete, but every value that is there is a real one. */
const REQUEST = z.object({
  title: z.string().trim().max(200).default(""), description: text(20_000), objective: text(8000), industry: text(400), researchType: pick(EXT_RESEARCH_TYPES), methodology: text(500), category: text(80),
  countries: z.array(z.string().length(2).toUpperCase()).max(250).default([]).transform((v) => [...new Set(v)].filter((c) => countryByCode(c))), region: text(200), state: text(200), city: text(200),
  audience: text(2000), profile: text(4000), sampleSize: num(0, 10_000_000, true), ir: num(0, 100), loi: num(0, 600), demographics: text(2000), quotas: text(4000), audienceTypes: z.array(z.enum(keys(EXT_AUDIENCES))).max(3).optional(), languages: text(300),
  budget: z.string().trim().regex(/^\d{1,14}(\.\d{1,2})?$/, "Enter an amount, for example 12500").optional().or(z.literal("").transform(() => undefined)), currency: z.string().trim().length(3).toUpperCase().optional().or(z.literal("").transform(() => undefined)), breakdown: text(2000), expectations: text(4000), tax: text(1000),
  quoteBy: day, startAt: day, fieldworkBy: day, deliveryBy: day, urgency: pick(EXT_URGENCY),
  documents: z.array(z.object({ id: z.string().uuid(), name: z.string().max(200), kind: z.enum(keys(EXT_RFQ_DOCS)) })).max(20).default([]),
});
const name = (code: string) => countryByCode(code)?.name ?? code;
const include = { bids: { where: { archivedAt: null }, orderBy: { createdAt: "desc" as const }, take: 1, include: { externalReleases: { where: { kind: "QUOTATION", status: "RELEASED" }, orderBy: { number: "desc" as const }, take: 1 } } }, externalMessages: { where: { fromUs: true, needsAnswer: true, answeredAt: null }, select: { id: true } } } satisfies Prisma.RfqInclude;
type Row = Prisma.RfqGetPayload<{ include: typeof include }>;
export type Quotation = { ref: string; title: string; currency: string; quote: { grandTotal: string } & Record<string, unknown>; [k: string]: unknown };
const expired = (r: Pick<ExternalRelease, "validUntil" | "response">, now = new Date()) => !!r.validUntil && r.validUntil < now && !["ACCEPTED", "REJECTED"].includes(r.response ?? "");

/** Everything a client sees and does. Each query names the workspace and the company of the signed-in person. */
@Injectable()
export class ClientPortal {
  constructor(private prisma: PrismaService, private audit: AuditService, private files: FilesService, private news: ExternalNews, private responses: ClientResponses, private workflows: WorkflowService) {}

  private can(x: ExtUser, p: string) { return x.permissions.includes(p); }
  private quoteWhere(x: ExtUser): Prisma.ExternalReleaseWhereInput { return { tenantId: x.tenantId, workspaceId: x.workspaceId, kind: "QUOTATION", status: { in: ["RELEASED", "REPLACED"] }, bid: { clientId: x.companyId, archivedAt: null } }; }
  private async projects(tenantId: string, bidIds: string[]) { return new Map((await this.prisma.projectTracking.findMany({ where: { tenantId, bidId: { in: bidIds } } })).map((p) => { const s = projectState(p.projectStatus, { closed: !!p.closedAt, progress: p.progress }); return [p.bidId as string, { completed: ["COMPLETED", "CLOSED"].includes(s), running: !!p.projectStatus && !["COMPLETED", "CLOSED", "CANCELLED", "NEW"].includes(s), row: p }] as const; })); }

  private item(x: ExtUser, r: Row, projects: Awaited<ReturnType<ClientPortal["projects"]>>) {
    const b = r.bids[0], rel = b?.externalReleases[0], p = b && projects.get(b.id), state: ClientState = clientState({ stage: r.stage, bidStatus: b?.status, release: rel ? { status: rel.status, response: rel.response, expired: expired(rel) } : null, project: p ?? null, question: r.externalMessages.length > 0 });
    return { id: r.id, ref: r.ref, title: r.title, state, stateLabel: CLIENT_STATES[state], submittedAt: r.receivedAt, by: r.contactName, countries: r.countries.map((c) => ({ code: c, name: name(c) })), industry: r.industry, sampleSize: (r.spec as { sampleSize?: number }).sampleSize ?? null, dueAt: r.dueAt, quotationId: rel && this.can(x, "quote.view") ? rel.id : null, questions: r.externalMessages.length };
  }
  async requests(x: ExtUser) { const rows = await this.prisma.rfq.findMany({ where: ownRfq(x), include, orderBy: { receivedAt: "desc" }, take: 1000 }), projects = await this.projects(x.tenantId, rows.flatMap((r) => r.bids.map((b) => b.id))); return rows.map((r) => this.item(x, r, projects)); }

  async request(x: ExtUser, id: string) {
    const r = await this.prisma.rfq.findFirst({ where: { id, ...ownRfq(x) }, include }); if (!r) throw new NotFoundException("Request not found");
    const [projects, meta, releases, actions] = await Promise.all([this.projects(x.tenantId, r.bids.map((b) => b.id)), this.files.meta(r.attachmentIds), this.prisma.externalRelease.findMany({ where: { ...this.quoteWhere(x), bidId: { in: r.bids.map((b) => b.id) } }, orderBy: { number: "asc" } }), this.can(x, "quote.view")]);
    const q = (r.extracted as { request?: ClientRequest }).request, kinds = new Map((q?.documents ?? []).map((d) => [d.id, EXT_RFQ_DOCS[d.kind]]));
    // The history names only what the client did or received.
    const history = [{ at: r.receivedAt, text: `Request sent by ${r.contactName ?? "your team"}` }, ...(r.bids[0] ? [{ at: r.bids[0].createdAt, text: "We started to work on your quotation" }] : []), ...(actions ? releases.flatMap((v) => [{ at: v.decidedAt ?? v.requestedAt, text: v.number > 1 ? `Quotation, version ${v.number}` : "Quotation received" }, ...(v.respondedAt && v.response ? [{ at: v.respondedAt, text: `${CLIENT_ANSWERS[v.response as keyof typeof CLIENT_ANSWERS]} by ${v.respondedName}` }] : [])]) : [])].sort((a, b) => +a.at - +b.at);
    return { ...this.item(x, r, projects), sections: q ? requestText(q, name) : [], files: meta.map((f) => ({ ...f, kind: kinds.get(f.id) ?? null })), history, versions: actions ? releases.map((v) => ({ id: v.id, number: v.number, status: v.status, at: v.decidedAt })) : [] };
  }

  // ------------------------------------------------------------------ drafts and new requests
  drafts(x: ExtUser) { return this.prisma.externalDraft.findMany({ where: { workspaceId: x.workspaceId, tenantId: x.tenantId }, orderBy: { updatedAt: "desc" }, select: { id: true, title: true, updatedAt: true, createdAt: true } }); }
  async draft(x: ExtUser, id: string) { const d = await this.prisma.externalDraft.findFirst({ where: { id, workspaceId: x.workspaceId, tenantId: x.tenantId } }); if (!d) throw new NotFoundException("Draft not found"); return { id: d.id, data: d.data, updatedAt: d.updatedAt }; }
  /** Files of a request were uploaded by this person, or are already in this draft of the workspace. */
  private async papers(x: ExtUser, b: ClientRequest, known: string[]) { const fresh = b.documents.map((d) => d.id).filter((i) => !known.includes(i)); await this.files.ownIds(x, "external", fresh); return [...new Set(b.documents.map((d) => d.id))]; }
  async saveDraft(x: ExtUser, id: string | null, body: unknown) {
    const b = parse(REQUEST, body) as ClientRequest, old = id ? await this.prisma.externalDraft.findFirst({ where: { id, workspaceId: x.workspaceId, tenantId: x.tenantId } }) : null; if (id && !old) throw new NotFoundException("Draft not found");
    const attachmentIds = await this.papers(x, b, old?.attachmentIds ?? []), data = { title: b.title || null, data: b as unknown as Prisma.InputJsonValue, attachmentIds };
    if (!old && (await this.prisma.externalDraft.count({ where: { workspaceId: x.workspaceId } })) >= 100) throw new ConflictException("There are 100 drafts already. Send or delete some first.");
    const d = old ? await this.prisma.externalDraft.update({ where: { id: old.id }, data }) : await this.prisma.externalDraft.create({ data: { ...data, tenantId: x.tenantId, workspaceId: x.workspaceId, userId: x.id } });
    return { id: d.id, updatedAt: d.updatedAt };
  }
  async dropDraft(x: ExtUser, id: string) { if (!(await this.prisma.externalDraft.deleteMany({ where: { id, workspaceId: x.workspaceId, tenantId: x.tenantId } })).count) throw new NotFoundException("Draft not found"); return { ok: true }; }

  /** The request becomes an ordinary bid of the organisation, linked to the workspace. There is no second record of it. */
  async submit(x: ExtUser, body: unknown) {
    const b = parse(REQUEST.extend({ draftId: z.string().uuid().nullish() }), body), missing: { path: string; message: string }[] = [], need = (ok: unknown, path: string, message: string) => { if (!ok) missing.push({ path, message }); };
    need(b.title.length >= 3, "title", "Give your request a title"); need(b.description || b.objective, "description", "Describe what you need, or attach it and write one sentence"); need(b.countries.length, "countries", "Choose at least one country");
    const today = new Date(Date.now() - 86400_000).toISOString().slice(0, 10); for (const [k, l] of [["quoteBy", "This date"], ["startAt", "The start"], ["fieldworkBy", "The fieldwork deadline"], ["deliveryBy", "The delivery deadline"]] as const) need(!b[k] || b[k]! >= today, k, `${l} cannot be in the past`);
    need(!b.startAt || !b.deliveryBy || b.deliveryBy >= b.startAt, "deliveryBy", "Delivery cannot be before the start"); need(!b.fieldworkBy || !b.deliveryBy || b.deliveryBy >= b.fieldworkBy, "deliveryBy", "Delivery cannot be before the end of fieldwork");
    if (missing.length) throw new BadRequestException({ message: "Please complete the highlighted fields", fields: missing });
    const { draftId, ...request } = b, r = request as ClientRequest, w = x.ws, plain = requestPlain(r, name);
    const made = await this.prisma.$transaction(async (tx) => {
      const draft = draftId ? await tx.externalDraft.findFirst({ where: { id: draftId, workspaceId: x.workspaceId, tenantId: x.tenantId } }) : null; if (draftId && !draft) throw new ConflictException("This request was already sent, or its draft was deleted.");
      const attachmentIds = await this.papers(x, r, draft?.attachmentIds ?? []);
      // The draft goes with the request; pressing the button twice cannot send it twice.
      if (draft && !(await tx.externalDraft.deleteMany({ where: { id: draft.id } })).count) throw new ConflictException("This request was already sent");
      const byId = await this.inCharge(tx, w), manager = byId.manager, ref = await nextRef(tx, x.tenantId, "bid", "BID");
      const rfq = await tx.rfq.create({ data: {
        tenantId: x.tenantId, ref, title: r.title, clientId: x.companyId, source: "CLIENT_WORKSPACE", extWorkspaceId: w.id, extUserId: x.id, sourceText: plain, textHash: textHash(plain), description: [r.objective, r.description].filter(Boolean).join("\n\n"),
        contactName: x.name, contactEmail: x.email, contactPhone: w.contactPhone, senderName: x.name, senderEmail: x.email, countries: r.countries, industry: r.industry, projectCategory: r.category, budget: r.budget, currency: r.currency, priority: r.urgency ?? "NORMAL",
        dueAt: r.quoteBy ? new Date(`${r.quoteBy}T17:00:00Z`) : null, projectStartAt: r.startAt ? new Date(r.startAt) : null, attachmentIds, createdById: byId.id, ownerId: byId.id, workspaceId: manager?.workspaceId ?? null, extracted: { request: r, portalAttachmentIds: attachmentIds } as object,
        spec: { sampleSize: r.sampleSize ?? null, audience: r.audience ?? null, methodology: r.methodology ?? null, ir: r.ir ?? null, loi: r.loi ?? null, languages: r.languages ?? null, timeline: [r.fieldworkBy && `Fieldwork until ${dayText(r.fieldworkBy)}`, r.deliveryBy && `Delivery by ${dayText(r.deliveryBy)}`].filter(Boolean).join(", ") || null },
      } });
      await openRfq(tx, rfq, byId.id, `Sent by ${x.name} from the Client Workspace ${w.code}`);
      if (manager) await assignOwner(tx, rfq.id, manager, byId.id, { reason: "Account manager of the Client Workspace" });
      return rfq;
    }, { timeout: 20_000 });
    await this.audit.log(extActor(x), "external.request_sent", { entityType: "external_workspace", entityId: w.id, rfqId: made.id, ip: x.ip, details: { workspace: w.code, ref: made.ref, title: made.title } });
    await this.news.tellInside(await this.news.inside(w, { workspaceId: made.workspaceId }), { category: "rfq_received", type: "external.rfq", params: { ref: made.ref, title: made.title, company: w.company.name }, link: `/rfqs/${made.id}`, tenantId: x.tenantId });
    await this.news.tell(w.id, { kind: "request", needs: "rfq.view", except: x.id, text: `${x.name} sent the request ${made.ref} "${made.title}".`, path: `/requests/${made.id}` });
    void this.workflows.emit(x.tenantId, "rfq.created", { rfqId: made.id });
    return { id: made.id, ref: made.ref };
  }
  /** Records need somebody inside: the account manager when active, otherwise who opened the workspace, otherwise a Super Admin. */
  private async inCharge(tx: Prisma.TransactionClient, w: ExternalWorkspace) {
    const active = (id: string | null) => (id ? tx.user.findFirst({ where: { id, tenantId: w.tenantId, status: "ACTIVE" }, select: { id: true, workspaceId: true } }) : null), manager = await active(w.managerId);
    const id = manager?.id ?? (await active(w.createdById))?.id ?? (await tx.user.findFirst({ where: { tenantId: w.tenantId, role: "SUPER_ADMIN", status: "ACTIVE" }, orderBy: { createdAt: "asc" }, select: { id: true } }))?.id ?? w.createdById; return { id, manager };
  }

  // ------------------------------------------------------------------ quotations
  private short(r: ExternalRelease) { const d = r.data as unknown as Quotation; return { id: r.id, number: r.number, ref: d.ref, title: d.title, currency: d.currency, total: d.quote.grandTotal, receivedAt: r.decidedAt, validUntil: r.validUntil, expired: expired(r), replaced: r.status === "REPLACED", response: r.response, responseLabel: r.response ? CLIENT_ANSWERS[r.response as keyof typeof CLIENT_ANSWERS] : null, respondedAt: r.respondedAt, respondedBy: r.respondedName, fresh: !r.firstViewedAt }; }
  async quotations(x: ExtUser) { return (await this.prisma.externalRelease.findMany({ where: { ...this.quoteWhere(x), status: "RELEASED" }, orderBy: { decidedAt: "desc" }, take: 1000 })).map((r) => this.short(r)); }
  private async release(x: ExtUser, id: string) { const r = await this.prisma.externalRelease.findFirst({ where: { id, ...this.quoteWhere(x) }, include: { bid: true } }); if (!r) throw new NotFoundException("Quotation not found"); return r; }
  private open(r: ExternalRelease & { bid: Bid }) { return r.status === "RELEASED" && !["ACCEPTED", "REJECTED", "REVISION"].includes(r.response ?? "") && ["quotation_sent", "awaiting_response", "on_hold"].includes(r.bid.status); }
  async quotation(x: ExtUser, id: string) {
    const r = await this.release(x, id), versions = await this.prisma.externalRelease.findMany({ where: { ...this.quoteWhere(x), bidId: r.bidId }, orderBy: { number: "desc" } });
    if (!r.firstViewedAt) { await this.prisma.externalRelease.update({ where: { id }, data: { firstViewedAt: new Date() } }); await this.audit.log(extActor(x), "external.quotation_opened", { entityType: "external_workspace", entityId: x.workspaceId, rfqId: r.bid.rfqId, ip: x.ip, details: { ref: r.bid.ref, number: r.number } }); }
    const request = r.bid.rfqId ? await this.prisma.rfq.findFirst({ where: { id: r.bid.rfqId, ...ownRfq(x) }, select: { id: true, ref: true, receivedAt: true } }) : null, open = this.open(r);
    return { ...this.short(r), data: r.data, note: r.note, responseNote: r.responseNote, request, pdf: !!r.attachmentId, versions: versions.map((v) => ({ id: v.id, number: v.number, at: v.decidedAt, total: (v.data as unknown as Quotation).quote.grandTotal, response: v.response, current: v.status === "RELEASED" })), can: { decide: open && !expired(r) && this.can(x, "quote.decide"), answer: open && this.can(x, "quote.decide") } };
  }
  async pdf(x: ExtUser, id: string) { const r = await this.release(x, id), f = r.attachmentId && (await this.prisma.attachment.findFirst({ where: { id: r.attachmentId, tenantId: x.tenantId } })); if (!f) throw new NotFoundException("There is no PDF for this quotation"); return f; }

  async answer(x: ExtUser, id: string, body: unknown) {
    const b = parse(z.object({ answer: z.enum(["ACCEPT", "REJECT", "HOLD", "RESUME", "REVISION"]), note: z.string().trim().max(5000).optional(), agree: z.boolean().default(false), number: z.number().int() }), body), r = await this.release(x, id);
    if (b.number !== r.number || r.status !== "RELEASED") throw new ConflictException("There is a newer version of this quotation. Please open it."); if (!this.open(r)) throw new ConflictException("This quotation was already answered, or it is being changed. Write us a message if something should be different.");
    if ((b.answer === "REJECT" || b.answer === "REVISION") && !b.note) throw new BadRequestException({ message: b.answer === "REJECT" ? "Tell us why, so that we can do better" : "Tell us what should change", fields: [{ path: "note", message: "Required" }] });
    const by = { name: x.name, email: x.email, ip: x.ip, attachmentIds: [] as string[] }, src = { label: "Client Workspace", place: "Client Workspace", byId: (await this.inCharge(this.prisma as unknown as Prisma.TransactionClient, x.ws)).id, workflows: true };
    let bid: Bid = r.bid; const check = (k: ResponseKind) => this.responses.check(bid, { kind: k, agree: b.agree });
    if (b.answer === "RESUME" && bid.status !== "on_hold") throw new ConflictException("This quotation is not on hold");
    // From on hold every answer first takes the bid up again, so its history shows both steps.
    if (bid.status === "on_hold" && b.answer !== "RESUME" && b.answer !== "HOLD") { if ((b.answer === "ACCEPT" || b.answer === "REJECT")) this.responses.check({ ...bid, status: "awaiting_response" }, { kind: b.answer, agree: b.agree }); await this.responses.record(bid, { kind: "RESUME", ...by }, src, check("RESUME")); bid = await this.prisma.bid.findUniqueOrThrow({ where: { id: bid.id } }); }
    const outcome = b.answer === "REVISION" ? { to: canTransition(bid.status as never, "negotiation") ? ("negotiation" as const) : null, awarded: null } : check(b.answer);
    await this.responses.record(bid, { kind: b.answer, note: b.note, ...by }, src, outcome);
    const response = { ACCEPT: "ACCEPTED", REJECT: "REJECTED", HOLD: "ON_HOLD", RESUME: null, REVISION: "REVISION" }[b.answer];
    await this.prisma.externalRelease.update({ where: { id }, data: { response, responseNote: b.note ?? null, respondedAt: response ? new Date() : null, respondedById: response ? x.id : null, respondedName: response ? x.name : null, respondedIp: response ? x.ip : null } });
    await this.audit.log(extActor(x), `external.quotation_${{ ACCEPT: "accepted", REJECT: "rejected", HOLD: "held", RESUME: "resumed", REVISION: "revision_asked" }[b.answer]}`, { entityType: "external_workspace", entityId: x.workspaceId, rfqId: r.bid.rfqId, ip: x.ip, details: { ref: r.bid.ref, number: r.number, hash: r.hash, total: (r.data as unknown as Quotation).quote.grandTotal, person: x.id } });
    await this.responses.tell(r.bid, `${x.name} (${x.ws.company.name})`, { ACCEPT: "accepted the quotation", REJECT: "rejected the quotation", HOLD: "put the quotation on hold", RESUME: "took the quotation up again", REVISION: "asks for a revision" }[b.answer], x.ws.managerId ? [x.ws.managerId] : []);
    await this.news.tell(x.workspaceId, { kind: "quotation", needs: "quote.view", except: x.id, text: `${x.name} answered the quotation ${r.bid.ref}: ${response ? CLIENT_ANSWERS[response as keyof typeof CLIENT_ANSWERS].toLowerCase() : "taken up again"}.`, path: `/quotations/${id}` });
    return { ok: true };
  }

  // ------------------------------------------------------------------ projects and overview
  async projectList(x: ExtUser) {
    const rows = await this.prisma.externalRelease.findMany({ where: { ...this.quoteWhere(x), status: "RELEASED", bid: { clientId: x.companyId, archivedAt: null, status: { in: ["won", "partially_won", "converted_to_project"] } } }, include: { bid: { select: { id: true, ref: true, title: true, decidedAt: true, rfqId: true } } }, orderBy: { decidedAt: "desc" } }), projects = await this.projects(x.tenantId, rows.map((r) => r.bidId));
    return rows.map((r) => { const p = projects.get(r.bidId), t = p?.row, state = p?.completed ? "COMPLETED" : p?.running ? "ONGOING" : "APPROVED"; return { id: r.id, ref: r.bid.ref, title: r.bid.title, state, stateLabel: CLIENT_STATES[state], approvedAt: r.respondedAt ?? r.bid.decidedAt, approvedBy: r.respondedName, progress: p?.completed ? 100 : t?.progress ?? null, startDate: t?.startDate ?? null, expectedCompletion: t?.expectedCompletion ?? null, completedAt: t?.actualCompletion ?? t?.closedAt ?? null, quotationId: this.can(x, "quote.view") ? r.id : null }; });
  }

  async overview(x: ExtUser) {
    const see = (p: string) => this.can(x, p), [requests, quotations, projects, drafts, news] = await Promise.all([see("rfq.view") ? this.requests(x) : [], see("quote.view") ? this.quotations(x) : [], see("project.view") ? this.projectList(x) : [], see("rfq.submit") ? this.drafts(x) : [], this.prisma.externalNotice.findMany({ where: { userId: x.id }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, kind: true, text: true, path: true, readAt: true, createdAt: true } })]);
    const n = (...s: ClientState[]) => requests.filter((r) => s.includes(r.state)).length, now = Date.now(), waiting = quotations.filter((q) => !q.response && !q.expired), months: { month: string; sent: number; quoted: number }[] = [];
    for (let i = 5; i >= 0; i--) { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); const m = d.toISOString().slice(0, 7); months.push({ month: m, sent: requests.filter((r) => r.submittedAt.toISOString().startsWith(m)).length, quoted: quotations.filter((q) => q.receivedAt?.toISOString().startsWith(m)).length }); }
    const deadlines = [...requests.filter((r) => r.dueAt && ["SUBMITTED", "UNDER_REVIEW", "CLARIFY"].includes(r.state)).map((r) => ({ at: r.dueAt!, text: `Quotation for ${r.title}`, kind: "Quotation expected", path: `/requests/${r.id}` })), ...waiting.filter((q) => q.validUntil).map((q) => ({ at: q.validUntil!, text: q.title, kind: "Quotation valid until", path: `/quotations/${q.id}` })), ...projects.filter((p) => p.state !== "COMPLETED" && p.expectedCompletion).map((p) => ({ at: p.expectedCompletion!, text: p.title, kind: "Project delivery", path: "/projects" }))].filter((d) => +d.at > now - 86400_000).sort((a, b) => +a.at - +b.at).slice(0, 6);
    return {
      counts: { total: requests.length, review: n("SUBMITTED", "UNDER_REVIEW", "REVISING"), received: quotations.length, waiting: waiting.length, approved: projects.filter((p) => p.state === "APPROVED").length, ongoing: projects.filter((p) => p.state === "ONGOING").length, completed: projects.filter((p) => p.state === "COMPLETED").length, clarifications: requests.reduce((s, r) => s + r.questions, 0), drafts: drafts.length },
      states: Object.entries(CLIENT_STATES).map(([key, label]) => ({ key, label, count: requests.filter((r) => r.state === key).length })).filter((s) => s.count), months, deadlines, news, recent: requests.slice(0, 5), waiting: waiting.slice(0, 4), projects: projects.slice(0, 4),
    };
  }
}
