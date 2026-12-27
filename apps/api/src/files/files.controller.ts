import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { PrismaService } from "../common/prisma.service";
import { CurrentUser } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { FilesService } from "./files.service";

const SCOPE_FEATURE: Record<string, string | null> = { onboarding: null, email: "smtp", procurement: "procurement", remark: "bids", contract: "contracts", rfq: "rfqs", vendor_quote: "vendor_coordination", submission: "submissions", ratecard: "rate_cards", external: "external_messages" };

/** Sends a stored file with headers under which nothing in it can run. */
export function sendFile(res: Response, f: { name: string; mime: string; data: Uint8Array }, inline = false) {
  res.setHeader("Content-Type", f.mime);
  // Only types a browser shows without running anything can open in place; everything else downloads.
  const preview = inline && ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"].includes(f.mime);
  if (preview && f.mime !== "application/pdf") res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader("Content-Disposition", `${preview ? "inline" : "attachment"}; filename="${encodeURIComponent(f.name)}"`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(Buffer.from(f.data));
}

@Controller("files")
export class FilesController {
  constructor(private prisma: PrismaService, private files: FilesService) {}

  /** Upload one file (base64 JSON body). The file is private until it is attached to a message or record. */
  @Post()
  async upload(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ scope: z.enum(["onboarding", "email", "procurement", "remark", "contract", "rfq", "vendor_quote", "submission", "ratecard", "external"]), name: z.string().min(1).max(200), mime: z.string().max(120), dataBase64: z.string().min(1) }), body);
    const feat = SCOPE_FEATURE[b.scope];
    const ok = !u.isPlatform && (b.scope === "procurement" && can(u, "vendor_pricing", "edit") ? true : feat ? can(u, feat, "edit") : can(u, "client_onboarding", "edit") || can(u, "vendor_onboarding", "edit"));
    if (!ok) throw new ForbiddenException("You cannot upload files here");
    return this.files.store(u, b.scope, b);
  }

  /** Download: only people who can see the message or record the file belongs to. */
  @Get(":id")
  async download(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response, @Query("inline") inline?: string) {
    const f = await this.prisma.attachment.findUnique({ where: { id } });
    if (!f) throw new NotFoundException("File not found");
    if (!(await this.files.allowed(u, f))) throw new NotFoundException("File not found");
    sendFile(res, f, inline === "1");
  }
}
