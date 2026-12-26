import type { AuditLog } from "@prisma/client";
import { BID_STATUS_LABELS, DOCUMENT_TYPES, FOLLOWUP_TASK_TYPES, formatMinutes, MAIL_PURPOSES, NOTE_KINDS, SUBMISSION_METHODS, wentOut, type ActivityGroup, type BidStatus } from "@sampbidx/core";
import { can, type AuthUser } from "../common/context";
import { QUOTE_KINDS, remarkLabel, sourceLabel, VERSION_EVENT, type Loaded } from "./bid-360.service";

/** `byName` is set where no person did it, or where the record keeps only a name. */
export interface Activity { id: string; at: Date; group: ActivityGroup; what: string; by: string | null; byName: string | null; detail: string | null; tone: "ok" | "warn" | "bad" | "info" | null }

/**
 * Changes that only the audit log knows, with the right a reader needs. Everything else comes from the records of the bid
 * themselves, because the log archive moves old audit entries away and the history of a bid must stay complete.
 */
const LOGGED: Record<string, [ActivityGroup, string, (string | null)?]> = {
  "rfq.updated": ["request", "Request details changed"], "bid.updated": ["request", "Bid details changed"], "rfq.reviewed": ["request", "Specifications reviewed"], "rfq.file_removed": ["document", "File removed"], "rfq.opened": ["request", "Bid opened for the first time"], "rfq.lock_taken_over": ["request", "Editing taken over"],
  "bid.countries_saved": ["quotation", "Countries and sample saved"], "bid.countries_bulk_apply": ["quotation", "Values applied to several countries"], "bid.countries_undo": ["quotation", "Change of countries undone"], "bid.sample_allocated": ["quotation", "Sample distributed"], "bid.feasibility": ["quotation", "Feasibility checked"],
  "bid.pricing_saved": ["quotation", "Prices saved", "view_selling"], "quotation.details_saved": ["quotation", "Quotation details saved", "view_selling"], "costing.saved": ["quotation", "Cost sheet saved", "view_costs"], "costing.method_chosen": ["quotation", "Pricing method chosen", "costing"], "costing.applied": ["quotation", "Costing used for the price", "costing"], "costing.released": ["quotation", "Lines released from the costing", "costing"], "ratecard.requested": ["quotation", "Rate card requested", "costing"],
  "bid.vendor_costs_applied": ["vendor", "Vendor costs taken over", "view_costs"],
  "rfq.team_changed": ["team", "Team changed"], "bid.duty_given": ["team", "Responsibility given"], "bid.duty_ended": ["team", "Responsibility ended"], "bid.duty_done": ["team", "Responsibility completed"], "bid.recipients_changed": ["email", "Recipients changed"], "rfq.reminder_sent": ["team", "Reminder sent to the owner"], "rfq.clarification_resolved": ["note", "Question answered"], "bid.submission_updated": ["client", "Submission updated"], "bid.reason_changed": ["status", "Reason of the result changed"],
  "email.chain_added": ["email", "Client's e-mail added"], "email.chain_chosen": ["email", "E-mail conversation chosen"], "followup.policy_cancelled": ["followup", "Planned follow-ups cancelled"], "followup.create": ["followup", "Follow-up plan started"], "document.downloaded": ["document", "Quotation downloaded", "view_selling"], "bid.summary_downloaded": ["document", "Bid summary downloaded"],
  "portal.link": ["client", "Client portal link made"], "portal.revoke": ["client", "Client portal link withdrawn"], "vendor.updated": ["vendor", "Vendor entry changed", "vendor_coordination"], "vendor.removed": ["vendor", "Vendor removed", "vendor_coordination"], "change_order.create": ["quotation", "Change order made", "change_orders"],
};
export const LOGGED_ACTIONS = Object.keys(LOGGED);
const DECIDED: Record<string, [string, Activity["tone"]]> = { REQUESTED: ["Approval requested", "info"], APPROVED: ["Quotation approved", "ok"], AUTO_APPROVED: ["Approved by the approval policy", "ok"], RETURNED: ["Returned for changes", "warn"], REJECTED: ["Quotation rejected", "bad"], INVALIDATED: ["Approval cancelled", "warn"], ESCALATED: ["Escalated to a Super Admin", "warn"], COMMENTED: ["Comment on the approval", null] };
const TAT: Record<string, string> = { STARTED: "TAT started", RULE: "Another TAT rule applies", SET: "Own TAT set", EXTENDED: "TAT extended" };
const TALK: Record<string, string> = { ORIGINAL: "First offer recorded", CLIENT_COUNTER: "Client made a counter-offer", REVISED: "Revised offer recorded", DISCOUNT: "Discount recorded", AGREED: "Price agreed with the client", NOTE: "Note on the negotiation" };
const TEAM_ROLE: Record<string, string> = { OWNER: "Bid Executive", COLLABORATOR: "Collaborator", BACKUP: "Backup", VIEWER: "Viewer" };
export interface FileRow { id: string; name: string; mime: string; size: number; ownerId: string; createdAt: Date; scope: string; tenantId: string | null }

