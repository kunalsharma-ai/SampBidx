import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { EXT_FEATURE, EXT_STATE_LABEL, extSide, type AccessAction, type ExtSide } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { sendTable } from "../common/table";
import { parse, z } from "../common/zod";
import { ExternalAccounts } from "./accounts.service";
import { ExternalAdmin } from "./admin.service";
import { ExternalMessages } from "./messages.service";
import { ReleaseService } from "./release.service";
import { SourcingService } from "./sourcing.service";

/** External Workspace Management: the inside of the Client and Vendor Workspaces. ":side" is clients or vendors, each with a feature of its own. */
@Controller("external")
export class ExternalAdminController {
  constructor(private admin: ExternalAdmin, private accounts: ExternalAccounts, private messages: ExternalMessages, private releases: ReleaseService, private sourcing: SourcingService, private audit: AuditService) {}

  /** The guard knows the action; whether the side is open at all is decided here, because the feature depends on the address. */
  private side(u: AuthUser, side: string, action: AccessAction = "view"): ExtSide {
    if (side !== "clients" && side !== "vendors") throw new NotFoundException("Not found"); const s = extSide(side), key = EXT_FEATURE[s];
    if (u.isPlatform || !can(u, key) || !mayDo(u, key, action)) throw new ForbiddenException({ message: u.access[key]?.reason ? `${u.access[key].reason}.` : "You do not have access to this part of the workspaces", feature: key }); return s;
  }

  @Get("overview")
  overview(@CurrentUser() u: AuthUser) { if (u.isPlatform || !(can(u, "client_workspaces") || can(u, "vendor_workspaces"))) throw new ForbiddenException("You do not have access to workspaces"); return this.admin.overview(u); }

  // ------------------------------------------------------------------ releases and vendor requests
  @RequireFeature("external_release", "view")
  @Get("releases")
  list(@CurrentUser() u: AuthUser, @Query("status") status?: string) { return this.releases.list(u, status); }
  @RequireFeature("external_release", "view")
  @Get("releases/:id")
  preview(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.releases.preview(u, id); }
  @RequireFeature("external_release", "full")
  @HttpCode(200)
  @Post("releases/:id/approve")
  approve(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.releases.release(u, id, parse(z.object({ note: z.string().trim().max(2000).nullish() }), body ?? {}).note); }
  @RequireFeature("external_release", "full")
  @HttpCode(200)
  @Post("releases/:id/return")
  sendBack(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.releases.sendBack(u, id, body); }
  @RequireFeature("external_release", "view")
  @Get("bids/:id")
  ofBid(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.releases.ofBid(u, id); }
  @RequireFeature("external_release", "edit")
  @HttpCode(200)
  @Post("bids/:id/release")
  ask(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.releases.ask(u, id, body); }
  @RequireFeature("vendor_workspaces", "view")
  @Get("requests/:id")
  ofRequest(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.sourcing.ofRequest(u, id); }
  @RequireFeature("external_release", "edit")
  @HttpCode(200)
  @Post("requests/:id/send")
  distribute(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.sourcing.distribute(u, id, body); }
  @RequireFeature("vendor_compare", "view")
  @HttpCode(200)
  @Post("invites/:id/award")
  award(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.sourcing.award(u, id, body); }
  @RequireFeature("vendor_compare", "view")
  @HttpCode(200)
  @Post("awards/:id/withdraw")
  withdraw(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.sourcing.withdraw(u, id, body); }

