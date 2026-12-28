import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Res } from "@nestjs/common";
import type { Response } from "express";
import Decimal from "decimal.js";
import { Public } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";
import { QuotesService, type PortalInvite } from "../quotes/quotes.service";
import { VendorSideService } from "../quotes/vendor-side.service";
import { money } from "./procurement.controller";

/** Secure vendor self-service portal. Access is by a personal, unguessable link; no SampBidX subscription needed. */
@Controller("public/vendor")
export class VendorPortalController {
  constructor(private prisma: PrismaService, private side: VendorSideService, private quotes: QuotesService) {}

  private inv(token: string) { return this.side.byToken(token); }
  private tell(inv: PortalInvite, what: string) { return this.quotes.tellBuyer(inv, what); }

  @Public()
  @Get(":token")
  async view(@Param("token") token: string) { return this.side.view(await this.inv(token)); }
  @Public()
  @Post(":token/quote")
  async quote(@Param("token") token: string, @Body() body: unknown) { return this.side.quote(await this.inv(token), body); }
  @Public()
  @Post(":token/acknowledge")
  async acknowledge(@Param("token") token: string) { return this.side.acknowledge(await this.inv(token)); }
  @Public()
  @Post(":token/decline")
  async decline(@Param("token") token: string, @Body() body: unknown) { return this.side.decline(await this.inv(token), body); }
  @Public()
  @Post(":token/message")
  async message(@Param("token") token: string, @Body() body: unknown) { return this.side.message(await this.inv(token), body); }
  @Public()
  @Post(":token/files")
  async upload(@Param("token") token: string, @Body() body: unknown) { return this.side.upload(await this.inv(token), body); }
  @Public()
  @Get(":token/files/:id")
  async download(@Param("token") token: string, @Param("id") id: string, @Res() res: Response) {
    const f = await this.side.file(await this.inv(token), id);
    res.setHeader("Content-Type", f.mime);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(f.name)}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(Buffer.from(f.data));
  }

  private async po(token: string, poId: string) {
    const inv = await this.inv(token);
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id: poId, inviteId: inv.id }, include: { invoices: true } });
    if (!po) throw new NotFoundException("Purchase order not found");
    return { inv, po };
  }

  @Public()
  @Post(":token/po/:poId/respond")
  async respond(@Param("token") token: string, @Param("poId") poId: string, @Body() body: unknown) {
    const { inv, po } = await this.po(token, poId);
    const b = parse(z.object({ accept: z.boolean(), note: z.string().max(1000).optional() }), body);
    if (po.status !== "ISSUED") throw new BadRequestException("This purchase order was already answered");
    const to = b.accept ? "ACCEPTED" : "DECLINED";
    await this.prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: to, acceptedAt: b.accept ? new Date() : null, history: [...(po.history as object[]), { at: new Date(), from: po.status, to, byVendor: true, note: b.note ?? null }] as object } });
    await this.tell(inv, `${po.ref} ${b.accept ? "accepted" : "declined"} by vendor`);
    return { ok: true };
  }

  @Public()
  @Post(":token/po/:poId/delivery")
  async delivery(@Param("token") token: string, @Param("poId") poId: string, @Body() body: unknown) {
    const { inv, po } = await this.po(token, poId);
    const b = parse(z.object({ delivered: z.number().int().min(0).max(10_000_000), note: z.string().max(2000).optional(), complete: z.boolean().default(false) }), body);
    if (!["ACCEPTED", "IN_DELIVERY"].includes(po.status)) throw new BadRequestException("Deliveries can be recorded after you accept the order");
    const to = b.complete ? "DELIVERED" : "IN_DELIVERY";
    await this.prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: to, deliveries: [...(po.deliveries as object[]), { at: new Date(), delivered: b.delivered, note: b.note ?? null, byVendor: true }] as object, history: po.status === to ? (po.history as object) : ([...(po.history as object[]), { at: new Date(), from: po.status, to, byVendor: true }] as object) } });
    await this.tell(inv, `${po.ref} delivery update`);
    return { ok: true };
  }

  @Public()
  @Post(":token/po/:poId/invoice")
  async submitInvoice(@Param("token") token: string, @Param("poId") poId: string, @Body() body: unknown) {
    const { inv, po } = await this.po(token, poId);
    const b = parse(z.object({ number: z.string().trim().min(1).max(60), amount: money, attachmentIds: z.array(z.string()).max(10).default([]) }), body);
    if (!["DELIVERED", "INVOICED"].includes(po.status)) throw new BadRequestException("Invoices can be submitted after delivery is complete");
    const own = new Set((await this.prisma.attachment.findMany({ where: { id: { in: b.attachmentIds }, ownerId: `vendor:${inv.id}` }, select: { id: true } })).map((a) => a.id));
    if (b.attachmentIds.some((x) => !own.has(x))) throw new BadRequestException("One or more attachments were not found");
    const invoiced = po.invoices.filter((i) => i.status !== "REJECTED").reduce((a, i) => a.plus(i.amount), new Decimal(0));
    if (invoiced.plus(b.amount).gt(new Decimal(po.total).mul(1.0001))) throw new BadRequestException("The invoices would exceed the purchase order total");
    await this.prisma.vendorInvoice.create({ data: { tenantId: inv.tenantId, poId: po.id, number: b.number, amount: b.amount, currency: po.currency, attachmentIds: b.attachmentIds } });
    if (po.status !== "INVOICED") await this.prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: "INVOICED", history: [...(po.history as object[]), { at: new Date(), from: po.status, to: "INVOICED", byVendor: true }] as object } });
    await this.tell(inv, `invoice ${b.number} for ${po.ref}`);
    return { ok: true };
  }
}