/** Everything that happened on a bid, newest first, without what the reader may not know. */
export function activities(u: AuthUser, d: Loaded, audit: AuditLog[], files: Map<string, FileRow>): Activity[] {
  const out: Activity[] = []; const money = can(u, "view_selling"), tat = can(u, "tat"), vendors = can(u, "vendor_coordination");
  const add = (id: string, at: Date | null | undefined, group: ActivityGroup, what: string, by: string | null | undefined, detail?: string | null, tone: Activity["tone"] = null, byName: string | null = null) => { if (at) out.push({ id, at, group, what, by: by ?? null, byName: by ? null : byName, detail: detail?.slice(0, 400) || null, tone }); };
  const status = (s: string) => BID_STATUS_LABELS[s as BidStatus] ?? s; const { rfq, bid } = d; const list = (x: string[]) => x.join(", ");
  if (rfq) add(`r${rfq.id}`, rfq.receivedAt, "request", "RFQ received", null, rfq.emailSubject, "info", rfq.senderName ?? rfq.contactName ?? sourceLabel(rfq.source));
  if (rfq) add(`n${rfq.id}`, rfq.createdAt, "request", "Request registered", rfq.createdById, sourceLabel(rfq.source), null, "Connected system");
  for (const a of d.assignments) {
    add(`a${a.id}`, a.assignedAt, "team", a.role === "OWNER" ? "Bid assigned" : "Added to the team", a.assignedById, `@${a.userId} · ${TEAM_ROLE[a.role] ?? a.role}`, null, "SampBidX");
    if (a.endedAt && a.role !== "OWNER") add(`e${a.id}`, a.endedAt, "team", a.endReason ?? "Removed from the team", null, `@${a.userId}`, null, "SampBidX");
  }
  for (const h of d.history) { if (!h.from) add(`h${h.id}`, h.at, "status", "Bid created", h.byId, null, "ok"); else add(`h${h.id}`, h.at, "status", `Status: ${status(h.to)}`, h.byId, h.note, ["won", "partially_won", "converted_to_project"].includes(h.to) ? "ok" : ["lost", "cancelled", "no_bid"].includes(h.to) ? "bad" : null); }
  if (!d.history.length) add(`b${bid.id}`, bid.createdAt, "status", "Bid created", null, null, "ok");
  for (const c of d.costings) add(`c${c.id}`, c.at, "quotation", c.round === d.costings[0].round ? "Quotation prepared" : "Quotation revised", c.userId, null, "ok");
  for (const v of d.versions) add(`v${v.id}`, v.createdAt, "quotation", `Version ${v.number} kept`, v.createdById, [VERSION_EVENT[v.event] ?? v.event, money && v.grandTotal ? `${v.currency} ${v.grandTotal.toFixed(2)}` : null].filter(Boolean).join(" · "), null, "Approval policy");
  for (const e of d.events) { const x = DECIDED[e.action] ?? [e.action, null]; add(`p${e.id}`, e.at, "approval", e.kind === "QUOTATION" ? x[0] : e.action === "REQUESTED" ? "Internal review requested" : `Internal review: ${x[0]}`, e.byId, e.comment, x[1], "Approval policy"); }
  // Bids from before approval events existed
  if (!d.events.length) for (const a of d.approvals) { add(`q${a.id}`, a.createdAt, "approval", DECIDED.REQUESTED[0], a.requestedById, null, "info"); if (a.decidedAt && DECIDED[a.status]) add(`d${a.id}`, a.decidedAt, "approval", DECIDED[a.status][0], a.decidedById, a.comment, DECIDED[a.status][1], "Approval policy"); }
  for (const m of d.mails) {
    const kind = MAIL_PURPOSES[m.purpose as keyof typeof MAIL_PURPOSES] ?? (QUOTE_KINDS.includes(m.kind) ? "Quotation" : null); const about = [kind, m.subject].filter(Boolean).join(" · ");
    if (wentOut(m)) add(`m${m.id}`, m.sentAt ?? m.createdAt, "email", m.automatic ? "E-mail sent automatically" : "E-mail sent", m.sentById, `${about} · ${list(m.to)}`, "info");
    if (m.deliveredAt) add(`md${m.id}`, m.deliveredAt, "email", "Delivery confirmed", null, about, "ok", m.provider ?? "Mail provider");
    if (m.bouncedAt || m.status === "BOUNCED") add(`mb${m.id}`, m.bouncedAt ?? m.sentAt ?? m.createdAt, "email", "E-mail returned", null, [about, m.error].filter(Boolean).join(" · "), "bad", m.provider ?? "Mail provider");
    if (m.status === "FAILED") add(`mf${m.id}`, m.createdAt, "email", "E-mail could not be sent", m.sentById, [about, m.error].filter(Boolean).join(" · "), "bad");
  }
  for (const s of d.scheduled) add(`s${s.id}`, s.createdAt, "email", "Quotation e-mail planned", s.createdById, `${s.subject} · ${list(s.to)}`);
  for (const s of d.submissions) { add(`u${s.id}`, s.submittedAt, "client", "Submission recorded", s.submittedById, [SUBMISSION_METHODS[s.method as keyof typeof SUBMISSION_METHODS] ?? s.method, s.recipient, s.confirmationRef?.startsWith("<") ? null : s.confirmationRef].filter(Boolean).join(" · "), "ok"); if (s.clientResponse && s.respondedAt) add(`ur${s.id}`, s.respondedAt, "client", "Client response recorded", null, s.clientResponse, "info", "Client"); }
  for (const r of d.remarks) add(`k${r.id}`, r.createdAt, r.kind === "CLIENT_FEEDBACK" ? "client" : "note", r.kind === "CLIENT_FEEDBACK" ? "Client response recorded" : remarkLabel(r.kind), r.byId, r.text, r.kind === "CLIENT_FEEDBACK" ? "info" : null);
  for (const n of d.notes) add(`t${n.id}`, n.createdAt, "note", NOTE_KINDS[n.kind as keyof typeof NOTE_KINDS] ?? n.kind, n.byId, n.text);
  for (const t of d.tasks) { const type = FOLLOWUP_TASK_TYPES[t.type as keyof typeof FOLLOWUP_TASK_TYPES] ?? t.type; add(`f${t.id}`, t.createdAt, "followup", "Follow-up planned", t.createdById, `${type} · ${t.nextAction}`); if (t.status === "COMPLETED") add(`fd${t.id}`, t.completedAt ?? t.updatedAt, "followup", "Follow-up finished", t.assigneeId, [type, t.outcome].filter(Boolean).join(" · "), "ok"); }
  if (tat) for (const e of d.tat) add(`w${e.id}`, e.at, "tat", TAT[e.kind] ?? e.kind, e.byId, [formatMinutes(e.minutes), e.reason ?? e.ruleName].filter(Boolean).join(" · "), e.kind === "EXTENDED" ? "warn" : null, "SampBidX");
  if (money) for (const n of d.negotiations) add(`g${n.id}`, n.createdAt, "client", TALK[n.kind] ?? "Negotiation", n.byUserId, [n.amount ? `${n.currency ?? bid.currency} ${n.amount.toFixed(2)}` : null, n.note].filter(Boolean).join(" · "), n.kind === "AGREED" ? "ok" : null);
  // Requests to vendors and their quotations, only for people who may see them. Amounts need the right to see costs.
  if (can(u, "vendor_pricing")) for (const i of d.invites) {
    add(`i${i.id}`, i.emailedAt, "vendor", "Quotation requested", i.vendorRfq.createdById, `${i.vendorName} · ${i.vendorRfq.ref}`, "info");
    for (const q of i.quotes) add(`iq${q.id}`, q.createdAt, "vendor", q.version > 1 ? `Vendor quotation, version ${q.version}` : "Vendor quotation received", q.enteredById, [i.vendorName, can(u, "view_costs") && q.totalCost ? `${q.currency} ${q.totalCost.toFixed(2)}` : null].filter(Boolean).join(" · "), "ok", i.vendorName);
  }
  if (vendors) for (const v of d.vendors) { add(`x${v.id}`, v.createdAt, "vendor", "Vendor added", v.createdById, v.company); if (v.respondedAt) add(`xr${v.id}`, v.respondedAt, "vendor", "Vendor answered", null, v.company, null, v.company); }
  if (money) for (const x of d.documents) add(`o${x.id}`, x.createdAt, "document", `${DOCUMENT_TYPES[x.type] ?? x.type} made`, x.createdById, `${x.ref} · version ${x.version}`);
  for (const fid of rfq?.attachmentIds ?? []) { const f = files.get(fid); if (f) add(`i${f.id}`, f.createdAt, "document", "File added", f.ownerId, f.name); }
  for (const a of audit) { const x = LOGGED[a.action]; if (!x || (x[2] && !can(u, x[2]))) continue; const fields = (a.details as { fields?: unknown; reason?: unknown; duty?: unknown } | null) ?? {}; const names = Array.isArray(fields.fields) ? fields.fields.map((f) => String(f).replace(/([A-Z])/g, " $1").toLowerCase()).join(", ") : null; add(`l${a.id}`, a.at, x[0], x[1], a.actorId, [names, typeof fields.duty === "string" ? fields.duty : null, typeof fields.reason === "string" ? fields.reason : null].filter(Boolean).join(" · "), null, a.actorName ?? "SampBidX"); }
  return out.sort((a, b) => +b.at - +a.at || b.id.localeCompare(a.id));
}

