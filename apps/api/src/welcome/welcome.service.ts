import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { DAY_PARTS, WELCOME_LEVELS, WELCOME_LIMITS, cleanWelcome, welcomeFor, welcomeFromGreeting, type UserPreferences, type WelcomeMode, type WelcomePlan, type WelcomeSettings } from "@sampbidx/core";
import sharp from "sharp";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { SubscriptionAccess } from "../subscription/access";

interface Stored { live?: unknown; draft?: unknown; draftAt?: string; draftBy?: string; publishedAt?: string; publishedBy?: string; version?: number }
interface Look { effects?: { welcome?: { on?: boolean } } }
export const WELCOME_SCOPE = "welcome";
const PICTURE = { logoLight: { width: 1200, height: 420, name: "Logo" }, logoDark: { width: 1200, height: 420, name: "Logo" }, background: { width: 2000, height: 1300, name: "Background" } } as const;
export type WelcomePicture = keyof typeof PICTURE;

/** The welcome after signing in. One published version for the platform, one draft of the Console, and each person's own choice. */
@Injectable()
export class WelcomeService {
  constructor(private prisma: PrismaService, private audit: AuditService, private subscription: SubscriptionAccess) {}

  private stored(settings: unknown) { return ((settings as { welcome?: Stored } | null)?.welcome ?? {}) as Stored; }
  /** Until something is published, the switch and the own texts of the earlier greeting count. */
  private live(settings: unknown): WelcomeSettings { const s = this.stored(settings); return s.live ? cleanWelcome(s.live) : welcomeFromGreeting((settings as { greeting?: unknown } | null)?.greeting); }

  /** The welcome of one person. The feature, the look of the organisation and an ended subscription are decided here, not in the browser. */
  async planFor(u: AuthUser, prefs: UserPreferences, settings: unknown, look: Look | null): Promise<WelcomePlan> {
    const live = this.live(settings);
    let allowed = u.isPlatform || (u.access.welcome_experience?.state === "active" && can(u, "welcome_experience", "view"));
    if (look?.effects?.welcome?.on === false) allowed = false;
    if (allowed && live.enabled && u.tenantId) {
      const t = await this.prisma.tenant.findUnique({ where: { id: u.tenantId }, include: { plan: true } });
      if (t && (await this.subscription.locked(t))) allowed = false;
    }
    return welcomeFor(live, { level: u.level, choice: prefs.welcome, allowed, mayChoose: u.isPlatform || mayDo(u, "welcome_experience", "configure"), can: (k) => u.access[k]?.state === "active" && can(u, k, "view") });
  }

