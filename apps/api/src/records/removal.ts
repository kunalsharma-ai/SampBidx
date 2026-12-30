import type { Prisma } from "@prisma/client";
import type { ImpactLine, RecordImpact, RecordKind } from "@sampbidx/core";
import { cleanTatRules } from "./tenant-settings";

type Tx = Prisma.TransactionClient;
type Files = { attachmentIds: string[] }[];
/** What stays on record about something that is gone. The outside id stops an integration from bringing it back. */
export interface Tombstone { kind: RecordKind; entityId: string; name: string; ref: string | null; externalSource?: string | null; externalId?: string | null }
export const formSource = (kind: string) => `FORM:${kind}`;

/**
 * Permanent deletion of records with everything that belongs to them. Runs inside one transaction in which the database lets
 * append-only history go (`sbx.purge`). The preview runs the very same code and rolls back, so what it shows is what happens.
 *
 * What another record still needs is kept without the link: purchase orders and invoices of a vendor when a bid goes, projects that
 * are already in SampTrek, sent e-mails. The activity log is never touched.
 */
export class Removal {
  private gone = new Map<string, number>();
  private stays = new Map<string, number>();
  private words = new Set<string>();
  private fileIds = new Set<string>();
  readonly tombstones: Tombstone[] = [];
  constructor(private tx: Tx, private tenantId: string) {}

  private took(what: string, r: number | { count: number }) { const n = typeof r === "number" ? r : r.count; if (n) this.gone.set(what, (this.gone.get(what) ?? 0) + n); }
  private left(what: string, r: number | { count: number }) { const n = typeof r === "number" ? r : r.count; if (n) this.stays.set(what, (this.stays.get(what) ?? 0) + n); }
  also(what: string, n: number) { this.took(what, n); }
  moved(what: string, n: number) { this.left(what, n); }
  note(text: string) { this.words.add(text); }
  private files(...rows: Files[]) { for (const r of rows.flat()) for (const id of r.attachmentIds) this.fileIds.add(id); }
  private file(id: string | null | undefined) { if (id) this.fileIds.add(id); }

  result(): RecordImpact {
    const lines = (m: Map<string, number>): ImpactLine[] => [...m].map(([what, count]) => ({ what, count }));
    return { removed: lines(this.gone), kept: lines(this.stays), notes: [...this.words] };
  }

  // ---------------------------------------------------------------- bids

