import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { can, type AuthUser } from "../common/context";
import { bidWhere, rfqWhere, workspaceScope } from "../common/scope";

export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const BLOCKED = /\.(exe|bat|cmd|com|msi|scr|js|vbs|ps1|sh|jar)$/i;

/** Files that people attach by hand; the database counts the same ones (sbx_people_file). */
const PEOPLE_SCOPES = ["procurement", "remark", "contract", "rfq", "vendor_quote", "submission", "client_document", "onboarding", "company_file", "note", "external"];
const KINDS: [string, RegExp][] = [["documents", /\.(pdf|docx?|odt|rtf|txt|pptx?|odp|md|eml|msg)$/i], ["sheets", /\.(xlsx?|xlsm|ods|csv|tsv)$/i], ["images", /\.(png|jpe?g|gif|webp|svg|bmp|tiff?|heic)$/i], ["archives", /\.(zip|rar|7z|tar|gz)$/i]];
export const fileKind = (name: string) => KINDS.find(([, r]) => r.test(name))?.[0] ?? "other";
const KIND_LABEL: Record<string, string> = { documents: "documents", sheets: "spreadsheets", images: "pictures", archives: "archives", other: "other files" };

export interface UploadInput { name: string; mime: string; dataBase64: string }

/** Small file storage in PostgreSQL. Each file belongs to a tenant (or the platform) and a scope. */
@Injectable()
export class FilesService {
  constructor(private prisma: PrismaService) {}

  async store(u: Pick<AuthUser, "id" | "tenantId">, scope: string, f: UploadInput, tenantId?: string | null) {
    const name = String(f.name ?? "").replace(/[\\/\0]/g, "_").slice(0, 200);
    if (!name) throw new BadRequestException("File name is required");
    if (BLOCKED.test(name)) throw new BadRequestException("This file type is not allowed");
    const data = Buffer.from(String(f.dataBase64 ?? ""), "base64");
    if (!data.length) throw new BadRequestException("The file is empty");
    if (data.length > MAX_FILE_BYTES) throw new BadRequestException("Files can be at most 8 MB");
    const own = tenantId !== undefined ? tenantId : u.tenantId;
    if (own && PEOPLE_SCOPES.includes(scope)) await this.checkPreference(own, name, data.length);
    const mime = /^[\w.+-]+\/[\w.+-]+$/.test(f.mime ?? "") ? f.mime : "application/octet-stream";
    const row = await this.prisma.attachment.create({ data: { tenantId: tenantId !== undefined ? tenantId : u.tenantId, ownerId: u.id, scope, name, mime, size: data.length, data } });
    return { id: row.id, name: row.name, mime: row.mime, size: row.size };
  }

  /** Size and kinds of files as the company chose them in Company Setup > Workspace Preferences. */
  private async checkPreference(tenantId: string, name: string, size: number) {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
    const p = (t?.settings as { uploads?: { maxMb?: number; kinds?: string[] } } | undefined)?.uploads; if (!p) return;
    if (p.maxMb && size > p.maxMb * 1024 * 1024) throw new BadRequestException(`Your company allows files up to ${p.maxMb} MB`);
    const kind = fileKind(name); if (p.kinds && !p.kinds.includes(kind)) throw new BadRequestException(`Your company does not allow this kind of file (${KIND_LABEL[kind]})`);
  }

  /** Makes sure every id is a file of this tenant and scope uploaded by this user (used before linking). */
  async ownIds(u: Pick<AuthUser, "id" | "tenantId">, scope: string, ids: string[] | undefined, tenantId?: string | null) {
    if (!ids?.length) return [];
    const rows = await this.prisma.attachment.findMany({ where: { id: { in: ids }, ownerId: u.id, scope, tenantId: tenantId !== undefined ? tenantId : u.tenantId }, select: { id: true } });
    if (rows.length !== new Set(ids).size) throw new BadRequestException("One or more attachments were not found");
    return rows.map((r) => r.id);
  }

