import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from "@nestjs/common";
import { CurrentUser, Platform } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { WelcomeService } from "./welcome.service";

const settings = z.object({ settings: z.record(z.string(), z.unknown()) });

/** Console Admin: the welcome everybody sees after signing in. Changes go into a draft, can be tried, and count once published. */
@Platform()
@Controller("console/welcome")
export class ConsoleWelcomeController {
  constructor(private welcome: WelcomeService) {}

  @Get() view() { return this.welcome.view(); }
  @Put("draft") draft(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.welcome.saveDraft(u, parse(settings, body).settings); }
  @Delete("draft") discard(@CurrentUser() u: AuthUser) { return this.welcome.discard(u); }
  @Post("publish") @HttpCode(200) publish(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.welcome.publish(u, parse(settings, body).settings); }
  @Post("media/:kind") upload(@CurrentUser() u: AuthUser, @Param("kind") kind: string, @Body() body: unknown) {
    return this.welcome.upload(u, parse(z.enum(["logoLight", "logoDark", "background"]), kind), parse(z.object({ dataBase64: z.string().min(1, "Choose a picture").max(11_500_000, "Choose a picture of at most 8 MB") }), body).dataBase64);
  }
}
