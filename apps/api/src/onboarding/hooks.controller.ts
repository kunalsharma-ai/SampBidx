import { Controller, Headers, HttpCode, HttpException, Injectable, NotFoundException, Param, Post, Req, Res } from "@nestjs/common";
import type { OnboardingIntegration } from "@prisma/client";
import { createHmac, timingSafeEqual } from "crypto";
import { frFormKind } from "@sampbidx/core";
import express, { type NextFunction, type Request, type Response } from "express";
import { PrismaService } from "../common/prisma.service";
import { ServerToServer } from "../common/decorators";
import { clientIp } from "../common/context";
import { decryptSecret, sha256 } from "../common/crypto";
import { rateLimit } from "../common/ratelimit";
import { SESSION_COOKIE } from "../common/constants";
import { HubService, MAX_BODY_BYTES, message } from "./hub.service";

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** Checks who sent a delivery. Returns null when it is genuine, otherwise what is wrong. */
export function verifySignature(i: Pick<OnboardingIntegration, "provider" | "authMode" | "signatureHeader">, secret: string, raw: Buffer, headers: Record<string, string | string[] | undefined>, now = Date.now()): string | null {
  const h = headers[i.signatureHeader.toLowerCase()];
  const given = (Array.isArray(h) ? h[0] : h)?.trim();
  if (!given) return `The ${i.signatureHeader} header is missing`;
  if (i.authMode === "TOKEN") return same(given.replace(/^Bearer\s+/i, ""), secret) ? null : "The token is wrong";
  if (i.authMode === "HMAC_BODY") {
    const mac = createHmac("sha256", secret).update(raw).digest();
    const v = given.replace(/^sha256=/i, "");
    return same(v.toLowerCase(), mac.toString("hex")) || same(v, mac.toString("base64")) ? null : "The signature is wrong";
  }
  const parts = given.split(",").map((p) => p.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1] ?? "";
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => (v ?? "").toLowerCase());
  if (!/^\d{9,11}$/.test(t) || !sigs.length) return "The signature must look like t=<unix seconds>,v1=<hex>";
  const mac = createHmac("sha256", secret).update(`${t}.`).update(raw).digest("hex");
  if (!sigs.some((s) => same(s, mac))) return "The signature is wrong";
  return Math.abs(now / 1000 - Number(t)) > 300 ? "The timestamp is more than 5 minutes away" : null;
}

/** "https://www.example.com", or "null" for a form opened as a file on a computer. */
export const originAllowed = (origin: string, list: string[]) => !!origin && list.includes(origin.toLowerCase());

@Injectable()
export class HooksService {
  constructor(private prisma: PrismaService, private hub: HubService) {}

  async connection(id: string) {
    const i = /^[0-9a-f-]{36}$/i.test(id) ? await this.prisma.onboardingIntegration.findFirst({ where: { id, deletedAt: null } }) : null;
    if (!i) return { status: 404 as const, message: "Unknown connection" };
    if (!i.enabled) return { status: 503 as const, message: "This connection is paused. Try again later." };
    if (!(await this.hub.approved(i))) return { status: 503 as const, message: "Onboarding is not available for this organisation at the moment" };
    return { status: 200 as const, i };
  }

  async receive(i: OnboardingIntegration, raw: Buffer, headers: Record<string, string | string[] | undefined>, contentType: string) {
    const reject = async (status: number, error: string) => {
      const d = await this.hub.createDelivery(i, "webhook", null, { bytes: raw.length });
      await this.hub.finish(d, { state: "REJECTED", httpStatus: status, error });
      return { status, body: { status: "rejected", message: error } };
    };
    const wrong = verifySignature(i, decryptSecret(i.secretEnc), raw, headers);
    if (wrong) return reject(401, wrong);
    let body: unknown;
    if (/x-www-form-urlencoded/i.test(contentType)) {
      const o: Record<string, string | string[]> = {};
      for (const [k, v] of new URLSearchParams(raw.toString("utf8"))) { const key = k.replace(/\[\]$/, ""); if (["__proto__", "constructor", "prototype"].includes(key)) continue; const had = o[key]; o[key] = had === undefined ? v : [...(Array.isArray(had) ? had : [had]), v]; }
      body = o;
    } else {
      try { body = JSON.parse(raw.toString("utf8")); } catch { return reject(422, "The body is not valid JSON"); }
    }
    // Written down first, encrypted, so nothing is lost if storing fails. Retries read it as JSON.
    const d = await this.hub.createDelivery(i, "webhook", Buffer.from(JSON.stringify(body)), { bytes: raw.length });
    const { delivery, submission } = await this.hub.process(d, body, i, "WEBHOOK");
    const status = delivery.httpStatus ?? 200;
    const what = { STORED: "stored", UPDATED: "updated", DUPLICATE: "duplicate", TEST: "test", FAILED: "received", REJECTED: "rejected" }[delivery.state] ?? "received";
    return { status, body: { status: what, reference: submission?.ref, deliveryId: delivery.id, message: delivery.state === "FAILED" ? "Received. It will be stored after a retry; do not send it again." : delivery.state === "REJECTED" ? delivery.error : undefined } };
  }