  async meta(ids: string[]) {
    if (!ids.length) return [];
    return this.prisma.attachment.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, mime: true, size: true } });
  }

  /** Whether somebody may open a file: only people who can see the message or record it belongs to. */
  async allowed(u: AuthUser, f: { id: string; ownerId: string; tenantId: string | null; scope: string }) {
    // Onboarding documents open through the Onboarding Hub, which checks the side and records every download.
    if (f.scope === "onboarding_hub") return false;
    // Files in notes open through the note, which knows who may read it.
    if (f.scope === "note") return false;
    if (f.scope === "onboarding" && (await this.prisma.onboardingDocument.findFirst({ where: { attachmentId: f.id }, select: { id: true } }))) return false;
    // Files sent with a question from the public website belong to the Console team.
    if (f.scope === "site_enquiry") return u.isPlatform;
    // Papers of a client follow the rights for that client, also for the person who uploaded them.
    if (f.scope === "company_file") return !u.isPlatform && u.tenantId === f.tenantId && can(u, "company_setup", "view");
    // Files of feedback: the person who sent it, the Console, and people of the company who look after it.
    if (f.scope === "feedback") {
      const list = { attachmentIds: { has: f.id } }; const x = await this.prisma.feedback.findFirst({ where: { OR: [list, { recordingId: f.id }, { entries: { some: list } }] }, select: { userId: true, tenantId: true, workspaceId: true } });
      if (!x) return f.ownerId === u.id; if (u.isPlatform) return true; if (u.tenantId !== x.tenantId) return false; if (x.userId === u.id) return can(u, "feedback");
      if (!can(u, "feedback_manage")) return false; const teams = await workspaceScope(this.prisma, u); return !teams || (!!x.workspaceId && teams.includes(x.workspaceId));
    }
    // Files of Client Workspaces belong to a request or to a message, and open for people who may read that.
    if (f.scope === "external") {
      if (u.isPlatform || u.tenantId !== f.tenantId) return false; if (f.ownerId === u.id) return true; const has = { has: f.id }, sees = async (id: string) => !!(await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id }), select: { id: true } }));
      const r = await this.prisma.rfq.findFirst({ where: { tenantId: u.tenantId as string, attachmentIds: has }, select: { id: true } }); if (r) return can(u, "rfqs") && sees(r.id);
      const m = await this.prisma.externalMessage.findFirst({ where: { tenantId: u.tenantId as string, attachmentIds: has }, select: { rfqId: true, workspace: { select: { side: true } } } }); return !!m && can(u, "external_messages") && can(u, m.workspace.side === "CLIENT" ? "client_workspaces" : "vendor_workspaces") && (!m.rfqId || sees(m.rfqId));
    }
    if (f.ownerId === u.id && f.scope !== "client_document") return true;
    // Files of old support tickets and of the old Team Chat stay available to the people who had them.
    if (f.scope === "support") {
      const m = await this.prisma.supportMessage.findFirst({ where: { attachmentIds: { has: f.id } }, include: { ticket: true } });
      if (!m) return false;
      return u.isPlatform || (u.tenantId === m.ticket.tenantId && can(u, "support_chat", "view"));
    }
    if (u.isPlatform || u.tenantId !== f.tenantId) return false;
    if (f.scope === "chat") {
      const m = await this.prisma.chatMessage.findFirst({ where: { attachmentIds: { has: f.id }, tenantId: u.tenantId as string } });
      if (!m) return false;
      return !!(await this.prisma.conversationMember.findUnique({ where: { conversationId_userId: { conversationId: m.conversationId, userId: u.id } } }));
    }
    if (f.scope === "onboarding") {
      const s = await this.prisma.onboardingSubmission.findFirst({ where: { attachmentIds: { has: f.id }, tenantId: u.tenantId as string } });
      if (!s) return false;
      return can(u, s.kind === "VENDOR" ? "vendor_onboarding" : "client_onboarding", "view");
    }
    if (f.scope === "email") {
      if (u.level === "super") return can(u, "smtp", "view");
      // Anyone who can see an e-mail that carries this file (an Admin sees their teams' e-mails).
      const m = await this.prisma.emailLog.findFirst({ where: { tenantId: u.tenantId as string, attachmentIds: { has: f.id } }, select: { sentById: true, workspaceId: true } });
      if (!m) return false;
      if (m.sentById === u.id) return true;
      if (u.level === "admin") {
        const scope = await workspaceScope(this.prisma, u);
        return scope === null || (!!m.workspaceId && scope.includes(m.workspaceId));
      }
      return false;
    }
    if (f.scope === "procurement") {
      if (can(u, "procurement", "view")) return true; if (!can(u, "vendor_pricing")) return false;
      // Files of vendor requests and quotations, for the bids this person may open.
      const has = { has: f.id }; const tenantId = u.tenantId as string; const [r, q, n] = await Promise.all([this.prisma.vendorRfq.findFirst({ where: { tenantId, attachmentIds: has }, select: { bidId: true } }), this.prisma.vendorQuote.findFirst({ where: { tenantId, attachmentIds: has }, select: { invite: { select: { vendorRfq: { select: { bidId: true } } } } } }), this.prisma.negotiationEntry.findFirst({ where: { tenantId, attachmentIds: has, inviteId: { not: null } }, select: { inviteId: true } })]);
      const bidId = r?.bidId ?? q?.invite.vendorRfq.bidId ?? (n ? (await this.prisma.vendorInvite.findUnique({ where: { id: n.inviteId as string }, select: { vendorRfq: { select: { bidId: true } } } }))?.vendorRfq.bidId : null);
      return !!bidId && !!(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), select: { id: true } }));
    }
    // The original of a rate card, for people who may see that kind of card.
    if (f.scope === "ratecard") {
      const c = (await this.prisma.$queryRaw<{ kind: string }[]>`SELECT kind FROM "RateCard" WHERE "tenantId" = ${u.tenantId} AND ("sourceFileId" = ${f.id} OR versions @> ${JSON.stringify([{ sourceFileId: f.id }])}::jsonb) LIMIT 1`)[0];
      return !!c && can(u, "rate_cards", "view") && can(u, c.kind === "VENDOR" ? "view_costs" : "view_selling");
    }
    if (f.scope === "documents") {
      if (!can(u, "pdf_documents", "view") || !can(u, "view_selling")) return false;
      const d = await this.prisma.quoteDocument.findFirst({ where: { attachmentId: f.id, tenantId: u.tenantId as string } });
      return !!d && !!(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: d.bidId }), select: { id: true } }));
    }
    if (f.scope === "client_document") {
      const d = await this.prisma.clientDocument.findFirst({ where: { attachmentId: f.id, tenantId: u.tenantId as string }, select: { company: { select: { type: true } } } });
      return !!d && ((d.company.type !== "VENDOR" && can(u, "clients", "view") && can(u, "client_documents")) || (["VENDOR", "BOTH"].includes(d.company.type) && can(u, "vendors", "view") && can(u, "vendor_documents")));
    }
    if (f.scope === "asset") return true;
    if (f.scope === "contract") {
      const c = await this.prisma.contract.findFirst({ where: { tenantId: u.tenantId as string, attachmentIds: { has: f.id } } });
      return !!c && can(u, "contracts", "view") && (!c.confidential || c.ownerId === u.id || can(u, "contracts", "full"));
    }
    if (f.scope === "rfq" || f.scope === "portal") {
      const rfq = await this.prisma.rfq.findFirst({ where: { tenantId: u.tenantId as string, attachmentIds: { has: f.id } }, select: { id: true } });
      if (rfq) return can(u, "rfqs", "view") && !!(await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id: rfq.id }), select: { id: true } }));
      if (f.scope === "rfq") return false;
    }
    if (f.scope === "vendor_quote") {
      const v = await this.prisma.rfqVendor.findFirst({ where: { tenantId: u.tenantId as string, attachmentIds: { has: f.id } }, select: { rfqId: true } });
      return !!v && can(u, "vendor_coordination", "view") && !!(await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id: v.rfqId }), select: { id: true } }));
    }
    if (f.scope === "submission") {
      const s = await this.prisma.bidSubmission.findFirst({ where: { tenantId: u.tenantId as string, attachmentIds: { has: f.id } }, select: { bidId: true } });
      return !!s && can(u, "submissions", "view") && !!(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: s.bidId }), select: { id: true } }));
    }
    if (f.scope === "portal") {
      if (!can(u, "client_portal", "view") && !can(u, "rfqs", "view")) return false;
      const r = await this.prisma.bidRemark.findFirst({ where: { tenantId: u.tenantId as string, attachmentIds: { has: f.id } }, select: { bidId: true } });
      if (r) return !!(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: r.bidId }), select: { id: true } }));
      return u.level !== "member" && f.tenantId === u.tenantId && can(u, "rfqs", "view");
    }
    if (f.scope === "remark") {
      const r = await this.prisma.bidRemark.findFirst({ where: { tenantId: u.tenantId as string, attachmentIds: { has: f.id } }, select: { bidId: true } });
      return !!r && !!(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: r.bidId }), select: { id: true } }));
    }
    return false;
  }
}