  /** Bids with their requests. Both ids name the same thing for people: a request and its quotation share one number. */
  async bids(rfqIds: string[], bidIds: string[]) {
    if (!rfqIds.length && !bidIds.length) return;
    const { tx, tenantId } = this;
    const ofBid = { tenantId, bidId: { in: bidIds } }, ofRfq = { tenantId, rfqId: { in: rfqIds } }, either = { tenantId, OR: [{ bidId: { in: bidIds } }, { rfqId: { in: rfqIds } }] };
    const pick = { select: { attachmentIds: true } };
    const numbers = new Map((await tx.bid.findMany({ where: { id: { in: bidIds }, tenantId }, orderBy: { createdAt: "asc" }, select: { id: true, rfqId: true, ref: true, title: true } })).map((b) => [b.rfqId ?? b.id, b]));
    for (const r of await tx.rfq.findMany({ where: { id: { in: rfqIds }, tenantId }, select: { id: true, ref: true, title: true, externalSource: true, externalId: true } })) this.tombstones.push({ ...r, id: undefined, kind: "bid", entityId: r.id, name: r.title, ref: numbers.get(r.id)?.ref ?? r.ref } as Tombstone);
    for (const [key, b] of numbers) if (key === b.id) this.tombstones.push({ kind: "bid", entityId: b.id, name: b.title, ref: b.ref });
    this.files(
      await tx.rfq.findMany({ where: { id: { in: rfqIds }, tenantId }, ...pick }), await tx.rfqVendor.findMany({ where: ofRfq, ...pick }),
      await tx.bidSubmission.findMany({ where: ofBid, ...pick }), await tx.bidRemark.findMany({ where: ofBid, ...pick }),
    );
    for (const d of await tx.termsDocument.findMany({ where: ofBid, select: { attachmentId: true } })) this.file(d.attachmentId);
    for (const d of await tx.quoteDocument.findMany({ where: ofBid, select: { attachmentId: true } })) this.file(d.attachmentId);

    await this.vendorRequests((await tx.vendorRfq.findMany({ where: ofBid, select: { id: true } })).map((x) => x.id));
    this.left("purchase orders", await tx.purchaseOrder.updateMany({ where: ofBid, data: { bidId: null } }));

    // Projects SampTrek already has are real projects. They stay in the PM Dashboard under the name and number they have.
    const projects = await tx.projectTracking.findMany({ where: ofBid, select: { id: true, bidId: true, pushStatus: true, externalId: true, bidRef: true, clientName: true } });
    const live = projects.filter((p) => p.pushStatus === "PUSHED" || p.externalId);
    if (live.length) {
      const named = new Map((await tx.bid.findMany({ where: { id: { in: live.map((p) => p.bidId as string) } }, select: { id: true, ref: true, client: { select: { name: true } } } })).map((b) => [b.id, b]));
      for (const p of live) { const b = named.get(p.bidId as string); await tx.projectTracking.update({ where: { id: p.id }, data: { bidId: null, bidRef: p.bidRef ?? b?.ref, clientName: p.clientName ?? b?.client.name } }); }
      this.left("projects in SampTrek", live.length);
    }
    this.took("projects not sent to SampTrek yet", await tx.projectTracking.deleteMany({ where: ofBid }));

    this.took("quotation PDFs and documents", await tx.quoteDocument.deleteMany({ where: ofBid }));
    this.took("terms PDFs", await tx.termsDocument.deleteMany({ where: ofBid })); await tx.termsException.deleteMany({ where: ofBid });
    this.took("planned e-mails", await tx.scheduledSend.count({ where: { ...ofBid, status: { in: ["SCHEDULED", "PAUSED"] } } }));
    await tx.scheduledSend.deleteMany({ where: ofBid });
    const approvals = (await tx.approval.findMany({ where: ofBid, select: { id: true } })).map((x) => x.id);
    await this.followUps({ OR: [{ bidId: { in: bidIds } }, { targetId: { in: approvals } }] });
    this.took("follow-up tasks", await tx.followUpTask.deleteMany({ where: either }));
    await tx.emailLog.updateMany({ where: ofBid, data: { conversationId: null, sequenceId: null } });
    this.took("stored client e-mails", await tx.mailConversation.deleteMany({ where: either }));
    this.took("remarks and replies", await tx.bidRemark.deleteMany({ where: ofBid }));
    this.took("notes", await tx.rfqNote.deleteMany({ where: ofRfq }));
    await tx.feasibilityCheck.deleteMany({ where: ofBid });
    await tx.negotiationEntry.deleteMany({ where: ofBid });
    await tx.vendorActivity.deleteMany({ where: ofBid });
    await this.portalLinks(ofBid);
    this.took("change orders", await tx.changeOrder.deleteMany({ where: ofBid }));
    await this.conversations(either);
    await this.rateCards({ scope: "PROJECT", bidId: { in: bidIds } });
    this.left("sent e-mails", await tx.emailLog.updateMany({ where: ofBid, data: { bidId: null } }));
    this.left("received e-mails", await tx.inboundEmail.updateMany({ where: ofBid, data: { bidId: null, remarkId: null, status: "IGNORED", note: "Its bid was deleted" } }));

    const reviews = (await tx.reviewRequest.findMany({ where: either, select: { id: true } })).map((x) => x.id);
    await tx.approvalEvent.deleteMany({ where: { tenantId, OR: [{ bidId: { in: bidIds } }, { rfqId: { in: rfqIds } }, { reviewId: { in: reviews } }] } });
    this.took("approvals and reviews", approvals.length + (await tx.reviewRequest.deleteMany({ where: either })).count);
    this.took("cost sheets", await tx.costSheet.deleteMany({ where: ofBid }));
    this.took("quotation versions", await tx.quoteVersion.deleteMany({ where: ofBid }));
    this.took("submissions", await tx.bidSubmission.deleteMany({ where: ofBid }));
    this.took("vendor prices", await tx.rfqVendor.deleteMany({ where: ofRfq }));
    const deals = { tenantId, OR: [{ dealId: { in: rfqIds } }, { dealId: { in: bidIds } }] };
    this.took("revenue entries", await tx.revenueEntry.deleteMany({ where: deals }));
    await tx.ownershipChange.deleteMany({ where: { tenantId, entityType: "DEAL", entityId: { in: [...rfqIds, ...bidIds] } } });
    const part = { tenantId, dealId: { in: [...rfqIds, ...bidIds] } };
    await tx.bidDuty.deleteMany({ where: part }); await tx.delayReason.deleteMany({ where: part }); await tx.performanceAlert.deleteMany({ where: part });
    await tx.tatEvent.deleteMany({ where: ofRfq });
    await tx.tatNotice.deleteMany({ where: { tenantId, targetId: { in: [...rfqIds, ...bidIds] } } });
    await tx.workLock.deleteMany({ where: { key: { in: [...rfqIds.map((x) => `rfq:${x}`), ...bidIds.map((x) => `bid:${x}`)] } } });
    await this.traces([...rfqIds, ...bidIds, ...approvals]);
    await tx.rfqAssignment.deleteMany({ where: ofRfq });
    await tx.rfqStageHistory.deleteMany({ where: { rfqId: { in: rfqIds } } });
    await tx.rfq.updateMany({ where: { tenantId, duplicateOf: { in: rfqIds } }, data: { duplicateOf: null } });
    // The request as SampForce or another application sent it, with the files copied from it
    const incoming = { tenantId, rfqId: { in: rfqIds } };
    for (const r of await tx.incomingRfq.findMany({ where: incoming, select: { files: true } })) for (const f of r.files as { attachmentId?: string }[]) this.file(f.attachmentId);
    await tx.senderActivity.deleteMany({ where: { tenantId, OR: [{ rfqId: { in: rfqIds } }, { incomingId: { in: (await tx.incomingRfq.findMany({ where: incoming, select: { id: true } })).map((r) => r.id) } }] } });
    await tx.incomingRfq.deleteMany({ where: incoming });
    // Countries, status history and approvals follow the bid by themselves.
    await tx.bid.deleteMany({ where: { id: { in: bidIds }, tenantId } });
    await tx.rfq.deleteMany({ where: { id: { in: rfqIds }, tenantId } });
  }

