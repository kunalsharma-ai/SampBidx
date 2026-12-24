import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { SIGNUP_LEVELS, USERNAME_RE } from "@sampbidx/core";
import { AccountService } from "./account.service";
import { setSessionCookie } from "./auth.controller";
import { AllowWhenLocked, CurrentUser, Public } from "../common/decorators";
import { clientIp, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { SystemMailer } from "./mailer";
import { ActivationService } from "./activation.service";
import { SampGuardService } from "../sampguard/sampguard.service";

const email = z.string().trim().toLowerCase().email("Enter a valid email").max(254);
const code = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code");

/** Email-code sign-in, password recovery and self-service sign-up. */
@AllowWhenLocked()
@Controller("auth")
export class AccountController {
  constructor(private account: AccountService, private prisma: PrismaService, private audit: AuditService, private mailer: SystemMailer, private sampguard: SampGuardService, private activation: ActivationService) {}

  /** What the sign-in pages may offer. Says nothing about any particular account. */
  @Public()
  @Get("options")
  async options() {
    const s = await this.account.settings();
    return { usernameLogin: s.usernameLogin, otpLogin: s.otpLogin, publicSignup: s.publicSignup, emailCodes: await this.mailer.platformConfigured(), sso: { sampguard: await this.sampguard.ssoAvailable() } };
  }

  @Public()
  @Post("otp/request")
  @HttpCode(200)
  async requestOtp(@Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ email }), body);
    rateLimit(`otp:${clientIp(req)}`, 20, 3600_000);
    return this.account.requestCode("LOGIN", b.email, clientIp(req));
  }

  @Public()
  @Post("otp/verify")
  @HttpCode(200)
  async verifyOtp(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(z.object({ email, code, remember: z.boolean().default(false) }), body);
    rateLimit(`otp-verify:${clientIp(req)}`, 30, 15 * 60_000);
    const r = await this.account.verifyLoginCode(b.email, b.code, b.remember, clientIp(req), req.headers["user-agent"]);
    setSessionCookie(res, r.token, r.remember, r.maxAgeMs);
    return { stage: r.stage };
  }

  @Public()
  @Post("password/verify")
  @HttpCode(200)
  async verifyReset(@Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ email, code }), body);
    rateLimit(`otp-verify:${clientIp(req)}`, 30, 15 * 60_000);
    return this.account.verifyResetCode(b.email, b.code);
  }

  /** The reset page checks the link before asking for a new password. Does not use the link up. */
  @Public()
  @Get("password/link")
  async checkLink(@Query("token") token: string | undefined, @Req() req: Request) {
    rateLimit(`reset-link:${clientIp(req)}`, 60, 15 * 60_000);
    if (!token || token.length < 20 || token.length > 200) return { valid: false };
    return this.account.checkResetLink(token);
  }

  @Public()
  @Post("password/reset")
  @HttpCode(200)
  async reset(@Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ resetToken: z.string().min(20).max(200), newPassword: z.string().min(1).max(256), confirmPassword: z.string().max(256) }), body);
    if (b.newPassword !== b.confirmPassword) throw new BadRequestException({ message: "The passwords do not match", fields: [{ path: "confirmPassword", message: "Does not match" }] });
    return this.account.completeReset(b.resetToken, b.newPassword, clientIp(req));
  }

  /** The activation page asks who the link is for before it asks for a password. The secret travels in the body, never in an address or log. */
  @Public()
  @Post("activation/check")
  @HttpCode(200)
  async checkActivation(@Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ token: z.string().max(200) }), body);
    rateLimit(`activation:${clientIp(req)}`, 60, 15 * 60_000);
    return this.activation.look(b.token);
  }

  @Public()
  @Post("activation/complete")
  @HttpCode(200)
  async activate(@Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ token: z.string().min(20).max(200), password: z.string().min(1, "Choose a password").max(256), confirmPassword: z.string().max(256) }), body);
    rateLimit(`activation:${clientIp(req)}`, 60, 15 * 60_000);
    if (b.password !== b.confirmPassword) throw new BadRequestException({ message: "The passwords do not match", fields: [{ path: "confirmPassword", message: "Does not match" }] });
    return this.activation.complete(b.token, b.password, clientIp(req));
  }

  @Public()
  @Get("signup/options")
  async signupOptions(@Query("code") inviteCode?: string) {
    return this.account.signupOptions(inviteCode?.slice(0, 40));
  }

  @Public()
  @Post("signup")
  @HttpCode(200)
  async signup(@Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({
      level: z.enum(SIGNUP_LEVELS), invitationCode: z.string().trim().max(40).optional().or(z.literal("")).transform((v) => v || undefined),
      values: z.record(z.string(), z.union([z.string().max(500), z.boolean()])), password: z.string().max(256), confirmPassword: z.string().max(256),
    }), body);
    rateLimit(`signup:${clientIp(req)}`, 10, 3600_000);
    return this.account.startSignup(b, clientIp(req));
  }

  @Public()
  @Post("signup/:id/resend")
  @HttpCode(200)
  async resend(@Param("id") id: string, @Req() req: Request) {
    rateLimit(`otp:${clientIp(req)}`, 20, 3600_000);
    return this.account.resendSignupCode(parse(z.string().uuid(), id), clientIp(req));
  }

  @Public()
  @Post("signup/:id/verify")
  @HttpCode(200)
  async verifySignup(@Param("id") id: string, @Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(z.object({ code, remember: z.boolean().default(false) }), body);
    rateLimit(`otp-verify:${clientIp(req)}`, 30, 15 * 60_000);
    const r = await this.account.verifySignup(parse(z.string().uuid(), id), b.code, b.remember, clientIp(req), req.headers["user-agent"]);
    if (r.status === "ACTIVE") { setSessionCookie(res, r.token, r.remember, r.maxAgeMs); return { status: r.status, stage: r.stage }; }
    return r;
  }

  /** Lets a signed-in person choose a username for sign-in. */
  @Put("username")
  async setUsername(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ username: z.string().trim().toLowerCase().regex(USERNAME_RE, "Use 3 to 32 lowercase letters, numbers, dots, dashes or underscores").or(z.literal("")) }), body);
    if (u.isPlatform) return { username: null };
    if (b.username && (await this.prisma.user.findFirst({ where: { username: b.username, id: { not: u.id } } }))) throw new ConflictException({ message: "This username is taken", fields: [{ path: "username", message: "Taken" }] });
    await this.prisma.user.update({ where: { id: u.id }, data: { username: b.username || null } });
    await this.audit.log(u, "user.username_changed", { details: { username: b.username || null } });
    return { username: b.username || null };
  }
}
