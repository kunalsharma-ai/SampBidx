import { Body, Controller, Get, Headers, HttpCode, NotFoundException, Param, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { PrismaService } from "../common/prisma.service";
import { Public } from "../common/decorators";
import { clientIp } from "../common/context";
import { keyedHash } from "../common/crypto";
import { rateLimit } from "../common/ratelimit";
import { DEMO_DAYS_AHEAD, DEMO_INDUSTRIES, DEMO_TIMES, COUNTRIES } from "@sampbidx/core";
import { parse, z } from "../common/zod";
import { SiteService } from "./site.service";
import { EnquiryService } from "./enquiries";

export const PREVIEW_COOKIE = "sbx-site-preview";
const MINUTE = 60_000;
const webOrigin = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";
const enquiry = z.object({
  kind: z.enum(["SUPPORT", "DEMO", "SALES"]), name: z.string().trim().min(2, "Please enter your name").max(120), email: z.string().trim().toLowerCase().max(200).email("Please enter a valid e-mail address"),
  company: z.string().trim().max(160).default(""), phone: z.string().trim().max(40).default(""), subject: z.string().trim().min(3, "Please enter a subject").max(160), message: z.string().trim().min(10, "Please describe your question in a few words").max(5000),
  page: z.string().trim().max(200).default(""), files: z.array(z.object({ name: z.string().min(1).max(200), mime: z.string().max(120).default(""), dataBase64: z.string().min(1).max(7_500_000) })).max(10).default([]),
  country: z.string().trim().max(2).default(""), industry: z.string().trim().max(60).default(""), wishDate: z.string().trim().max(10).default(""), wishTime: z.string().trim().max(20).default(""), timeZone: z.string().trim().max(60).default(""),
  landing: z.string().trim().max(200).default(""), source: z.string().trim().max(200).default(""),
  website: z.string().max(500).default(""), took: z.number().min(0).default(0), captcha: z.string().max(5000).optional(),
}).superRefine((b, c) => {
  if (b.kind !== "DEMO") return;
  const need = (path: string, ok: boolean, message: string) => { if (!ok) c.addIssue({ code: "custom", path: [path], message }); };
  need("company", b.company.length > 1, "Please enter your company"); need("phone", b.phone.replace(/\D/g, "").length >= 6, "Please enter a contact number");
  need("country", COUNTRIES.some((x) => x.code === b.country), "Please choose your country"); need("industry", (DEMO_INDUSTRIES as readonly string[]).includes(b.industry), "Please choose your industry");
  // A visitor can be a day ahead of the server or behind it.
  const day = /^\d{4}-\d{2}-\d{2}$/.test(b.wishDate) ? (Date.parse(`${b.wishDate}T12:00:00Z`) - Date.now()) / 86_400_000 : NaN;
  need("wishDate", day > -1 && day < DEMO_DAYS_AHEAD + 2, `Please choose a day within the next ${DEMO_DAYS_AHEAD} days`); need("wishTime", (DEMO_TIMES as readonly string[]).includes(b.wishTime), "Please choose a time");
});

/** Everything the public website reads. No sign-in, and nothing of any organisation. */
@Public()
@Controller("public/site")
export class PublicSiteController {
  constructor(private prisma: PrismaService, private site: SiteService, private enquiries: EnquiryService) {}
  private preview = (req: Request, header?: string) => this.site.isPreview(header) || this.site.isPreview((req.cookies as Record<string, string> | undefined)?.[PREVIEW_COOKIE]);

  @Get()
  bundle(@Req() req: Request, @Headers("x-site-preview") p?: string) { return this.site.bundle(this.preview(req, p)); }

  /** Opens the website with drafts for the Console, or leaves that view again. The link is signed and works for two hours. */
  @Get("preview")
  open(@Query("token") token: string | undefined, @Query("to") to: string | undefined, @Res() res: Response) {
    if (this.site.isPreview(token)) res.cookie(PREVIEW_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: webOrigin().startsWith("https:"), path: "/", maxAge: 2 * 60 * MINUTE });
    else res.clearCookie(PREVIEW_COOKIE, { path: "/" });
    res.redirect(`${webOrigin()}${/^\/(?![/\\])[\w\-/?=&#.]*$/.test(to ?? "") ? to : "/"}`);
  }

  /** The public plans in the shape all Samp applications share. */
  @Get("plans")
  plans(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    rateLimit(`site-plans:${clientIp(req)}`, 120, MINUTE, "Please wait a moment before you ask again.");
    res.setHeader("cache-control", "public, max-age=30");
    return this.site.publicPlans();
  }

  @Get("search")
  search(@Req() req: Request, @Query("q") q = "") {
    rateLimit(`site-search:${clientIp(req)}`, 120, MINUTE, "Please wait a moment before you search again.");
    return this.site.search(String(q).slice(0, 200), this.preview(req));
  }

  @Get("articles/:slug")
  async article(@Req() req: Request, @Param("slug") slug: string, @Headers("x-site-preview") p?: string) {
    const a = await this.site.bySlug("ARTICLE", slug, this.preview(req, p)); if (!a) throw new NotFoundException("Article not found");
    return a;
  }
  @Get("pages/:slug")
  async page(@Req() req: Request, @Param("slug") slug: string, @Headers("x-site-preview") p?: string) {
    const a = await this.site.bySlug("PAGE", slug, this.preview(req, p)); if (!a) throw new NotFoundException("Page not found");
    return a;
  }

  /** The text of a feature or solution page. */
  @Get("features/:slug")
  async group(@Req() req: Request, @Param("slug") slug: string, @Headers("x-site-preview") p?: string) {
    const a = await this.site.bySlug("FEATURE_GROUP", slug, this.preview(req, p)); if (!a) throw new NotFoundException("Page not found");
    return a;
  }
  @Get("solutions/:slug")
  async solution(@Req() req: Request, @Param("slug") slug: string, @Headers("x-site-preview") p?: string) {
    const a = await this.site.bySlug("SOLUTION", slug, this.preview(req, p)); if (!a) throw new NotFoundException("Page not found");
    return a;
  }

  @Post("articles/:slug/feedback") @HttpCode(200)
  async feedback(@Req() req: Request, @Param("slug") slug: string, @Body() body: unknown) {
    const b = parse(z.object({ helpful: z.boolean(), comment: z.string().trim().max(1000).default("") }), body), visitor = keyedHash(`site-read:${clientIp(req)}:${req.headers["user-agent"] ?? ""}`);
    rateLimit(`site-feedback:${visitor}`, 30, 10 * MINUTE);
    const e = await this.prisma.siteEntry.findFirst({ where: { kind: "ARTICLE", slug, status: "PUBLISHED" }, select: { id: true } }); if (!e) throw new NotFoundException("Article not found");
    await this.prisma.siteFeedback.upsert({ where: { entryId_visitor: { entryId: e.id, visitor } }, create: { entryId: e.id, visitor, ...b }, update: b });
    return { ok: true };
  }

  @Post("enquiries") @HttpCode(200)
  enquire(@Req() req: Request, @Body() body: unknown) { return this.enquiries.receive(parse(enquiry, body), clientIp(req)); }

  /** Pictures uploaded for the website. */
  @Get("media/:id")
  async media(@Param("id") id: string, @Res() res: Response) {
    const f = await this.prisma.attachment.findFirst({ where: { id, scope: "site_media" } }); if (!f) throw new NotFoundException("Not found");
    res.setHeader("Content-Type", f.mime);
    // An SVG opened by itself can never run a script or load anything.
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.send(Buffer.from(f.data));
  }
}
