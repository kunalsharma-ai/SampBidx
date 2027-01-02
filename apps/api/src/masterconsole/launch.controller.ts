import { Body, Controller, ForbiddenException, HttpCode, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { consoleIpAllowed } from "../common/console-access";
import { clientIp } from "../common/context";
import { Public } from "../common/decorators";
import { rateLimit } from "../common/ratelimit";
import { setSessionCookie } from "../common/session-token";
import { MasterLaunchService } from "./launch.service";

/** Takes the one-time code of the page /console/open. The limits are those of the Console sign-in. */
@Public()
@Controller("auth/console/open")
export class MasterLaunchController {
  constructor(private launches: MasterLaunchService) {}

  @Post() @HttpCode(200)
  async open(@Body() body: { code?: unknown } | undefined, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!consoleIpAllowed(clientIp(req))) throw new ForbiddenException("The Console Admin cannot be used from this network");
    const giveBack = rateLimit(`console-open:${clientIp(req)}`, 10, 15 * 60_000);
    const r = await this.launches.use(body?.code, clientIp(req), req.headers["user-agent"]);
    giveBack();
    setSessionCookie(res, r.token, r.remember, r.maxAgeMs, "console");
    return { stage: r.stage };
  }
}