  /** Messages that would lead nowhere, and escalations of it. */
  private async traces(ids: string[]) {
    await this.tx.customValue.deleteMany({ where: { tenantId: this.tenantId, recordId: { in: ids } } });
    if (!ids.length) return;
    await this.tx.noteLink.deleteMany({ where: { refId: { in: ids }, note: { tenantId: this.tenantId } } });
    const like = ids.map((id) => `%${id}%`);
    await this.tx.$executeRaw`DELETE FROM "Notification" WHERE "tenantId" = ${this.tenantId} AND link LIKE ANY (${like}::text[])`;
    await this.tx.$executeRaw`DELETE FROM "EscalationEvent" WHERE "tenantId" = ${this.tenantId} AND split_part("entityId", ':', 1) = ANY (${ids}::text[])`;
  }

  private async followUps(where: Prisma.FollowUpSequenceWhereInput) { this.took("automatic follow-ups", await this.tx.followUpSequence.deleteMany({ where: { AND: [{ tenantId: this.tenantId }, where] } })); }

  private async portalLinks(where: Prisma.PortalLinkWhereInput) {
    const ids = (await this.tx.portalLink.findMany({ where: { AND: [{ tenantId: this.tenantId }, where] }, select: { id: true } })).map((x) => x.id);
    if (!ids.length) return;
    this.files(await this.tx.portalAction.findMany({ where: { linkId: { in: ids } }, select: { attachmentIds: true } }));
    await this.tx.portalAction.deleteMany({ where: { linkId: { in: ids } } });
    this.took("client portal links", await this.tx.portalLink.deleteMany({ where: { id: { in: ids } } }));
  }

  private async conversations(where: Prisma.ConversationWhereInput) {
    const ids = (await this.tx.conversation.findMany({ where: { AND: [{ tenantId: this.tenantId }, where] }, select: { id: true } })).map((x) => x.id);
    if (!ids.length) return;
    this.files(await this.tx.chatMessage.findMany({ where: { conversationId: { in: ids } }, select: { attachmentIds: true } }));
    this.took("chats", await this.tx.conversation.deleteMany({ where: { id: { in: ids } } }));
  }

  // ---------------------------------------------------------------- vendors