  /** The connection behind an address for browsers. Client and vendor forms have separate addresses, and one never accepts the other's. */
  async browserConnection(form: string, token: string) {
    const i = /^[\w-]{30,60}$/.test(token) ? await this.prisma.onboardingIntegration.findUnique({ where: { browserToken: token } }) : null;
    if (!i || i.deletedAt || i.kind !== (form === "client-form" ? "CLIENT" : "VENDOR")) return { status: 404 as const, message: "Unknown form address" };
    return this.connection(i.id);
  }

  /**
   * A submission exactly as the two forms send it from the visitor's browser: multipart, the answers as JSON in "payload", then the
   * signed agreements, logo, signature and documents. A browser cannot keep a secret, so nothing here is trusted: every submission
   * waits for a person, and one that was decided already cannot be changed from outside.
   */
  async receiveBrowser(i: OnboardingIntegration, raw: Buffer, contentType: string) {
    const reject = async (status: number, error: string) => { await this.hub.finish(await this.hub.createDelivery(i, "browser", null, { bytes: raw.length }), { state: "REJECTED", httpStatus: status, error }); return { status, body: { ok: false, message: error } }; };
    let form: FormData;
    try { form = await new globalThis.Response(new Uint8Array(raw), { headers: { "content-type": contentType } }).formData(); } catch { return reject(422, "The submission could not be read"); }
    let body: Record<string, unknown>;
    try { const p = form.get("payload"); body = JSON.parse(typeof p === "string" ? p : await (p as File).text()); if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error(); } catch { return reject(422, "The answers of the form are missing"); }
    const side = frFormKind(body);
    if (!side) return reject(422, "This is not a submission of the onboarding form");
    if (side !== i.kind) return reject(422, side === "VENDOR" ? "This is a vendor submission. Use the address for the vendor form." : "This is a client submission. Use the address for the client form.");
    const files: object[] = [];
    for (const [field, v] of form.entries()) if (typeof v !== "string" && field !== "payload") { if (files.length >= 60) return reject(413, "Too many files"); files.push({ field, name: v.name, dataBase64: Buffer.from(await v.arrayBuffer()).toString("base64") }); }
    // Text parts beside the payload are answers as well
    const parts = [...form.entries()].filter(([k, v]) => k !== "payload" && typeof v === "string");
    const all = { ...body, ...(parts.length ? { otherParts: Object.fromEntries(parts) } : {}), files };
    const ref = typeof body.ref === "string" ? body.ref.trim().slice(0, 120) : "";
    if (ref && (await this.prisma.onboardingSubmission.findFirst({ where: { tenantId: i.tenantId, kind: i.kind, formRef: ref, status: { in: ["APPROVED", "REJECTED", "ADDED", "DUPLICATE"] } }, select: { id: true } }))) return reject(409, "This submission was decided already. Start a new one to send changes.");
    const d = await this.hub.createDelivery(i, "browser", Buffer.from(JSON.stringify(all)), { bytes: raw.length });
    const { delivery, submission } = await this.hub.process(d, all, i, "WEBHOOK");
    const ok = ["STORED", "UPDATED", "DUPLICATE", "TEST", "FAILED"].includes(delivery.state);
    return { status: ok ? 200 : delivery.httpStatus ?? 422, body: { ok, reference: submission?.ref ?? null, ...(ok ? {} : { message: delivery.error }) } };
  }

  /**
   * Runs before the body is read: unknown and paused connections, rate limits and size are settled first,
   * so nobody can make the server hold a large body for a connection that does not exist.
   */
  gate() {
    const read = express.raw({ type: () => true, limit: MAX_BODY_BYTES });
    return async (req: Request, res: Response, next: NextFunction) => {
      const answer = (status: number, text: string) => { res.setHeader("Connection", "close"); res.status(status).json({ status: "rejected", message: text }); };
      const [form, token] = req.path.split("/").filter(Boolean);
      if (form === "client-form" || form === "vendor-form") return this.browserGate(req, res, next, form, token ?? "", read, answer);
      if (req.method !== "POST") return answer(405, "Use POST");
      try {
        rateLimit(`onboarding-ip:${clientIp(req)}`, 120, 60_000, "Too many deliveries. Try again in a minute.");
        const id = req.path.split("/").filter(Boolean)[0] ?? "";
        const c = await this.connection(id);
        if (c.status !== 200) return answer(c.status, c.message);
        rateLimit(`onboarding-hook:${id}`, 120, 60_000, "Too many deliveries. Try again in a minute.");
        const tooLarge = async () => {
          const d = await this.hub.createDelivery(c.i, "webhook", null, { bytes: Math.min(Number(req.headers["content-length"]) || 0, 2_000_000_000) });
          await this.hub.finish(d, { state: "REJECTED", httpStatus: 413, error: "The delivery is larger than 110 MB" });
          answer(413, "The delivery is larger than 110 MB. Send large files without their data.");
        };
        if (Number(req.headers["content-length"]) > MAX_BODY_BYTES) return await tooLarge();
        (req as Request & { hook?: OnboardingIntegration }).hook = c.i;
        read(req, res, (e?: unknown) => { if (!e) return next(); if ((e as { type?: string }).type === "entity.too.large") void tooLarge().catch(next); else answer(400, "The body could not be read"); });
      } catch (e) {
        if (e instanceof HttpException) answer(e.getStatus(), message(e)); else next(e);
      }
    };
  }