  // ------------------------------------------------------------------ workspaces
  @Get(":side/workspaces")
  all(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query() q: unknown) { return this.admin.list(u, this.side(u, side), q); }
  @Get(":side/export")
  async export(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query() q: Record<string, string>, @Res() res: Response) {
    const s = this.side(u, side, "export"), { format, ...f } = q, r = await this.admin.list(u, s, f, true), client = s === "CLIENT";
    await this.audit.log(u, "external.exported", { entityType: "external_workspaces", details: { side: s, rows: r.items.length, format: format ?? "xlsx" } });
    return sendTable(res, format ?? "xlsx", client ? "Client workspaces" : "Vendor workspaces", ["Workspace ID", "Company", "Workspace", "Status", "Country", client ? "Industry" : "Specialisation", "Contact", "E-mail", client ? "Account manager" : "Vendor manager", "Accounts", client ? "Requests received" : "Requests sent", client ? "Quotations sent" : "Quotations received", client ? "Accepted" : "Awarded", "Last sign-in", "Expires", "Created", "Address"],
      r.items.map((w) => [w.code, w.company.name, w.name, EXT_STATE_LABEL[w.state], w.countryName, w.industry, w.contact, w.email, w.manager, w.people, w.work.requests, w.work.quotations, w.work.decided, w.lastLoginAt, w.expiresAt, w.createdAt, w.url]));
  }
  @Get(":side/choices")
  choices(@CurrentUser() u: AuthUser, @Param("side") side: string) { return this.admin.choices(u, this.side(u, side, "create")); }
  @Post(":side/workspaces")
  create(@CurrentUser() u: AuthUser, @Param("side") side: string, @Body() body: unknown) { return this.accounts.create(u, this.side(u, side, "create"), body); }
  @Get(":side/workspaces/:id")
  detail(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) { return this.admin.detail(u, this.side(u, side), id); }
  @Put(":side/workspaces/:id")
  update(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) { return this.accounts.update(u, this.side(u, side, "edit"), id, body); }
  @HttpCode(200)
  @Post(":side/workspaces/:id/status")
  status(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ status: z.enum(["ACTIVE", "SUSPENDED"]), reason: z.string().trim().max(1000).nullish() }), body); return this.accounts.status(u, this.side(u, side, "manage"), id, b.status, b.reason);
  }
  @HttpCode(200)
  @Post(":side/workspaces/:id/revoke")
  revoke(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) { return this.accounts.status(u, this.side(u, side, "delete"), id, "REVOKED", parse(z.object({ reason: z.string().trim().min(3, "Write down the reason").max(1000) }), body).reason); }
  @Get(":side/workspaces/:id/records")
  records(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) { return this.admin.records(u, this.side(u, side), id); }
  @Get(":side/workspaces/:id/activity")
  activity(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) { return this.admin.activity(u, this.side(u, side), id); }
  @Get(":side/workspaces/:id/logins")
  logins(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) { return this.admin.logins(u, this.side(u, side, "manage"), id); }
  @Delete(":side/workspaces/:id/sessions/:session")
  endSession(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Param("session") session: string) { return this.admin.endSession(u, this.side(u, side, "manage"), id, session); }

  @RequireFeature("external_messages", "view")
  @Get(":side/workspaces/:id/messages")
  async talk(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) { return this.messages.forUs(u, await this.accounts.load(u, this.side(u, side), id)); }
  @RequireFeature("external_messages", "edit")
  @Post(":side/workspaces/:id/messages")
  async write(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) { return this.messages.fromUs(u, await this.accounts.load(u, this.side(u, side), id), body); }

  // ------------------------------------------------------------------ people and credentials
  @Post(":side/workspaces/:id/people")
  async add(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) { return this.accounts.addPerson({ us: u }, await this.accounts.load(u, this.side(u, side, "manage"), id), body); }
  @Put(":side/people/:id")
  async change(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) { return this.accounts.changePerson({ us: u }, await this.accounts.personOf(u, this.side(u, side, "manage"), id), body); }
  @HttpCode(200)
  @Post(":side/people/:id/:action")
  async act(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Param("action") action: string, @Body() body: unknown) {
    const p = await this.accounts.personOf(u, this.side(u, side, "manage"), id), by = { us: u };
    if (action === "password") return this.accounts.password(by, p, body); if (action === "invite") return this.accounts.invite(by, p.id);
    if (action === "lock" || action === "unlock" || action === "remove" || action === "signout" || action === "mfa-reset") return this.accounts.act(by, p, action); throw new NotFoundException("Not found");
  }
}