  private async invites(where: Prisma.VendorInviteWhereInput) {
    const { tx, tenantId } = this;
    const ids = (await tx.vendorInvite.findMany({ where: { AND: [{ tenantId }, where] }, select: { id: true } })).map((x) => x.id);
    if (!ids.length) return;
    const quotes = await tx.vendorQuote.findMany({ where: { inviteId: { in: ids } }, select: { attachmentIds: true } });
    this.files(quotes); this.took("vendor quotations", quotes.length);
    // Files a vendor uploaded and never sent with a quotation. Links, events, notes and selections go with the request itself.
    this.files([{ attachmentIds: (await tx.attachment.findMany({ where: { tenantId, ownerId: { in: ids.map((x) => `vendor:${x}`) } }, select: { id: true } })).map((x) => x.id) }]);
    await tx.negotiationEntry.deleteMany({ where: { tenantId, inviteId: { in: ids } } });
    await tx.vendorActivity.deleteMany({ where: { tenantId, inviteId: { in: ids } } });
    await tx.tatNotice.deleteMany({ where: { tenantId, targetId: { in: ids } } });
    await this.followUps({ target: "VENDOR", targetId: { in: ids } });
    await tx.purchaseOrder.updateMany({ where: { tenantId, inviteId: { in: ids } }, data: { inviteId: null } });
    await this.traces(ids);
    this.took("vendor invitations", await tx.vendorInvite.deleteMany({ where: { id: { in: ids } } }));
  }

  async vendorRequests(ids: string[], itself = false) {
    if (!ids.length) return;
    const { tx, tenantId } = this;
    this.files(await tx.vendorRfq.findMany({ where: { id: { in: ids }, tenantId }, select: { attachmentIds: true } }));
    await this.invites({ vendorRfqId: { in: ids } });
    await tx.purchaseOrder.updateMany({ where: { tenantId, vendorRfqId: { in: ids } }, data: { vendorRfqId: null } }).then((r) => itself && this.left("purchase orders", r));
    await this.traces(ids);
    const r = await tx.vendorRfq.deleteMany({ where: { id: { in: ids }, tenantId } }); if (!itself) this.took("vendor requests", r);
  }

  async purchaseOrders(ids: string[], itself = false) {
    if (!ids.length) return;
    const invoices = await this.tx.vendorInvoice.findMany({ where: { tenantId: this.tenantId, poId: { in: ids } }, select: { attachmentIds: true } });
    this.files(invoices); this.took("vendor invoices", invoices.length); await this.traces(ids);
    const r = await this.tx.purchaseOrder.deleteMany({ where: { id: { in: ids }, tenantId: this.tenantId } }); if (!itself) this.took("purchase orders", r);
  }

  // ---------------------------------------------------------------- clients and vendors

  /** Companies without their bids: those are handed to `bids` first, or stop the deletion in the service. */
  async companies(ids: string[]) {
    if (!ids.length) return;
    const { tx, tenantId } = this; const theirs = { tenantId, companyId: { in: ids } };
    await this.invites({ vendorId: { in: ids } });
    await this.purchaseOrders((await tx.purchaseOrder.findMany({ where: { tenantId, vendorId: { in: ids } }, select: { id: true } })).map((x) => x.id));
    await tx.vendorActivity.deleteMany({ where: { tenantId, vendorId: { in: ids } } });
    this.left("vendor prices on bids", await tx.rfqVendor.updateMany({ where: theirs, data: { companyId: null } }));
    await this.contracts((await tx.contract.findMany({ where: theirs, select: { id: true } })).map((x) => x.id));
    await this.portalLinks({ clientId: { in: ids } });
    await this.rateCards({ companyId: { in: ids } });
    await tx.rateCardAssignment.deleteMany({ where: { clientId: { in: ids } } });
    this.took("templates made for this client", await tx.template.deleteMany({ where: { tenantId, clientId: { in: ids } } }));
    this.took("terms made for this client", await tx.termsDoc.deleteMany({ where: { tenantId, clientId: { in: ids } } }));
    const papers = await tx.clientDocument.findMany({ where: theirs, select: { attachmentId: true } });
    for (const p of papers) this.file(p.attachmentId);
    this.took("documents", papers.length);
    this.took("versions of commercial terms", await tx.companyTerms.deleteMany({ where: theirs }));
    await tx.partnerAlert.deleteMany({ where: theirs });
    await tx.ownershipChange.deleteMany({ where: { tenantId, entityType: "CLIENT", entityId: { in: ids } } });
    await tx.senderActivity.deleteMany({ where: { tenantId, companyId: { in: ids } } });
    const people = await tx.contact.findMany({ where: theirs, select: { id: true } }); await tx.customValue.deleteMany({ where: { tenantId, recordId: { in: people.map((p) => p.id) } } });
    this.took("contacts", people.length);
    // The form can be added again as a new client or vendor.
    await tx.onboardingSubmission.updateMany({ where: { ...theirs, status: "ADDED" }, data: { status: "APPROVED", addedAt: null } });
    this.left("onboarding forms", await tx.onboardingSubmission.updateMany({ where: theirs, data: { companyId: null, contactId: null } }));
    await tx.onboardingSubmission.updateMany({ where: { tenantId, duplicateOfCompanyId: { in: ids } }, data: { duplicateOfCompanyId: null } });
    this.took("turnaround rules for this client", await cleanTatRules(tx, tenantId, ids));
    for (const c of await tx.company.findMany({ where: { id: { in: ids }, tenantId }, select: { id: true, type: true, name: true, code: true, logoUrl: true, cover: true, externalSource: true, externalId: true } })) {
      this.file(c.logoUrl?.match(/[0-9a-f]{8}-[0-9a-f-]{27}/)?.[0]);
      this.file(c.cover?.match(/[0-9a-f]{8}-[0-9a-f-]{27}/)?.[0]);
      this.tombstones.push({ kind: c.type === "VENDOR" ? "vendor" : "client", entityId: c.id, name: c.name, ref: c.code, externalSource: c.externalSource, externalId: c.externalId });
    }
    await this.traces(ids);
    await tx.company.deleteMany({ where: { id: { in: ids }, tenantId } });
  }