  private open = 0;
  private async browserGate(req: Request, res: Response, next: NextFunction, form: string, token: string, read: ReturnType<typeof express.raw>, answer: (status: number, text: string) => void) {
    try {
      const c = await this.browserConnection(form, token), origin = req.headers.origin ?? "";
      const allowed = c.status !== 404 && originAllowed(origin, "i" in c ? c.i?.browserOrigins ?? [] : []);
      // The browser shows a refused answer only to a page it may answer to
      if (allowed) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
      if (req.method === "OPTIONS") {
        if (!allowed) return answer(403, "This website is not allowed to send the form");
        res.setHeader("Access-Control-Allow-Methods", "POST"); res.setHeader("Access-Control-Allow-Headers", "X-FR-Portal, Content-Type"); res.setHeader("Access-Control-Max-Age", "600");
        res.status(204).end(); return;
      }
      if (req.method !== "POST") return answer(405, "Use POST");
      rateLimit(`form-ip:${clientIp(req)}`, 20, 10 * 60_000, "Too many submissions. Try again in a few minutes.");
      if (c.status !== 200 || !("i" in c) || !c.i) return answer(c.status, "message" in c ? c.message ?? "" : "");
      const i = c.i;
      if (!allowed) { await this.hub.finish(await this.hub.createDelivery(i, "browser", null), { state: "REJECTED", httpStatus: 403, error: `Sent from ${origin.slice(0, 200) || "an unknown website"}, which is not on the list of allowed websites` }); return answer(403, "This website is not allowed to send the form"); }
      rateLimit(`form:${i.id}`, 60, 60_000, "Too many submissions. Try again in a minute.");
      if (!req.headers["x-fr-portal"] || !/^multipart\/form-data/i.test(req.headers["content-type"] ?? "")) return answer(415, "Send the form as multipart/form-data with the X-FR-Portal header");
      const size = Number(req.headers["content-length"]);
      if (!(size > 0)) return answer(411, "The size of the submission is missing");
      if (size > MAX_BODY_BYTES) return answer(413, "The submission is larger than 110 MB");
      // Whole files are held in memory while they are read, so only a few at a time
      if (this.open >= 6) { res.setHeader("Retry-After", "20"); return answer(503, "Busy at the moment. Try again in a few seconds."); }
      this.open++;
      res.once("close", () => { this.open--; });
      (req as Request & { hook?: OnboardingIntegration }).hook = i;
      read(req, res, (e?: unknown) => (e ? answer(400, "The submission could not be read") : next()));
    } catch (e) { if (e instanceof HttpException) answer(e.getStatus(), message(e)); else next(e); }
  }

  /** Large bodies on the signed-in upload routes are read only for people with a live session. */
  sessionGate() {
    return async (req: Request, res: Response, next: NextFunction) => {
      const token = (req as Request & { cookies?: Record<string, string> }).cookies?.[SESSION_COOKIE];
      const s = token ? await this.prisma.session.findUnique({ where: { tokenHash: sha256(token) }, select: { revokedAt: true, expiresAt: true } }).catch(() => null) : null;
      if (!s || s.revokedAt || s.expiresAt < new Date()) { res.setHeader("Connection", "close"); res.status(401).json({ message: "Please sign in" }); return; }
      next();
    };
  }
}

@ServerToServer()
@Controller("v1/hooks/onboarding")
export class OnboardingHooksController {
  constructor(private hooks: HooksService) {}

  /** The client form and the vendor form, sent straight from the visitor's browser */
  @Post(":form/:token")
  @HttpCode(200)
  async browser(@Req() req: Request & { hook?: OnboardingIntegration }, @Headers("content-type") type: string, @Res({ passthrough: true }) res: Response) {
    if (!req.hook) throw new NotFoundException("Unknown form address");
    const r = await this.hooks.receiveBrowser(req.hook, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), type ?? "");
    res.status(r.status);
    return r.body;
  }

  @Post(":id")
  @HttpCode(200)
  async receive(@Param("id") _id: string, @Req() req: Request & { hook: OnboardingIntegration }, @Headers() headers: Record<string, string>, @Res({ passthrough: true }) res: Response) {
    const r = await this.hooks.receive(req.hook, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), headers, headers["content-type"] ?? "");
    res.status(r.status);
    return r.body;
  }
}
