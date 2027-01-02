import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { IdentityService } from "../sampguard/identity.service";
import { ServerToServer } from "../common/decorators";
import { parse, z } from "../common/zod";
import { masterAdmin } from "./desk";
import { emailSaveSchema, emailTestSchema, MasterEmailService } from "./email.service";
import { MasterLaunchService } from "./launch.service";
import { LISTS } from "./manifest";
import { MasterConsoleGuard, type MasterRequest } from "./masterconsole.guard";
import { commandSchema, MasterConsoleService } from "./masterconsole.service";
import { identityFindSchema, identityStateSchema, MasterOidcService, oidcSaveSchema } from "./oidc.service";
import { MasterPlansService, plansSaveSchema } from "./plans.service";
import { MasterTrialService, trialSaveSchema, trialStartSchema } from "./trial.service";

const listQuery = z.object({ q: z.string().trim().max(200).optional(), after: z.string().regex(/^\d{1,18}$/, "Unknown page").optional(), limit: z.coerce.number().int().min(1).max(100).default(25) });
const who = (req: MasterRequest) => { if (!req.master) throw new NotFoundException(); return masterAdmin(req.master.sub, req.master.name); };

/**
 * The connection to the Master Samp Console (docs/MASTER-CONSOLE.md). Off unless MASTER_CONSOLE_KEYS is set. Open only to the
 * sign-in guard: MasterConsoleGuard checks the signature and the scope of every request.
 */
@ServerToServer()
@UseGuards(MasterConsoleGuard)
@Controller("master/v1")
export class MasterConsoleController {
  constructor(private master: MasterConsoleService, private launches: MasterLaunchService, private mail: MasterEmailService, private trials: MasterTrialService, private oidc: MasterOidcService, private plans: MasterPlansService, private people: IdentityService) {}

  @Get("manifest") manifest() { return this.master.manifest(); }
  @Get("health") health() { return this.master.health(); }
  @Get("stats") stats() { return this.master.stats(); }

  /** Shows what a change would do, or makes it. Once per id. */
  @Post("commands") @HttpCode(200)
  command(@Req() req: MasterRequest, @Body() body: unknown) { return this.master.command(who(req), parse(commandSchema, body)); }

  /** An address that opens the Console signed in, for one of its admins. */
  @Post("launch") @HttpCode(200)
  launch(@Req() req: MasterRequest, @Body() body: unknown) { return this.launches.make(who(req), parse(z.object({ admin: z.string().min(1).max(200) }), body).admin); }

  @Get("email") email() { return this.mail.status(); }
  @Post("email") @HttpCode(200)
  saveEmail(@Req() req: MasterRequest, @Body() body: unknown) { return this.mail.save(who(req), parse(emailSaveSchema, body)); }
  @Post("email/test") @HttpCode(200)
  testEmail(@Req() req: MasterRequest, @Body() body: unknown) { return this.mail.test(who(req), parse(emailTestSchema, body).to); }

  /** What a free trial from the website includes, and starting one. */
  @Get("trial") trial() { return this.trials.status(); }
  @Post("trial") @HttpCode(200)
  saveTrial(@Req() req: MasterRequest, @Body() body: unknown) { return this.trials.save(who(req), parse(trialSaveSchema, body)); }
  @Post("trial/start") @HttpCode(200)
  startTrial(@Req() req: MasterRequest, @Body() body: unknown) { return this.trials.start(who(req), parse(trialStartSchema, body)); }

  /** The plans, features and prices that clients get and both websites show. */
  @Get("plan-catalogue") catalogue() { return this.plans.status(); }
  @Post("plan-catalogue") @HttpCode(200)
  savePlans(@Req() req: MasterRequest, @Body() body: unknown) { return this.plans.save(who(req), parse(plansSaveSchema, body)); }

  /** Sign-in with the Sampledge account: the connection to the identity server. Its secret is never answered. */
  @Get("oidc") oidcStatus() { return this.oidc.status(); }
  @Post("oidc") @HttpCode(200)
  saveOidc(@Req() req: MasterRequest, @Body() body: unknown) { return this.oidc.save(who(req), parse(oidcSaveSchema, body)); }
  @Post("oidc/test") @HttpCode(200)
  testOidc(@Req() req: MasterRequest) { return this.oidc.test(who(req)); }

  /** The accounts of one person here, and suspending them everywhere. */
  @Post("identity/find") @HttpCode(200)
  find(@Body() body: unknown) { return this.people.find(parse(identityFindSchema, body)); }
  @Post("identity/state") @HttpCode(200)
  state(@Req() req: MasterRequest, @Body() body: unknown) { return this.people.state(who(req), parse(identityStateSchema, body)); }

  @Get(":list")
  list(@Param("list") name: string, @Query() query: unknown, @Req() req: MasterRequest) {
    const list = LISTS.find((l) => l.resource === name);
    if (!list) throw new NotFoundException();
    return this.master.list(list, parse(listQuery, query), who(req));
  }

  @Get(":list/:id")
  one(@Param("list") name: string, @Param("id") id: string, @Req() req: MasterRequest) {
    const list = LISTS.find((l) => l.resource === name);
    if (!list?.one) throw new NotFoundException();
    if (!id || id.length > 200) throw new BadRequestException("Unknown record");
    return this.master.one(list, id, who(req));
  }
}