export type DocumentGroup = "request" | "quotation" | "costing" | "communication" | "supporting";
export interface DocumentItem { id: string; fileId: string | null; group: DocumentGroup; label: string; name: string; mime: string | null; size: number | null; by: string | null; byName: string | null; at: Date; version: number | null; latest: boolean; /** Who has it: only the organisation, it came from the client, or it was sent to the client */ reach: "internal" | "from_client" | "shared"; tab: string | null; text: string | null; allowed: boolean }

/** All papers of a bid in one list. Whether somebody may open a file is decided later, file by file. */
export function documentList(u: AuthUser, d: Loaded, files: Map<string, FileRow>): DocumentItem[] {
  const out: DocumentItem[] = []; const taken = new Set<string>(); const { rfq, bid } = d; const money = can(u, "view_selling");
  const shared = new Set([...d.mails.filter(wentOut).flatMap((m) => m.attachmentIds), ...d.submissions.flatMap((s) => s.attachmentIds)]);
  const file = (id: string, group: DocumentGroup, label: string, reach: DocumentItem["reach"], o: Partial<DocumentItem> = {}) => { const f = files.get(id); if (!f || taken.has(id)) return; taken.add(id); out.push({ id: `${group}-${id}`, fileId: id, group, label, name: f.name, mime: f.mime, size: f.size, by: f.ownerId, byName: null, at: f.createdAt, version: null, latest: true, reach, tab: null, text: null, allowed: false, ...o }); };
  const text = (id: string, label: string, name: string, at: Date, body: string, byName: string | null) => out.push({ id, fileId: null, group: "request", label, name, mime: "text/plain", size: null, by: null, byName, at, version: null, latest: true, reach: "from_client", tab: null, text: body, allowed: true });
  const mail = d.chains.filter((c) => c.source !== "SENT" && c.text);
  for (const c of mail) text(`chain-${c.id}`, "Original e-mail", c.subject, c.sentAt ?? c.createdAt, c.text as string, c.fromName ?? c.fromEmail);
  if (rfq?.sourceText && !mail.length) text(`source-${rfq.id}`, "Original request", rfq.emailSubject ?? rfq.title, rfq.receivedAt, rfq.sourceText, rfq.senderName ?? rfq.senderEmail);
  // Newest version first, so that each type has exactly one current document.
  const newest = new Set<string>(); if (money) for (const q of [...d.documents].reverse()) { const latest = !newest.has(q.type); newest.add(q.type); file(q.attachmentId, "quotation", DOCUMENT_TYPES[q.type] ?? q.type, shared.has(q.attachmentId) ? "shared" : "internal", { version: q.version, latest, by: q.createdById, at: q.createdAt }); }
  for (const s of d.submissions) for (const id of s.attachmentIds) file(id, "communication", "Proof of submission", "internal", { by: s.submittedById });
  for (const m of d.mails) { const mine = m.sentById === u.id; if (QUOTE_KINDS.includes(m.kind) && !money && !mine) continue; for (const id of m.attachmentIds) {
      // The e-mail carries a copy of a quotation that is in the list already: say that the client has it, not list it twice.
      const same = QUOTE_KINDS.includes(m.kind) ? out.find((x) => x.group === "quotation" && x.fileId !== id && x.name === files.get(id)?.name) : undefined;
      if (same) { taken.add(id); if (wentOut(m)) same.reach = "shared"; } else file(id, "communication", "E-mail attachment", wentOut(m) ? "shared" : "internal", { by: m.sentById });
    } }
  for (const r of d.remarks) for (const id of r.attachmentIds) file(id, "communication", remarkLabel(r.kind), r.kind === "CLIENT_FEEDBACK" ? "from_client" : "internal", { by: r.byId });
  // Files that were there when the request was registered came with it. What the team added later is not from the client.
  if (rfq) for (const id of rfq.attachmentIds) { const came = (files.get(id)?.createdAt ?? rfq.createdAt) <= rfq.createdAt; file(id, came ? "request" : "supporting", came ? "File of the request" : "Added by the team", came && rfq.source !== "MANUAL" ? "from_client" : "internal"); }
  if (can(u, "vendor_coordination")) for (const v of d.vendors) for (const id of v.attachmentIds) file(id, "supporting", `Vendor: ${v.company}`, "internal");
  if (can(u, "vendor_pricing") && can(u, "view_costs")) for (const i of d.invites) for (const q of i.quotes) for (const id of q.attachmentIds) file(id, "supporting", `Vendor quotation: ${i.vendorName}`, "internal", { version: q.version, latest: q === i.quotes.at(-1), by: q.enteredById, at: q.createdAt });
  if (d.sheet && can(u, "costing") && can(u, "view_costs")) out.push({ id: `sheet-${bid.id}`, fileId: null, group: "costing", label: "Internal cost sheet", name: `${bid.ref} costing`, mime: null, size: null, by: d.sheet.updatedById, byName: null, at: d.sheet.updatedAt, version: d.sheet.version, latest: true, reach: "internal", tab: "costing", text: null, allowed: true });
  return out.sort((a, b) => +b.at - +a.at);
}
export const fileIds = (d: Loaded) => [...new Set([...(d.rfq?.attachmentIds ?? []), ...d.documents.map((x) => x.attachmentId), ...d.submissions.flatMap((s) => s.attachmentIds), ...d.mails.flatMap((m) => m.attachmentIds), ...d.remarks.flatMap((r) => r.attachmentIds), ...d.vendors.flatMap((v) => v.attachmentIds), ...d.invites.flatMap((i) => i.quotes.flatMap((q) => q.attachmentIds))])];