  async contracts(ids: string[], itself = false) {
    if (!ids.length) return;
    this.files(await this.tx.contract.findMany({ where: { id: { in: ids }, tenantId: this.tenantId }, select: { attachmentIds: true } }));
    await this.portalLinks({ contractId: { in: ids } }); await this.traces(ids);
    const r = await this.tx.contract.deleteMany({ where: { id: { in: ids }, tenantId: this.tenantId } }); if (!itself) this.took("contracts", r);
  }

  async rateCards(where: Prisma.RateCardWhereInput, itself = false) {
    const { tx, tenantId } = this;
    const cards = await tx.rateCard.findMany({ where: { AND: [{ tenantId }, where] }, select: { id: true, sourceFileId: true, versions: true } }); const ids = cards.map((c) => c.id);
    if (!ids.length) return;
    for (const c of cards) { this.file(c.sourceFileId); for (const v of c.versions as { sourceFileId?: string | null }[]) this.file(v.sourceFileId); }
    await tx.contract.updateMany({ where: { tenantId, rateCardId: { in: ids } }, data: { rateCardId: null } });
    await tx.rateCard.updateMany({ where: { tenantId, parentId: { in: ids } }, data: { parentId: null } });
    const r = await tx.rateCard.deleteMany({ where: { id: { in: ids } } }); if (!itself) this.took("rate cards", r);
  }

  async onboarding(ids: string[]) {
    const { tx, tenantId } = this; const mine = { tenantId, submissionId: { in: ids } };
    const forms = await tx.onboardingSubmission.findMany({ where: { id: { in: ids }, tenantId }, select: { id: true, kind: true, name: true, ref: true, formRef: true, contentHash: true, attachmentIds: true } });
    this.files(forms);
    for (const f of forms) this.tombstones.push({ kind: f.kind === "VENDOR" ? "vendor_onboarding" : "client_onboarding", entityId: f.id, name: f.name, ref: f.ref, externalSource: formSource(f.kind), externalId: f.formRef ?? f.contentHash });
    const docs = await tx.onboardingDocument.findMany({ where: mine, select: { attachmentId: true } });
    for (const d of docs) this.file(d.attachmentId);
    this.took("documents", docs.length);
    // Deliveries hold a copy of the answers.
    await tx.onboardingDelivery.deleteMany({ where: mine });
    await tx.onboardingSubmission.updateMany({ where: { tenantId, mergedIntoId: { in: ids } }, data: { mergedIntoId: null } });
    await this.traces(ids);
    await tx.onboardingSubmission.deleteMany({ where: { id: { in: ids }, tenantId } });
  }

  // ---------------------------------------------------------------- templates, designs, reports, workflows

