import { Body, Controller, Get, GoneException, Header, HttpCode, HttpException, Logger, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { SESSION_COOKIE } from "../common/constants";
import { clientIp } from "../common/context";
import { OriginChecked, Public } from "../common/decorators";
import { rateLimit } from "../common/ratelimit";
import { setSessionCookie } from "../common/session-token";
import { parse, z } from "../common/zod";
import { OpenRefused, SampConnectOpenService, WAIT_MS, type Client } from "./open.service";

/** Holds the single-use reference between the steps, never a session. */
const REF_COOKIE = "sbx_sc_open";
const client = (req: Request): Client => ({ ip: clientIp(req), userAgent: req.headers["user-agent"] });
const ref = (req: Request) => req.cookies?.[REF_COOKIE] as string | undefined;
/** Only the application's own session counts. The Console has its own cookie and its own sign-in. */
const session = (req: Request) => req.cookies?.[SESSION_COOKIE] as string | undefined;
const keepRef = (res: Response, value: string) => res.cookie(REF_COOKIE, value, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: WAIT_MS });
const dropRef = (res: Response) => res.clearCookie(REF_COOKIE, { httpOnly: true, secure: true, sameSite: "lax", path: "/" });
/** Always one of our own pages. Nothing of the request ends up in the address. */
const page = (res: Response, query: string) => res.redirect(303, `/sampconnect?${query}`);

/** One-click opening from SampConnect. The web address is /sampconnect/open, without /api. See docs/integrations/SAMPCONNECT-OPEN.md */
@Controller("sampconnect/open")
export class SampConnectOpenController {
  private log = new Logger("SampConnectOpen");
  constructor(private open: SampConnectOpenService) {}

  private async step(req: Request, res: Response, run: () => Promise<unknown>) {
    res.setHeader("Cache-Control", "no-store"); res.setHeader("Referrer-Policy", "no-referrer");
    try {
      // Only failed attempts count, so an office behind one address can open as often as it likes
      const giveBack = rateLimit(`sampconnect-open:${clientIp(req)}`, 30, 10 * 60_000);
      await run();
      giveBack();
    } catch (e) {
      dropRef(res);
      if (!(e instanceof OpenRefused || e instanceof HttpException)) this.log.error((e as Error).stack);
      page(res, `problem=${e instanceof OpenRefused ? e.problem : "unreachable"}`);
    }
  }

  /** The form SampConnect's page sends. It answers with a redirect only: the browser does not send our cookies along here. */
  @OriginChecked()
  @Post()
  receive(@Req() req: Request, @Body() body: { code?: unknown } | undefined, @Res() res: Response) {
    return this.step(req, res, async () => {
      const code = req.is("application/x-www-form-urlencoded") ? body?.code : undefined;
      keepRef(res, await this.open.receive(req.headers.origin, code, client(req)));
      res.redirect(303, "/sampconnect/open/finish");
    });
  }

  /** Somebody typed or reloaded the address */
  @Public()
  @Get()
  typed(@Res() res: Response) { res.setHeader("Cache-Control", "no-store"); res.setHeader("Referrer-Policy", "no-referrer"); page(res, "problem=expired"); }

  @Public()
  @Get("finish")
  finish(@Req() req: Request, @Res() res: Response) {
    return this.step(req, res, async () => {
      const r = await this.open.finish(ref(req), session(req), client(req));
      if ("ask" in r) { keepRef(res, r.ask); return page(res, "ask=1"); }
      dropRef(res);
      if ("kept" in r) return page(res, "in=kept");
      setSessionCookie(res, r.started.token, r.started.remember, r.started.maxAgeMs);
      page(res, "in=new");
    });
  }

  /** For the page with the question: who is signed in, and who would be. */
  @Public()
  @Get("question")
  @Header("Cache-Control", "no-store")
  async question(@Req() req: Request) {
    return this.open.question(ref(req), session(req)).catch((e) => { throw e instanceof OpenRefused ? new GoneException({ message: "This question is no longer open", problem: e.problem }) : e; });
  }

  /** Yes or no. Needs the x-sbx-csrf header like every other change, so no other website can press it. */
  @Public()
  @Post("answer")
  @HttpCode(200)
  async answer(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    res.setHeader("Cache-Control", "no-store");
    const { yes } = parse(z.object({ yes: z.boolean() }), body);
    dropRef(res);
    try {
      const r = await this.open.answer(ref(req), session(req), yes, client(req));
      if ("started" in r) setSessionCookie(res, r.started.token, r.started.remember, r.started.maxAgeMs);
      return { in: "kept" in r ? "kept" : "new" };
    } catch (e) { throw e instanceof OpenRefused ? new GoneException({ message: "This question is no longer open", problem: e.problem }) : e; }
  }
}
