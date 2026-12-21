import { Injectable } from "@nestjs/common";
import type { EmailPolicy } from "@prisma/client";
import { effectiveEmailMode, emailFeatures, type EmailFeatureFlags, type EmailMode, type UserEmailOverride } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";

export type MailLevel = "super" | "manager" | "executive";

/** Console Admin rules for e-mail across every client (SystemState.settings.email). */
export interface PlatformEmailSettings {
  /** Lets Super Workspaces allow their people to connect their own mail servers */
  personalSmtpAllowed: boolean;
  /** Account e-mails of a client fall back to the platform connection when the client's own SMTP is not available */
  tenantPlatformFallback: boolean;
  /** Ceiling for any client's attachment limit (MB) */
  maxAttachmentMb: number;
  /** Extra attachment types no client may send */
  blockedExtensions: string[];
  /** Most connections one client may hold (organisation, workspace and personal together) */
  maxConfigsPerTenant: number;
  /** Ceiling for any client's daily sending limit. 0: no ceiling. */
  maxDailyPerTenant: number;
}
export const DEFAULT_PLATFORM_EMAIL: PlatformEmailSettings = { personalSmtpAllowed: true, tenantPlatformFallback: true, maxAttachmentMb: 25, blockedExtensions: [], maxConfigsPerTenant: 50, maxDailyPerTenant: 0 };

export interface MailActor { id: string; tenantId: string; level: MailLevel; workspaceId: string | null; parentWorkspaceId: string | null; name: string; email: string }

export interface EffectiveMailPolicy {
  level: MailLevel;
  mode: EmailMode;
  /** Plan and Console both allow personal connections */
  personalEntitled: boolean;
  canConfigurePersonal: boolean;
  canEditPersonal: boolean;
  canDeletePersonal: boolean;
  showOrgDetails: boolean;
  features: EmailFeatureFlags;
  suspended: string | null;
  limits: { daily: number; monthly: number; perUserDaily: number; perWorkspaceDaily: number; perMinute: number; maxRecipients: number; maxAttachmentMb: number; maxScheduled: number };
}

@Injectable()
export class MailPolicyService {
  constructor(private prisma: PrismaService, private catalog: CatalogService) {}

  async platform(): Promise<PlatformEmailSettings> {
    const s = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    const e = ((s?.settings as { email?: Partial<PlatformEmailSettings> } | null)?.email ?? {}) as Partial<PlatformEmailSettings>;
    return { ...DEFAULT_PLATFORM_EMAIL, ...e, blockedExtensions: Array.isArray(e.blockedExtensions) ? e.blockedExtensions : [] };
  }

  async policy(tenantId: string): Promise<EmailPolicy> {
    const p = await this.prisma.emailPolicy.findUnique({ where: { tenantId } });
    if (p) return p;
    return this.prisma.emailPolicy.upsert({ where: { tenantId }, create: { tenantId }, update: {} });
  }

  /** The plan allocates personal connections and the Console has not switched them off. */
  async personalEntitled(tenantId: string) {
    const [t, platform, feats] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } }),
      this.platform(),
      this.catalog.features(),
    ]);
    const f = feats.find((x) => x.key === "smtp_personal");
    return !!t && platform.personalSmtpAllowed && !!f && f.enabled && this.catalog.allocation(t).includes("smtp_personal");
  }

  async actor(userId: string): Promise<MailActor | null> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { workspace: true } });
    if (!u || !u.tenantId) return null;
    const level: MailLevel = u.tenantRole === "SUPER_ADMIN" ? "super" : u.workspace?.type === "EXECUTIVE" ? "executive" : "manager";
    return { id: u.id, tenantId: u.tenantId, level, workspaceId: u.workspaceId, parentWorkspaceId: u.workspace?.parentId ?? null, name: u.name, email: u.email };
  }

  override(p: EmailPolicy, userId: string): UserEmailOverride | null {
    return ((p.userOverrides ?? {}) as Record<string, UserEmailOverride>)[userId] ?? null;
  }

  async effective(a: MailActor): Promise<EffectiveMailPolicy> {
    const [p, entitled, platform] = await Promise.all([this.policy(a.tenantId), this.personalEntitled(a.tenantId), this.platform()]);
    const o = a.level === "super" ? null : this.override(p, a.id);
    const mode = effectiveEmailMode({ level: a.level, policyMode: a.level === "executive" ? p.executiveMode : p.managerMode, override: o, personalAllowedByPlatform: entitled });
    const wsO = a.workspaceId ? ((p.workspaceOverrides ?? {}) as Record<string, { suspended?: boolean }>)[a.workspaceId] : undefined;
    let suspended: string | null = null;
    if (p.suspended && (!p.suspendedUntil || p.suspendedUntil > new Date())) suspended = p.suspendReason || "Your organisation has paused e-mail sending";
    else if (o?.suspended) suspended = "Your Super Workspace administrator has paused e-mail sending for you";
    else if (wsO?.suspended) suspended = "Your Super Workspace administrator has paused e-mail sending for this workspace";
    const daily = platform.maxDailyPerTenant > 0 ? (p.dailyLimit > 0 ? Math.min(p.dailyLimit, platform.maxDailyPerTenant) : platform.maxDailyPerTenant) : p.dailyLimit;
    return {
      level: a.level, mode, personalEntitled: entitled,
      canConfigurePersonal: a.level !== "super" && mode !== "ORG_ONLY",
      canEditPersonal: a.level !== "super" && mode !== "ORG_ONLY" && (a.level === "executive" ? p.executiveCanEdit : p.managerCanEdit),
      canDeletePersonal: a.level !== "super" && mode !== "ORG_ONLY" && (a.level === "executive" ? p.executiveCanDelete : p.managerCanDelete),
      showOrgDetails: a.level === "super" || p.showOrgDetails,
      features: emailFeatures(p.features, a.level),
      suspended,
      limits: {
        daily, monthly: p.monthlyLimit, perUserDaily: o?.dailyLimit ?? p.perUserDailyLimit, perWorkspaceDaily: (wsO as { dailyLimit?: number } | undefined)?.dailyLimit ?? p.perWorkspaceDailyLimit,
        perMinute: p.perMinuteLimit, maxRecipients: p.maxRecipients, maxAttachmentMb: Math.min(p.maxAttachmentMb, platform.maxAttachmentMb), maxScheduled: p.maxScheduled,
      },
    };
  }
}