  async workflows(ids: string[]) {
    this.took("workflow runs", await this.tx.workflowRun.deleteMany({ where: { tenantId: this.tenantId, workflowId: { in: ids } } }));
    await this.tx.workflow.deleteMany({ where: { id: { in: ids }, tenantId: this.tenantId } });
  }
  async reports(ids: string[], itself = false) {
    if (!ids.length) return;
    this.took("report schedules", await this.tx.reportSchedule.deleteMany({ where: { tenantId: this.tenantId, savedReportId: { in: ids } } }));
    const r = await this.tx.savedReport.deleteMany({ where: { id: { in: ids }, tenantId: this.tenantId } }); if (!itself) this.took("saved reports", r);
  }
  /** Design Studio records keep their versions apart from the record. */
  private async designed(entity: string, ids: string[]) { await this.tx.designVersion.deleteMany({ where: { tenantId: this.tenantId, entity, entityId: { in: ids } } }); }
  async emailTemplates(ids: string[], itself = false) {
    if (!ids.length) return;
    const { tx, tenantId } = this;
    this.took("automatic e-mails with this template", await tx.mailAutomation.deleteMany({ where: { tenantId, templateId: { in: ids } } }));
    await tx.designSchedule.deleteMany({ where: { tenantId, targetId: { in: ids } } });
    this.left("sent e-mails", await tx.emailLog.updateMany({ where: { tenantId, templateId: { in: ids } }, data: { templateId: null } }));
    await this.designed("EMAIL", ids);
    const r = await tx.mailTemplate.deleteMany({ where: { id: { in: ids }, tenantId } }); if (!itself) this.took("own e-mail templates", r);
  }
  async themes(ids: string[], itself = false) {
    if (!ids.length) return;
    await this.tx.designSchedule.deleteMany({ where: { tenantId: this.tenantId, targetId: { in: ids } } }); await this.designed("THEME", ids);
    const r = await this.tx.appTheme.deleteMany({ where: { id: { in: ids }, tenantId: this.tenantId } }); if (!itself) this.took("own themes", r);
  }
  async components(ids: string[]) { await this.designed("COMPONENT", ids); await this.tx.designComponent.deleteMany({ where: { id: { in: ids }, tenantId: this.tenantId } }); }
  async designDocuments(ids: string[], itself = false) {
    if (!ids.length) return;
    await this.designed("DOCUMENT", ids);
    const r = await this.tx.designDocument.deleteMany({ where: { id: { in: ids }, tenantId: this.tenantId } }); if (!itself) this.took("own document designs", r);
  }

  // ---------------------------------------------------------------- people and teams

