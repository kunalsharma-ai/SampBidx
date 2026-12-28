import { Body, Controller, Get, HttpCode, Param, Post, Put, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { Public } from "../common/decorators";
import { rateLimit } from "../common/ratelimit";
import { sendFile } from "../files/files.controller";
import { Ext, ExtNeeds, ExtSideOnly, type ExtUser } from "./context";
import { ExternalGuard } from "./external.guard";
import { VendorPortal } from "./vendor.service";

/** The Vendor Workspace. Below requests/:id the addresses are those of the public quotation page, so both use one form. */
@Public()
@UseGuards(ExternalGuard)
@ExtSideOnly("VENDOR")
@Controller("ext/:slug/vendor")
export class VendorWorkspaceController {
  constructor(private portal: VendorPortal) {}

  @Get("overview")
  overview(@Ext() x: ExtUser) { return this.portal.overview(x); }
  @ExtNeeds("rfq.view")
  @Get("requests")
  requests(@Ext() x: ExtUser) { return this.portal.requests(x); }
  @ExtNeeds("rfq.view", "quote.view")
  @Get("requests/:id")
  request(@Ext() x: ExtUser, @Param("id") id: string) { return this.portal.request(x, id); }
  @ExtNeeds("rfq.view")
  @HttpCode(200)
  @Post("requests/:id/seen")
  seen(@Ext() x: ExtUser, @Param("id") id: string) { return this.portal.act(x, id, "seen", null); }
  @ExtNeeds("rfq.respond")
  @HttpCode(200)
  @Post("requests/:id/acknowledge")
  accept(@Ext() x: ExtUser, @Param("id") id: string) { return this.portal.act(x, id, "acknowledge", null); }
  @ExtNeeds("rfq.respond")
  @HttpCode(200)
  @Post("requests/:id/decline")
  decline(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { return this.portal.act(x, id, "decline", body); }
  @ExtNeeds("message.send")
  @HttpCode(200)
  @Post("requests/:id/message")
  message(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { rateLimit(`ext-msg:${x.id}`, 60, 600_000); return this.portal.act(x, id, "message", body); }
  @ExtNeeds("quote.submit")
  @HttpCode(200)
  @Post("requests/:id/confirm")
  confirm(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { return this.portal.act(x, id, "confirm", body); }
  @ExtNeeds("quote.submit")
  @Put("requests/:id/draft")
  draft(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { return this.portal.act(x, id, "draft", body); }
  @ExtNeeds("quote.submit")
  @HttpCode(200)
  @Post("requests/:id/submit")
  submit(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { rateLimit(`ext-quote:${x.workspaceId}`, 60, 3_600_000); return this.portal.act(x, id, "submit", body); }
  @ExtNeeds("quote.submit")
  @HttpCode(200)
  @Post("requests/:id/ask-revision")
  ask(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { return this.portal.act(x, id, "ask-revision", body); }
  @ExtNeeds("quote.submit")
  @Post("requests/:id/files")
  upload(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { rateLimit(`ext-file:${x.id}`, 80, 3_600_000); return this.portal.upload(x, id, body); }
  @ExtNeeds("rfq.view", "quote.view")
  @Get("requests/:id/files/:fileId")
  async file(@Ext() x: ExtUser, @Param("id") id: string, @Param("fileId") fileId: string, @Res() res: Response) { sendFile(res, await this.portal.file(x, id, fileId)); }

  @ExtNeeds("quote.view")
  @Get("quotations")
  quotations(@Ext() x: ExtUser) { return this.portal.quotations(x); }
  @ExtNeeds("award.view")
  @Get("awards")
  awards(@Ext() x: ExtUser) { return this.portal.awards(x); }
  @ExtNeeds("award.acknowledge")
  @HttpCode(200)
  @Post("awards/:id/acknowledge")
  acknowledge(@Ext() x: ExtUser, @Param("id") id: string, @Body() body: unknown) { return this.portal.acknowledge(x, id, body); }
}
