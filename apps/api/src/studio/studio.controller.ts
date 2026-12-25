import { OwnershipService } from "../ops/ownership.guard";
import { Body, Controller, Get, NotFoundException, Param, Put } from "@nestjs/common";
import { formatPeople, specParts, countryByCode, feasibility } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { bidWhere } from "../common/scope";

@Controller()
export class StudioController {
  constructor(private prisma: PrismaService, private audit: AuditService, private own: OwnershipService) {}

  // ---------------------------------------------------------------- Feasibility
  @RequireFeature("feasibility", "view")
  @Get("bids/:id/feasibility")
  async getFeasibility(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), include: { countries: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const saved = await this.prisma.feasibilityCheck.findUnique({ where: { bidId: id } });
    const inputs = (saved?.inputs ?? []) as { country: string; internal: number; overlapPct: number; notes?: string }[];
    const invites = await this.prisma.vendorInvite.findMany({ where: { tenantId: bid.tenantId, vendorRfq: { bidId: id } }, include: { quotes: { orderBy: { version: "desc" }, take: 1 } } });
    const vendors = new Map((await this.prisma.company.findMany({ where: { id: { in: invites.map((i) => i.vendorId) } }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
    const integrations = await this.prisma.integrationConnection.findMany({ where: { tenantId: bid.tenantId }, select: { provider: true, status: true } });
    const rows = bid.countries.map((c) => {
      const inp = inputs.find((i) => i.country === c.country);
      const required = specParts(c.country, c.values as Record<string, unknown>, bid.category).reduce((a, p) => a + (formatPeople(p.values, p.part) ?? 0), 0);
      const vs = invites.flatMap((i) => ((i.quotes[0]?.lines ?? []) as { country: string; feasible?: number }[]).filter((l) => l.country === c.country && Number(l.feasible) > 0).map((l) => ({ name: vendors.get(i.vendorId) ?? "Vendor", feasible: Number(l.feasible) })));
      return { ...feasibility({ country: c.country, required, internal: inp?.internal ?? 0, vendors: vs, overlapPct: inp?.overlapPct ?? 30 }), countryName: countryByCode(c.country)?.name ?? c.country, overlapPct: inp?.overlapPct ?? 30, notes: inp?.notes ?? "", vendors: vs };
    });
    const conn = (p: string) => integrations.find((i) => i.provider === p)?.status === "CONNECTED";
    return { rows, sources: [{ key: "SUPPLY360", name: "Supply360 (authorised audience feasibility)", connected: conn("SUPPLY360") }, { key: "SAMPLEAUDIENCE", name: "SampleAudience (vendor and external supply)", connected: conn("SAMPLEAUDIENCE") }], updatedAt: saved?.updatedAt ?? null, canEdit: can(u, "feasibility", "edit") };
  }

  @RequireFeature("feasibility", "edit")
  @Put("bids/:id/feasibility")
  async saveFeasibility(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ rows: z.array(z.object({ country: z.string().length(2), internal: z.number().int().min(0).max(10_000_000), overlapPct: z.number().min(0).max(100), notes: z.string().max(500).optional() })).max(200) }), body);
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }) });
    if (!bid) throw new NotFoundException("Bid not found");
    await this.own.assertBid(u, id);
    await this.prisma.feasibilityCheck.upsert({ where: { bidId: id }, create: { tenantId: bid.tenantId, bidId: id, inputs: b.rows, updatedById: u.id }, update: { inputs: b.rows, updatedById: u.id } });
    await this.audit.log(u, "bid.feasibility", { entityType: "bid", entityId: id });
    return this.getFeasibility(u, id);
  }
}
