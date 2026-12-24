import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { can, type AuthUser } from "../common/context";
import { teamAdmins } from "../common/organisation";
import { workspaceScope } from "../common/scope";
import { PeersService, type Colleague } from "../chat/peers.service";
import { IntegrationError, IntegrationsService } from "./integrations.service";

export type ChatTarget = { kind: "person" | "team"; id: string } | { kind: "admins" | "organisation" };
type Entity = { type: string; id: string };
/** SAMPCONNECT takes at most this many people in one call. */
const PER_CALL = 100;

/** People who can take part: they have used their invitation and may open SAMPCONNECT chats. */
const takesPart = (p: Colleague) => p.activated && can(p, "sampconnect", "edit");

/**
 * The SAMPCONNECT chats between the people of one organisation, by role: one-to-one, one per team, one for
 * Super Admins and Admins, and one for everybody. Who reaches whom follows the Team Chat rules.
 */
@Injectable()
export class ChatDirectoryService {
  constructor(private prisma: PrismaService, private svc: IntegrationsService, private peers: PeersService) {}

  /** Teams whose chat this person may open: all for Super Admins, those they look after for Admins, their own for Members. */
  private async teams(u: AuthUser) {
    const scope = await workspaceScope(this.prisma, u);
    return this.prisma.workspace.findMany({ where: { tenantId: u.tenantId as string, archivedAt: null, ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  }

  private async teamPeople(tenantId: string, teamId: string, all: Colleague[]) {
    const admins = new Set(await teamAdmins(this.prisma, tenantId, teamId));
    return all.filter((p) => takesPart(p) && (p.workspaceId === teamId || admins.has(p.id)));
  }

  async list(u: AuthUser) {
    const tenantId = u.tenantId as string;
    const [c, tenant, all, teams] = await Promise.all([
      this.svc.conn(tenantId, "sampconnect"),
      this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, primaryAdminId: true } }),
      this.peers.colleagues(tenantId), this.teams(u),
    ]);
    const people = await this.peers.reachable(u, all);
    const links = new Map((await this.prisma.integrationUserLink.findMany({ where: { tenantId, provider: "sampconnect", userId: { in: [u.id, ...people.map((p) => p.id)] } } })).map((l) => [l.userId, l.status]));
    const names = new Map((await this.prisma.workspace.findMany({ where: { tenantId }, select: { id: true, name: true } })).map((w) => [w.id, w.name]));
    const everyone = all.filter(takesPart);
    return {
      connected: !!c?.baseUrl && c.enabled && c.status === "CONNECTED",
      /** Group chats also need the confirmation that new record channels are private. */
      groupsReady: this.svc.chatReady(c),
      canOpen: can(u, "sampconnect", "edit"),
      myAccount: links.get(u.id) ?? "NOT_CHECKED",
      people: people.map((p) => ({
        id: p.id, name: p.name, title: p.title, role: p.role, primary: p.id === tenant.primaryAdminId, team: p.workspaceId ? names.get(p.workspaceId) ?? null : null,
        account: !p.activated ? "NOT_ACTIVATED" : !can(p, "sampconnect", "edit") ? "NO_ACCESS" : links.get(p.id) ?? "NOT_CHECKED",
      })),
      groups: [
        { kind: "organisation", id: null, name: tenant.name, people: everyone.length },
        ...(u.level === "member" ? [] : [{ kind: "admins", id: null, name: tenant.name, people: everyone.filter((p) => p.role !== "MEMBER").length }]),
        ...(await Promise.all(teams.map(async (t) => ({ kind: "team", id: t.id, name: t.name, people: (await this.teamPeople(tenantId, t.id, all)).length })))),
      ],
    };
  }

