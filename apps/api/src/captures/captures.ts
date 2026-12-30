import { Body, Controller, Delete, Get, Headers, HttpCode, Injectable, Logger, OnModuleDestroy, OnModuleInit, Param, Patch, Post, Put, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { CAPTURE_COLOURS, CAPTURE_LINK_ITEMS, CAPTURE_NOTES_MAX, CAPTURE_PART, CAPTURE_TAGS_MAX, type CaptureRules } from "@sampbidx/core";
import { CurrentUser, Platform, Public } from "../common/decorators";
import { clientIp, type AuthUser } from "../common/context";
import { sha256 } from "../common/crypto";
import { backgroundJobs } from "../common/jobs";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { sessionToken } from "../common/session-token";
import { parse, z } from "../common/zod";
import { CapturesService } from "./captures.service";

const name = z.string().trim().min(1, "Give it a name").max(200), tags = z.array(z.string().trim().min(1).max(40)).max(CAPTURE_TAGS_MAX).transform((l) => [...new Set(l)]);
const notes = z.array(z.object({ at: z.number().min(0).max(86400), text: z.string().trim().min(1).max(500) })).max(CAPTURE_NOTES_MAX).transform((l) => l.sort((a, b) => a.at - b.at)), whole = z.number().int().min(0);
const NEW = z.object({ id: z.uuid(), name, mime: z.string().max(60), size: whole.min(1), width: whole.max(100_000).default(0), height: whole.max(200_000).default(0), durationMs: whole.max(86400_000).default(0), description: z.string().max(5000).default(""), words: z.string().max(50_000).default(""), tags: tags.default([]), folderId: z.uuid().nullish(), notes: notes.default([]), thumbBase64: z.string().max(280_000).nullish() });
const CHANGE = z.object({ name, description: z.string().max(5000), tags, folderId: z.uuid().nullable(), notes, favourite: z.boolean() }).partial();
const FOLDER = z.object({ name: z.string().trim().min(1, "Give the collection a name").max(60), color: z.enum(CAPTURE_COLOURS).default("blue") });
const password = z.string().min(6, "Use at least 6 characters").max(100).nullish(), days = z.number().int().min(1).max(365);
const LINK = z.object({ ids: z.array(z.uuid()).min(1).max(CAPTURE_LINK_ITEMS), title: z.string().trim().min(1, "Give it a title").max(200), message: z.string().trim().max(5000).default(""), audience: z.enum(["ANYONE", "COMPANY"]).default("ANYONE"), password, days, allowDownload: z.boolean().default(true) });
const LIST = z.object({ q: z.string().max(200).optional(), kind: z.enum(["IMAGE", "VIDEO"]).optional(), folder: z.union([z.literal("none"), z.uuid()]).optional(), tag: z.string().max(40).optional(), favourite: z.literal("true").transform(() => true).optional(), sort: z.enum(["newest", "oldest", "name", "largest"]).default("newest"), page: z.coerce.number().int().min(1).max(10_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(24) });
const OPEN = z.object({ password: z.string().max(100).optional() });

/** Capture & Record: a person's own screenshots, recordings, collections and links. */
@Controller("captures")
export class CapturesController {
  constructor(private captures: CapturesService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) { return this.captures.list(u, parse(LIST, Object.fromEntries(Object.entries(q).filter(([, v]) => v !== "")))); }
  @Get("overview") overview(@CurrentUser() u: AuthUser) { return this.captures.overview(u); }
  @Put("settings") settings(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.captures.saveSettings(u, b); }
  @Post("folders") addFolder(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.captures.addFolder(u, parse(FOLDER, b)); }
  @Put("folders/:folderId") setFolder(@CurrentUser() u: AuthUser, @Param("folderId") id: string, @Body() b: unknown) { return this.captures.setFolder(u, id, parse(FOLDER, b)); }
  @Delete("folders/:folderId") removeFolder(@CurrentUser() u: AuthUser, @Param("folderId") id: string) { return this.captures.removeFolder(u, id); }

  @Get("links") links(@CurrentUser() u: AuthUser, @Query("capture") id?: string) { return this.captures.links(u, id); }
  @Post("links") addLink(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.captures.addLink(u, parse(LINK, b)); }
  @Patch("links/:linkId") setLink(@CurrentUser() u: AuthUser, @Param("linkId") id: string, @Body() b: unknown) { return this.captures.setLink(u, id, parse(LINK.omit({ ids: true, audience: true }).extend({ message: z.string().trim().max(5000), allowDownload: z.boolean() }).partial(), b)); }
  @Delete("links/:linkId") endLink(@CurrentUser() u: AuthUser, @Param("linkId") id: string) { return this.captures.endLink(u, id); }
  /** A link that a colleague made for people of the company */
  @HttpCode(200) @Post("shared/:token/open") open(@CurrentUser() u: AuthUser, @Param("token") t: string, @Body() b: unknown) { return this.captures.visit(t, parse(OPEN, b ?? {}).password, u, u.id); }
  @Get("shared/:token/content/:id") linked(@CurrentUser() u: AuthUser, @Param("token") t: string, @Param("id") id: string, @Res() res: Response, @Headers("range") range?: string, @Query("k") k?: string, @Query("download") d?: string) { return this.captures.linked(t, id, k, u, range, d === "1", res); }

  @Post() begin(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.captures.begin(u, parse(NEW, b)); }
  @HttpCode(200) @Post("remove") removeMany(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.captures.remove(u, parse(z.object({ ids: z.array(z.uuid()).min(1).max(200) }), b).ids); }
  @Put(":id/parts/:n") part(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("n") n: string, @Body() b: unknown) { return this.captures.part(u, id, parse(z.coerce.number().int().min(0).max(1000), n), parse(z.object({ dataBase64: z.string().min(1).max(Math.ceil(CAPTURE_PART / 3) * 4 + 4) }), b).dataBase64); }
  @HttpCode(200) @Post(":id/complete") complete(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.captures.complete(u, id); }
  @Get(":id") one(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.captures.one(u, id); }
  @Patch(":id") change(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.captures.change(u, id, parse(CHANGE, b)); }
  @Delete(":id") remove(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.captures.remove(u, [id]); }
  @Get(":id/content") content(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response, @Headers("range") range?: string, @Query("download") d?: string) { return this.captures.content(u, id, range, d === "1", res); }
  @Get(":id/thumb") thumb(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response) { return this.captures.thumb(u, id, res); }
}

/** What somebody with a link sees, without an account. */
@Public()
@Controller("public/captures")
export class PublicCapturesController {
  constructor(private captures: CapturesService, private prisma: PrismaService) {}
  @HttpCode(200) @Post(":token/open")
  async open(@Param("token") t: string, @Body() b: unknown, @Req() req: Request) {
    rateLimit(`capture-open:${clientIp(req)}`, 120, 60_000, "Too many requests. Please wait a minute and try again."); const s = sessionToken(req)?.token; // The sender's own look at the link is not counted
    const viewer = s ? (await this.prisma.session.findFirst({ where: { tokenHash: sha256(s), revokedAt: null, expiresAt: { gt: new Date() } }, select: { userId: true } }))?.userId ?? null : null; return this.captures.visit(t, parse(OPEN, b ?? {}).password, null, viewer);
  }
  @Get(":token/content/:id") content(@Param("token") t: string, @Param("id") id: string, @Res() res: Response, @Headers("range") range?: string, @Query("k") k?: string, @Query("download") d?: string) { return this.captures.linked(t, id, k, null, range, d === "1", res); }
}

/** Limits for everyone, set by the Console Admin. */
@Platform()
@Controller("console/captures")
export class ConsoleCapturesController {
  constructor(private captures: CapturesService, private prisma: PrismaService) {}
  @Get("rules") async rules() { const [rules, n, links] = await Promise.all([this.captures.rules(), this.prisma.capture.groupBy({ by: ["kind"], where: { ready: true }, _count: true, _sum: { size: true } }), this.prisma.captureLink.count({ where: { expiresAt: { gt: new Date() } } })]); return { rules, stored: n.map((x) => ({ kind: x.kind, n: x._count, bytes: x._sum.size ?? 0 })), links }; }
  @Put("rules") save(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.captures.saveRules(u, parse(z.object({ maxMinutes: whole.min(1).max(180), maxVideoMb: whole.min(10).max(1000), personGb: z.number().min(0.1).max(100), linkDays: days, linkMaxDays: days, publicLinks: z.boolean(), needPassword: z.boolean() }).refine((r) => r.linkDays <= r.linkMaxDays, { message: "The usual time cannot be longer than the longest", path: ["linkDays"] }), b) as CaptureRules); }
}

@Injectable()
export class CapturesJob implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null; private log = new Logger("Captures");
  constructor(private captures: CapturesService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => void this.captures.tidy().catch((e) => this.log.warn(String(e))), 3600_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
}
