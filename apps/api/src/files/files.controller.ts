import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { PrismaService } from "../common/prisma.service";
import { CurrentUser } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { FilesService } from "./files.service";
import { bidWhere, rfqWhere, workspaceScope } from "../common/scope";

const SCOPE_FEATURE: Record<string, string | null> = { onboarding: null, email: "smtp", procurement: "procurement", remark: "bids", contract: "contracts", rfq: "rfqs", vendor_quote: "vendor_coordination", submission: "submissions", ratecard: "rate_cards" };

@Controller("files")
export class FilesController {
  constructor(private prisma: PrismaService, private files: FilesService) {}

  /** Upload one file (base64 JSON body). The file is private until it is attached to a message or record. */
  @Post()
  async upload(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ scope: z.enum(["onboarding", "email", "procurement", "remark", "contract", "rfq", "vendor_quote", "submission", "ratecard"]), name: z.string().min(1).max(200), mime: z.string().max(120), dataBase64: z.string().min(1) }), body);
    const feat = SCOPE_FEATURE[b.scope];
    const ok = !u.isPlatform && (b.scope === "procurement" && can(u, "vendor_pricing", "edit") ? true : feat ? can(u, feat, "edit") : can(u, "client_onboarding", "edit") || can(u, "vendor_onboarding", "edit"));
    if (!ok) throw new ForbiddenException("You cannot upload files here");
    return this.files.store(u, b.scope, b);
  }

  /** Download: only people who can see the message or record the file belongs to. */
  @Get(":id")
  async download(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response, @Query("inline") inline?: string) {
    const f = await this.prisma.attachment.findUnique({ where: { id } });
    if (!f) throw new NotFoundException("File not found");
    if (!(await this.allowed(u, f))) throw new NotFoundException("File not found");
    res.setHeader("Content-Type", f.mime);
    // Only types a browser shows without running anything can open in place; everything else downloads.
    const preview = inline === "1" && ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"].includes(f.mime);
    if (preview && f.mime !== "application/pdf") res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.setHeader("Content-Disposition", `${preview ? "inline" : "attachment"}; filename="${encodeURIComponent(f.name)}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(Buffer.from(f.data));
  }

  private async allowed(u: AuthUser, f: { id: string; ownerId: string; tenantId: string | null; scope: string }) {
    // Onboarding documents open through the Onboarding Hub, which checks the side and records every download.
    if (f.scope === "onboarding_hub") return false;
    if (f.scope === "onboarding" && (await this.prisma.onboardingDocument.findFirst({ where: { attachmentId: f.id }, select: { id: true } }))) return false;
    // Papers of a client follow the rights for that client, also for the person who uploaded them.
    if (f.scope === "company_file") return !u.isPlatform && u.tenantId === f.tenantId && can(u, "company_setup", "view");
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
      return !!d && ((d.company.type !== "VENDOR" && can(u, "clients", "view")) || (["VENDOR", "BOTH"].includes(d.company.type) && can(u, "vendors", "view")));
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
