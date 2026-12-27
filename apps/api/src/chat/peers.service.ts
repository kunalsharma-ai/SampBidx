import { Injectable } from "@nestjs/common";
import type { OrgRole } from "@prisma/client";
import type { EffectiveFeature } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import type { AuthUser } from "../common/context";
import { teamAdmins } from "../common/organisation";
import { workspaceScope } from "../common/scope";

export interface ChatPolicy { memberCanMessageSuper: boolean; crossTeamMembers: boolean }
export const DEFAULT_CHAT_POLICY: ChatPolicy = { memberCanMessageSuper: true, crossTeamMembers: false };

export interface Colleague {
  id: string; name: string; email: string; title: string | null; role: OrgRole;
  /** Their team, unless it is archived. */
  workspaceId: string | null;
  /** False while an invitation has not been used. */
  activated: boolean;
  access: Record<string, EffectiveFeature>;
}

/** Who can talk to whom inside one organisation. The Chat directory follows these rules. */
@Injectable()
export class PeersService {
  constructor(private prisma: PrismaService, private catalog: CatalogService) {}

  async policy(tenantId: string): Promise<ChatPolicy> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    const p = (t.settings as { chatPolicy?: Partial<ChatPolicy> }).chatPolicy ?? {};
    return { memberCanMessageSuper: p.memberCanMessageSuper ?? DEFAULT_CHAT_POLICY.memberCanMessageSuper, crossTeamMembers: p.crossTeamMembers ?? DEFAULT_CHAT_POLICY.crossTeamMembers };
  }

  /** Every active person of the organisation with their own access. */
  async colleagues(tenantId: string): Promise<Colleague[]> {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
    const users = await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, include: { workspace: true }, orderBy: { name: "asc" } });
    const out: Colleague[] = [];
    for (const p of users) {
      out.push({
        id: p.id, name: p.name, email: p.email, title: p.title, role: p.role ?? "MEMBER", activated: !!p.activatedAt,
        workspaceId: p.workspace && !p.workspace.archivedAt ? p.workspaceId : null, access: await this.catalog.accessOf(tenant, p),
      });
    }
    return out;
  }

  /**
   * The people this person may message, whatever features those people have:
   * Super Admins reach everyone; Admins reach Super Admins, other Admins and the people they look after;
   * Members reach their own team, the Admins who look after it and (if a Super Admin allows) Super Admins and other teams.
   */
  async reachable(u: AuthUser, colleagues?: Colleague[]): Promise<Colleague[]> {
    const tenantId = u.tenantId as string;
    const pol = await this.policy(tenantId);
    const scope = u.level === "admin" ? await workspaceScope(this.prisma, u) : null;
    const myAdmins = new Set(u.level === "member" ? await teamAdmins(this.prisma, tenantId, u.workspaceId) : []);
    return (colleagues ?? await this.colleagues(tenantId)).filter((p) => {
      const team = p.workspaceId;
      if (p.id === u.id) return false;
      if (u.level === "super") return true;
      if (p.role === "SUPER_ADMIN") return u.level === "admin" || pol.memberCanMessageSuper;
      if (u.level === "admin") return p.role === "ADMIN" || scope === null || (!!team && scope.includes(team));
      return p.role === "ADMIN" ? myAdmins.has(p.id) || (!!team && team === u.workspaceId) : pol.crossTeamMembers || team === u.workspaceId;
    });
  }
}
