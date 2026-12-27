import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { NotifyService } from "../notifications/notify.service";
import { teamAdmins } from "../common/organisation";
import { hubSettings, newsRule, type NewsKind } from "./settings";

export const hubSettingsOf = async (db: Pick<PrismaService, "tenant">, tenantId: string) => hubSettings((await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } })).settings);

/** Messages of the hub, to whom the organisation chose in Rules & settings. */
@Injectable()
export class PerformanceNews {
  constructor(private prisma: PrismaService, private notify: NotifyService) {}
  async nameOf(ownerId: string | null) { return ownerId ? (await this.prisma.relationshipOwner.findUnique({ where: { id: ownerId }, select: { name: true } }))?.name ?? "Unknown" : null; }
  /** Something to look after that belongs to nobody yet. The person themselves cannot be told. */
  async care(tenantId: string, kind: NewsKind, message: string, link: string) {
    const rule = newsRule(await hubSettingsOf(this.prisma, tenantId), kind); if (!rule.on || !rule.to.some((x) => x !== "OWNER")) return;
    await this.notify.send(await this.notify.superAdmins(tenantId), { category: "performance", type: "performance.message", link, tenantId, params: { kind, message } });
  }
  /** `{name}` in the text becomes "you" for the person themselves and the name for everybody else. */
  async tell(tenantId: string, kind: NewsKind, ownerIds: string[], text: string, o: { link?: string; except?: string; teamId?: string | null; verb?: Record<string, string> } = {}) {
    const rule = newsRule(await hubSettingsOf(this.prisma, tenantId), kind); if (!rule.on || !rule.to.length) return;
    const people = await this.prisma.relationshipOwner.findMany({ where: { tenantId, id: { in: ownerIds } }, select: { name: true, userId: true, teamIds: true } }); if (!people.length) return;
    const own = new Set(people.map((p) => p.userId).filter(Boolean) as string[]); const others = new Set<string>();
    if (rule.to.includes("SUPER")) for (const id of await this.notify.superAdmins(tenantId)) others.add(id);
    if (rule.to.includes("MANAGERS")) for (const t of new Set([o.teamId ?? null, ...people.flatMap((p) => p.teamIds)])) if (t) for (const id of await teamAdmins(this.prisma, tenantId, t)) others.add(id);
    for (const id of own) others.delete(id); if (o.except) { others.delete(o.except); own.delete(o.except); }
    const say = (n: string) => text.replace(/\{name\}/g, n); const base = { category: "performance", type: "performance.message", link: o.link ?? "/performance", tenantId } as const;
    if (rule.to.includes("OWNER")) for (const id of own) await this.notify.send([id], { ...base, params: { kind, message: say("you").replace(/^you /, "You ").replace(/\byou has\b/gi, "You have").replace(/\byou is\b/gi, "You are") } });
    if (others.size) await this.notify.send([...others], { ...base, params: { kind, message: say(people.map((p) => p.name).join(", ")) } });
  }
}
