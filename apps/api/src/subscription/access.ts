import { Injectable } from "@nestjs/common";
import type { SubscriptionState } from "@prisma/client";
import { subscriptionEnd, subscriptionRules, subscriptionView, type SubscriptionRules, type SubscriptionView } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";

export interface SubscriptionTenant { id: string; status: string; validUntil: Date | null; trialEndsAt: Date | null }

/** Works out from the server clock whether an organisation is open, in its grace period or locked. Read-only. */
@Injectable()
export class SubscriptionAccess {
  constructor(private prisma: PrismaService) {}

  async platformRules(): Promise<unknown> {
    const s = await this.prisma.systemState.findUnique({ where: { id: 1 }, select: { settings: true } });
    return (s?.settings as { subscription?: unknown } | null)?.subscription;
  }

  compute(t: SubscriptionTenant, state: SubscriptionState | null, platform: unknown, now = new Date()): { rules: SubscriptionRules; view: SubscriptionView } {
    const rules = subscriptionRules(platform, state?.overrides);
    const endsAt = subscriptionEnd(t);
    // A lock date set by hand belongs to one period only.
    const lockAt = endsAt && state?.endsAt?.getTime() === endsAt.getTime() ? state.lockAt : null;
    return { rules, view: subscriptionView({ endsAt, now, rules, lockAt }) };
  }

  async read(t: SubscriptionTenant, now = new Date()) {
    const [state, platform] = await Promise.all([this.prisma.subscriptionState.findUnique({ where: { tenantId: t.id } }), this.platformRules()]);
    return { state, platform, ...this.compute(t, state, platform, now) };
  }

  /** Null while the organisation may work. Costs nothing before the end date. */
  async locked(t: SubscriptionTenant, now = new Date()) {
    const end = subscriptionEnd(t);
    if (!end || end > now) return null;
    const r = await this.read(t, now);
    return r.view.phase === "LOCKED" ? r.rules : null;
  }
}