  /** Returns a one-time address that signs in only the person who clicked. It is never logged or stored. */
  async open(u: AuthUser, target: ChatTarget): Promise<{ entity: Entity; url: string }> {
    const tenantId = u.tenantId as string;
    const c = await this.svc.conn(tenantId, "sampconnect");
    this.svc.requireConnected(c);
    const all = await this.peers.colleagues(tenantId);
    const me = all.find((p) => p.id === u.id);
    if (!me) throw new ForbiddenException("Your account is not active");

    if (target.kind === "person") {
      const other = (await this.peers.reachable(u, all)).find((p) => p.id === target.id);
      if (!other) throw new NotFoundException("Person not found");
      if (!takesPart(other)) throw new BadRequestException(other.activated ? `${other.name} has no access to SAMPCONNECT chats. An administrator can give it under People.` : `${other.name} has not activated their account yet`);
      await this.linkMe(c, me);
      const account = await this.svc.sampconnectLinkUser(c, other);
      if (!account) throw new BadRequestException(`${other.name} has no active SAMPCONNECT account with the same email. Ask its administrator to invite them.`);
      const entity = { type: "User", id: other.id };
      return { entity, ...(await this.svc.sampconnectLaunch(c, me.id, await this.direct(c, me, account), entity)) };
    }

    if (!this.svc.chatReady(c)) throw new BadRequestException("A Super Admin must first confirm in the SAMPCONNECT settings that new record channels are private");
    const { id, title, people, entity } = await this.group(u, target, all);
    await this.linkMe(c, me);
    // Opening adds everybody to the chat, so only a Super Admin decides that the organisation has one
    if (target.kind === "organisation" && u.level !== "super" && !(await this.exists(c, target.kind, id))) throw new BadRequestException("The organisation chat has not been started yet. A Super Admin starts it by opening it once.");
    const members = [me, ...people.filter((p) => p.id !== me.id)];
    let conversationId = "";
    for (let i = 0; i < members.length; i += PER_CALL) {
      const r = (await this.svc.connectCall(c, "openRecord", {
        body: {
          record: { type: target.kind, id, title: title.slice(0, 160), ...(process.env.WEB_ORIGIN ? { url: `${process.env.WEB_ORIGIN}/app/chat-directory` } : {}) },
          members: members.slice(i, i + PER_CALL).map((x) => ({ externalUserId: x.id, email: x.email, name: x.name.slice(0, 120) })),
          topic: "Opened from the SampBidX chat directory",
        },
        action: "open_chat", entity, retryable: false,
      })) as { conversationId?: string | null } | null;
      conversationId = r?.conversationId ?? "";
      if (!conversationId) throw new BadRequestException("SAMPCONNECT did not open this chat");
    }
    return { entity, ...(await this.svc.sampconnectLaunch(c, me.id, conversationId, entity)) };
  }

  private async linkMe(c: Parameters<IntegrationsService["sampconnectLinkUser"]>[0], me: Colleague) {
    if (!(await this.svc.sampconnectLinkUser(c, me))) throw new BadRequestException(`SAMPCONNECT has no active account for ${me.email}. Ask its administrator to invite you, then try again.`);
  }

  /** The people and name of a group chat, only if this person belongs to it. */
  private async group(u: AuthUser, target: Exclude<ChatTarget, { kind: "person" }>, all: Colleague[]): Promise<{ id: string; title: string; people: Colleague[]; entity: Entity }> {
    const tenantId = u.tenantId as string;
    if (target.kind === "team") {
      const team = (await this.teams(u)).find((t) => t.id === (target as { id: string }).id);
      if (!team) throw new NotFoundException("Team not found");
      return { id: team.id, title: `Team ${team.name}`, people: await this.teamPeople(tenantId, team.id, all), entity: { type: "Workspace", id: team.id } };
    }
    if (target.kind === "admins" && u.level === "member") throw new ForbiddenException("This chat is for Super Admins and Admins");
    const { name } = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } });
    const everyone = all.filter(takesPart), entity = { type: "Tenant", id: tenantId };
    return target.kind === "admins"
      ? { id: tenantId, title: `${name} Super Admins and Admins`, people: everyone.filter((p) => p.role !== "MEMBER"), entity }
      : { id: tenantId, title: `${name} everyone`, people: everyone, entity };
  }

  private async exists(c: Parameters<IntegrationsService["sampconnectLinkUser"]>[0], type: string, id: string) {
    try {
      const r = (await this.svc.connectCall(c, "findRecord", { params: { type, id }, action: "find_chat", log: false, expect: [404], retryable: false })) as { conversationId?: string | null } | null;
      return !!r?.conversationId;
    } catch (e) {
      if (e instanceof IntegrationError && e.httpStatus === 404) return false;
      throw e;
    }
  }

  /**
   * SAMPCONNECT's own one-to-one chat between two people. Only one of the two can open it there, so SampBidX signs in
   * for a moment as the person who clicked, through the session SAMPCONNECT offers for its chat widget, and ends that
   * session at once. The session never leaves this method.
   */
  private async direct(c: Parameters<IntegrationsService["sampconnectLinkUser"]>[0], me: Colleague, account: string): Promise<string> {
    const s = (await this.svc.connectCall(c, "personSession", { body: { user: { externalUserId: me.id, email: me.email }, deviceName: "SampBidX chat directory" }, action: "direct_chat", log: false, retryable: false })) as { accessToken?: string } | null;
    const bearer = s?.accessToken;
    if (!bearer) throw new BadRequestException("SAMPCONNECT did not sign you in");
    try {
      // A refusal here is about this person's rights in SAMPCONNECT, not about the connection
      const chat = (await this.svc.call(c, "openDirect", { bearer, body: { kind: "dm", memberIds: [account] }, action: "direct_chat", log: false, expect: [400, 403, 404], retryable: false })) as { conversationId?: string } | null;
      if (!chat?.conversationId) throw new BadRequestException("SAMPCONNECT did not open this chat");
      return chat.conversationId;
    } finally {
      await this.svc.call(c, "endSession", { bearer, action: "end_session", log: false, retryable: false }).catch(() => undefined);
    }
  }
}