  /**
   * The account goes with everything personal in it. The row itself stays without any of it, except the name, because bids, approvals
   * and the activity log say who did the work. The e-mail address is free again.
   */
  async people(ids: string[], byId: string) {
    const { tx, tenantId } = this; const own = { tenantId, userId: { in: ids } };
    const users = await tx.user.findMany({ where: { id: { in: ids }, tenantId }, select: { id: true, email: true } });
    await tx.session.deleteMany({ where: { userId: { in: ids } } });
    await tx.userIdentity.deleteMany({ where: { userId: { in: ids } } });
    // The person stays in the Relationship Owner Directory with the business they brought, without an account.
    this.left("Relationship Owner entries", await tx.relationshipOwner.updateMany({ where: own, data: { userId: null } }));
    this.took("bid drafts", await tx.bidDraft.deleteMany({ where: own }));
    await tx.notification.deleteMany({ where: { userId: { in: ids } } });
    this.took("personal mail connections", await tx.smtpConfig.deleteMany({ where: { tenantId, scope: "USER", ownerUserId: { in: ids } } }));
    await tx.mailUserSettings.deleteMany({ where: { userId: { in: ids } } });
    await tx.oAuthState.deleteMany({ where: { userId: { in: ids } } });
    await this.emailTemplates((await tx.mailTemplate.findMany({ where: { tenantId, scope: "USER", ownerUserId: { in: ids } }, select: { id: true } })).map((x) => x.id));
    this.took("signatures", await tx.template.deleteMany({ where: { tenantId, kind: "SIGNATURE", scope: "USER", userId: { in: ids } } }));
    await this.themes((await tx.appTheme.findMany({ where: { tenantId, ownerId: { in: ids } }, select: { id: true } })).map((x) => x.id));
    await this.designDocuments((await tx.designDocument.findMany({ where: { tenantId, ownerId: { in: ids } }, select: { id: true } })).map((x) => x.id));
    await tx.savedFilter.deleteMany({ where: own });
    await this.reports((await tx.savedReport.findMany({ where: { tenantId, ownerId: { in: ids }, shared: false }, select: { id: true } })).map((x) => x.id));
    this.took("report schedules", await tx.reportSchedule.deleteMany({ where: { tenantId, ownerId: { in: ids } } }));
    for (const x of await tx.reportExport.findMany({ where: own, select: { attachmentId: true } })) this.file(x.attachmentId);
    await tx.reportExport.deleteMany({ where: own });
    await tx.integrationUserLink.deleteMany({ where: own });
    for (const x of await tx.attachment.findMany({ where: { tenantId, ownerId: { in: ids }, scope: { startsWith: "profile_" } }, select: { id: true } })) this.file(x.id);
    for (const x of await tx.noteFile.findMany({ where: { note: { userId: { in: ids } } }, select: { attachmentId: true } })) this.file(x.attachmentId);
    this.took("personal notes", await tx.quickNote.deleteMany({ where: { userId: { in: ids } } }));
    for (const t of [tx.noteFolder, tx.noteShare, tx.noteReminder] as { deleteMany(a: object): Promise<unknown> }[]) await t.deleteMany({ where: { userId: { in: ids } } });
    this.took("screenshots and recordings", await tx.capture.deleteMany({ where: { userId: { in: ids } } }));
    for (const t of [tx.captureLink, tx.captureFolder, tx.captureSetting] as { deleteMany(a: object): Promise<unknown> }[]) await t.deleteMany({ where: { userId: { in: ids } } });
    this.took("personal profiles", await tx.profile.deleteMany({ where: { userId: { in: ids } } }));
    await tx.controlRule.deleteMany({ where: { tenantId, scope: "USER", target: { in: ids } } });
    // Feedback stays without the address of the person and without the link to the account.
    this.left("feedback submissions", await tx.feedback.updateMany({ where: own, data: { userId: null, authorEmail: null } }));
    await tx.presence.deleteMany({ where: { userId: { in: ids } } });
    await tx.workDay.deleteMany({ where: own });
    await tx.absence.deleteMany({ where: own });
    await tx.workAlert.deleteMany({ where: own });
    this.took("appraisals", await tx.appraisal.deleteMany({ where: own }));
    this.took("kept performance results", await tx.performanceRecord.deleteMany({ where: own }));
    await tx.performanceNote.deleteMany({ where: own }); await tx.performanceAlert.deleteMany({ where: own }); await tx.delayReason.deleteMany({ where: own });
    await tx.workTarget.deleteMany({ where: { tenantId, scope: "USER", scopeId: { in: ids } } });
    await tx.workLock.deleteMany({ where: own });
    await tx.accessRequest.deleteMany({ where: own });
    await tx.activationLink.deleteMany({ where: { userId: { in: ids } } });
    await tx.registration.deleteMany({ where: { userId: { in: ids } } });
    await tx.invitation.updateMany({ where: { tenantId, createdById: { in: ids }, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    const mails = users.map((u) => u.email.toLowerCase());
    await tx.$executeRaw`DELETE FROM "AuthCode" WHERE "userId" = ANY (${ids}::text[]) OR lower(email) = ANY (${mails}::text[])`;
    await tx.$executeRaw`DELETE FROM "LoginEvent" WHERE "userId" = ANY (${ids}::text[]) OR lower(email) = ANY (${mails}::text[])`;
    await tx.emailLog.updateMany({ where: { tenantId, sentById: { in: ids }, status: { in: ["DRAFT", "SCHEDULED"] } }, data: { status: "CANCELLED", bodyEnc: null, nextAttemptAt: null, error: "The account of the sender was deleted" } });
    // Lists of people in rules, reports and templates.
    for (const id of ids) {
      await tx.$executeRaw`UPDATE "ReportSchedule" SET "recipientIds" = array_remove("recipientIds", ${id}) WHERE "tenantId" = ${tenantId} AND ${id} = ANY ("recipientIds")`;
      await tx.$executeRaw`UPDATE "SampConnectState" SET "supportMemberIds" = array_remove("supportMemberIds", ${id}), "supportSentIds" = array_remove("supportSentIds", ${id}) WHERE "tenantId" = ${tenantId}`;
      await tx.$executeRaw`UPDATE "EscalationRule" SET "userIds" = array_remove("userIds", ${id}) WHERE "tenantId" = ${tenantId} AND ${id} = ANY ("userIds")`;
      await tx.$executeRaw`UPDATE "MailTemplate" SET "editorIds" = array_remove("editorIds", ${id}), "favoriteBy" = array_remove("favoriteBy", ${id}) WHERE "tenantId" = ${tenantId} AND (${id} = ANY ("editorIds") OR ${id} = ANY ("favoriteBy"))`;
      await tx.$executeRaw`UPDATE "Presence" SET "audienceIds" = array_remove("audienceIds", ${id}) WHERE "tenantId" = ${tenantId} AND ${id} = ANY ("audienceIds")`;
      await tx.$executeRaw`UPDATE "EmailPolicy" SET "userOverrides" = "userOverrides" - ${id} WHERE "tenantId" = ${tenantId}`;
      // An address that nobody can own, so that the real one can be invited again.
      await tx.user.update({ where: { id }, data: {
        email: `deleted-${id}@deleted.invalid`, username: null, passwordHash: "deleted", mustChangePassword: true, tempPasswordExpiresAt: null, status: "ARCHIVED", failedLogins: 0, lockedUntil: null,
        mfaEnabled: false, mfaSecretEnc: null, mfaPendingSecretEnc: null, preferences: {}, access: {}, manageScope: "TEAMS", managedTeamIds: [], mayManageAdmins: false, mayManageSuperAdmins: false, managedById: null, accessTemplate: null, suspendedAt: null, statusReason: null, workspaceId: null,
        title: null, phone: null, profile: {}, employeeCode: null, department: null, projectCategories: [], responsibilities: null, capacity: null, lastLoginAt: null, deletedAt: new Date(), archivedById: byId,
      } });
    }
    this.note("Bids, approvals and the activity log keep the name of the person. Everything else about the account is erased.");
  }

  async teams(ids: string[]) {
    const { tx, tenantId } = this;
    for (const id of ids) {
      const t = await tx.workspace.findFirstOrThrow({ where: { id, tenantId }, select: { parentId: true, parent: { select: { archivedAt: true } } } });
      const up = t.parent && !t.parent.archivedAt ? t.parentId : null; const to = { data: { workspaceId: up } }, of = { where: { tenantId, workspaceId: id } };
      this.left("people without this team", await tx.user.updateMany({ where: { ...of.where, deletedAt: null }, data: { workspaceId: null } }));
      await tx.user.updateMany({ ...of, data: { workspaceId: null } });
      await tx.workspace.updateMany({ where: { tenantId, parentId: id }, data: { parentId: t.parentId } });
      this.left("bids", await tx.rfq.updateMany({ ...of, ...to }));
      await tx.bid.updateMany({ ...of, ...to }); await tx.emailLog.updateMany({ ...of, ...to }); await tx.mailTemplate.updateMany({ ...of, ...to });
      this.took("mail connections of the team", await tx.smtpConfig.deleteMany({ where: { tenantId, scope: "WORKSPACE", workspaceId: id } }));
      await tx.invitation.updateMany({ where: { ...of.where, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.invitation.updateMany({ ...of, data: { workspaceId: null } });
      await tx.$executeRaw`UPDATE "User" SET "managedTeamIds" = array_remove("managedTeamIds", ${id}) WHERE "tenantId" = ${tenantId} AND ${id} = ANY ("managedTeamIds")`;
      await tx.workTarget.deleteMany({ where: { tenantId, scope: { in: ["TEAM", "TEAM_TOTAL"] }, scopeId: id } });
      await tx.$executeRaw`UPDATE "EmailPolicy" SET "workspaceOverrides" = "workspaceOverrides" - ${id} WHERE "tenantId" = ${tenantId}`;
      await tx.$executeRaw`UPDATE "DesignSettings" SET data = data #- ARRAY['theme', 'teams', ${id}] WHERE "tenantId" = ${tenantId}`;
      await tx.workspace.delete({ where: { id } });
    }
    if (this.stays.has("bids")) this.note("Bids of the team move to the team above it. Without one they belong to no team, and Super Admins still see them.");
  }

  // ---------------------------------------------------------------- files

  /** Files of what was deleted, unless something that stays still shows them. The columns that hold files come from the database itself. */
  async sweepFiles() {
    const ids = [...this.fileIds]; if (!ids.length) return;
    const cols = await this.tx.$queryRaw<{ t: string; c: string; many: boolean }[]>`
      SELECT table_name AS t, column_name AS c, data_type = 'ARRAY' AS many FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name IN ('attachmentId', 'attachmentIds', 'sourceFileId', 'imageIds') AND data_type IN ('ARRAY', 'text')`;
    const used = new Set<string>();
    for (const { t, c, many } of cols) {
      const rows = await this.tx.$queryRawUnsafe<{ id: string }[]>(many ? `SELECT DISTINCT x AS id FROM "${t}", unnest("${c}") x WHERE "${c}" && $1::text[] AND x = ANY ($1::text[])` : `SELECT DISTINCT "${c}" AS id FROM "${t}" WHERE "${c}" = ANY ($1::text[])`, ids);
      for (const r of rows) used.add(r.id);
    }
    this.took("files", await this.tx.attachment.deleteMany({ where: { tenantId: this.tenantId, id: { in: ids.filter((x) => !used.has(x)) } } }));
  }
}