  async choose(u: AuthUser, mode: WelcomeMode | null) {
    // The guard leaves a feature that somebody does not have to the handler
    if (!u.isPlatform && !(u.access.welcome_experience?.state === "active" && mayDo(u, "welcome_experience", "configure"))) throw new ForbiddenException("You do not have access to this feature");
    const st = await this.state();
    if (!this.live(st.settings).allowOwn) throw new ForbiddenException("The Console Admin has set the welcome for everybody");
    const { welcome: _, ...rest } = ((await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { preferences: true } })).preferences ?? {}) as Record<string, unknown>;
    await this.prisma.user.update({ where: { id: u.id }, data: { preferences: { ...rest, ...(mode ? { welcome: mode } : {}) } as object } });
    return { mode };
  }

  private state() { return this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 }, select: { settings: true } }); }
  /** Writes only this part of the settings, so another page of the Console that saves at the same moment loses nothing. */
  private async write(next: Stored) { await this.prisma.$executeRaw`UPDATE "SystemState" SET "settings" = jsonb_set(COALESCE("settings", '{}'::jsonb), '{welcome}', ${JSON.stringify(next)}::jsonb) WHERE "id" = 1`; }

  async view() {
    const { settings } = await this.state(), s = this.stored(settings);
    return { live: this.live(settings), draft: s.draft ? cleanWelcome(s.draft) : null, draftAt: s.draftAt ?? null, draftBy: s.draftBy ?? null, publishedAt: s.publishedAt ?? null, publishedBy: s.publishedBy ?? null, version: s.version ?? 0 };
  }

  private async check(raw: unknown): Promise<WelcomeSettings> {
    const r = (raw && typeof raw === "object" ? raw : {}) as Partial<WelcomeSettings>, fields: { path: string; message: string }[] = [];
    if (Array.isArray(r.messages)) {
      if (r.messages.length > WELCOME_LIMITS.messages) fields.push({ path: "messages", message: `At most ${WELCOME_LIMITS.messages} messages` });
      r.messages.forEach((m, i) => { const t = String(m?.text ?? "").trim(); if (!t) fields.push({ path: `messages.${i}`, message: `Message ${i + 1} is empty` }); else if (t.length > WELCOME_LIMITS.message) fields.push({ path: `messages.${i}`, message: `Message ${i + 1} is longer than ${WELCOME_LIMITS.message} characters` }); });
    }
    const s = cleanWelcome(raw);
    for (const p of DAY_PARTS) for (const h of s.headlines[p]) if (/\{(?!name\})/.test(h)) fields.push({ path: `headlines.${p}`, message: `"${h}": only {name} can be filled in` });
    s.messages.forEach((m, i) => { if (/\{\w*\}/.test(m.text)) fields.push({ path: `messages.${i}`, message: `Message ${i + 1}: names belong in the greeting, not in a message` }); });
    if (fields.length) throw new BadRequestException({ message: "Please check the welcome", fields });
    const ids = Object.values(s.media).filter((x): x is string => !!x);
    if (ids.length && (await this.prisma.attachment.count({ where: { id: { in: ids }, scope: WELCOME_SCOPE } })) !== new Set(ids).size) throw new BadRequestException("A picture of the welcome is missing. Upload it again.");
    return s;
  }

  async saveDraft(u: AuthUser, raw: unknown) {
    const draft = await this.check(raw), s = this.stored((await this.state()).settings);
    await this.write({ ...s, draft, draftAt: new Date().toISOString(), draftBy: u.name });
    await this.audit.log(u, "platform.welcome_draft_saved", { tenantId: null });
    return this.view();
  }
  async discard(u: AuthUser) {
    const { draft: _, draftAt: _a, draftBy: _b, ...s } = this.stored((await this.state()).settings);
    await this.write(s); await this.audit.log(u, "platform.welcome_draft_discarded", { tenantId: null }); await this.tidy();
    return this.view();
  }
  async publish(u: AuthUser, raw: unknown) {
    const live = await this.check(raw), { settings } = await this.state(), before = this.live(settings);
    await this.write({ live, publishedAt: new Date().toISOString(), publishedBy: u.name, version: (this.stored(settings).version ?? 0) + 1 });
    await this.audit.log(u, "platform.welcome_published", { tenantId: null, details: { enabled: live.enabled, seconds: live.seconds, messages: live.messages.length, workspaces: WELCOME_LEVELS.filter((l) => live.workspaces[l].on) }, before, after: live });
    await this.tidy();
    return this.view();
  }

  /** Pictures that neither the published version nor the draft uses. Fresh ones stay, somebody may be about to save them. */
  private async tidy() {
    const v = await this.view(), used = [v.live, v.draft].flatMap((s) => (s ? Object.values(s.media) : [])).filter((x): x is string => !!x);
    await this.prisma.attachment.deleteMany({ where: { scope: WELCOME_SCOPE, id: { notIn: used }, createdAt: { lt: new Date(Date.now() - 86400_000) } } });
  }

  /** Every picture is drawn again, so scripts, metadata and hidden content of the uploaded file are gone. */
  async upload(u: AuthUser, kind: WelcomePicture, dataBase64: string) {
    const p = PICTURE[kind], data = Buffer.from(dataBase64, "base64");
    if (!data.length || data.length > 8 * 1024 * 1024) throw new BadRequestException("Choose a picture of at most 8 MB");
    let out: { data: Buffer; info: { width: number; height: number } };
    try {
      const open = (density?: number) => sharp(data, { limitInputPixels: 40_000_000, failOn: "error", ...(density ? { density } : {}) }).timeout({ seconds: 15 });
      const m = await open().metadata();
      if (!["png", "jpeg", "webp", "svg"].includes(m.format ?? "") || !m.width || !m.height) throw new Error("format");
      if (m.format === "svg" && /<!ENTITY/i.test(data.toString("utf8"))) throw new Error("entities");
      const density = m.format === "svg" ? Math.min(1200, Math.max(72, Math.ceil(72 * Math.min(p.width / m.width, p.height / m.height)))) : undefined;
      out = await open(density).rotate().toColourspace("srgb").resize({ width: p.width, height: p.height, fit: "inside", withoutEnlargement: true }).webp({ quality: kind === "background" ? 78 : 92, alphaQuality: 100 }).toBuffer({ resolveWithObject: true });
    } catch { throw new BadRequestException("This file is no usable picture. Use PNG, JPG, WebP or SVG."); }
    if (kind !== "background" && (out.info.width < 200 || out.info.width / out.info.height > 12)) throw new BadRequestException("The logo is too small. Use one that is at least 200 pixels wide.");
    if (kind === "background" && out.info.width < 1000) throw new BadRequestException("The background is too small. Use a picture that is at least 1000 pixels wide.");
    const row = await this.prisma.attachment.create({ data: { tenantId: null, ownerId: u.id, scope: WELCOME_SCOPE, name: `${p.name}.webp`, mime: "image/webp", size: out.data.length, data: new Uint8Array(out.data) } });
    await this.audit.log(u, "platform.welcome_picture_uploaded", { tenantId: null, details: { kind, bytes: out.data.length } });
    return { id: row.id, width: out.info.width, height: out.info.height, size: out.data.length };
  }

  /** People get the pictures of the published version only; the Console also sees those of a draft. */
  async media(id: string, console: boolean) {
    const used = console || Object.values(this.live((await this.state()).settings).media).includes(id);
    const f = used && /^[0-9a-f-]{36}$/i.test(id) ? await this.prisma.attachment.findFirst({ where: { id, scope: WELCOME_SCOPE }, select: { mime: true, data: true } }) : null;
    if (!f) throw new NotFoundException("Picture not found");
    return f;
  }
}
