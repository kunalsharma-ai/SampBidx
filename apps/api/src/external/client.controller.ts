import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { Public } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { sendFile } from "../files/files.controller";
import { ClientPortal } from "./client.service";
import { Ext, ExtNeeds, ExtSideOnly, type ExtUser } from "./context";
import { ExternalGuard } from "./external.guard";

/** The Client Workspace. */
@Public()
@UseGuards(ExternalGuard)
@ExtSideOnly("CLIENT")
@Controller("ext/:slug/client")
export class ClientWorkspaceController {
  constructor(private portal: ClientPortal, private prisma: PrismaService) {}

  @Get("overview")
  overview(@Ext() x: ExtUser) { return this.portal.overview(x); }
  @ExtNeeds("rfq.view")
  @Get("requests")
  requests(@Ext() x: ExtUser) { return this.portal.requests(x); }
  @ExtNeeds("rfq.view")
  @Get("requests/:id")
  request(@Ext() x: ExtUser, @Param("id") id: string) { return this.portal.request(x, id); }
  /** The lists of the organisation that the form offers: names only. */
  @ExtNeeds("rfq.submit")
  @Get("choices")
  async choices(@Ext() x: ExtUser) {
    const rows = await this.prisma.masterItem.findMany({ where: { tenantId: x.tenantId, active: true, list: { in: ["industries", "methodologies", "languages"] } }, select: { list: true, value: true }, orderBy: { value: "asc" }, take: 2000 }), of = (l: string) => [...new Set(rows.filter((r) => r.list === l).map((r) => r.value))];
    return { industries: of("industries"), methodologies: of("methodologies"), languages: of("languages") };
  }
  @ExtNeeds("rfq.submit")
  @Post("requests")
  submit(@Ext() x: ExtUser, @Body() body: unknown) { rateLimit(`ext-rfq:${x.workspaceId}`, 40, 3600_000, "Many requests were sent in a short time. Please wait a little."); return this.portal.submit(x, body); }
  @ExtNeeds("rfq.submit")
  @Get("drafts")
  drafts(@Ext() x: ExtUser) { return this.portal.drafts(x); }
  @ExtNeeds("rfq.submit")
  @Get("drafts/:id")
  draft(@Ext() x: ExtUser, @Param("id") id: string) { return this.portal.draft(x, id); }
  @ExtNeeds("rfq.submit")
  @Post("drafts")
  newDraft(@Ext() x: ExtUser, @Body() body: unknown) { return this.portal.saveDraft(x, null, body); }
  @ExtNeeds("rfq.submit")
  @Put("drafts/:id")
  saveDraft(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { return this.portal.saveDraft(x, id, body); }
  @ExtNeeds("rfq.submit")
  @Delete("drafts/:id")
  dropDraft(@Ext() x: ExtUser, @Param("id") id: string) { return this.portal.dropDraft(x, id); }

  @ExtNeeds("quote.view")
  @Get("quotations")
  quotations(@Ext() x: ExtUser) { return this.portal.quotations(x); }
  @ExtNeeds("quote.view")
  @Get("quotations/:id")
  quotation(@Ext() x: ExtUser, @Param("id") id: string) { return this.portal.quotation(x, id); }
  @ExtNeeds("quote.view")
  @Get("quotations/:id/pdf")
  async pdf(@Ext() x: ExtUser, @Param("id") id: string, @Res() res: Response) { sendFile(res, await this.portal.pdf(x, id)); }
  @ExtNeeds("quote.decide")
  @HttpCode(200)
  @Post("quotations/:id/answer")
  answer(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { return this.portal.answer(x, id, body); }

  @ExtNeeds("project.view")
  @Get("projects")
  projects(@Ext() x: ExtUser) { return this.portal.projectList(x); }
}
