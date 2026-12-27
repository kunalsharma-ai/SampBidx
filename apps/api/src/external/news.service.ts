import { Injectable, Logger } from "@nestjs/common";
import { extEffective, type ExtSide } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { teamAdmins } from "../common/organisation";
import { NotifyService, type NotifyInput } from "../notifications/notify.service";
import { SystemMailer } from "../auth/mailer";
import { brandOf } from "../smtp/frame";
import { workspaceUrl } from "./context";

export interface ExtNews { kind: string; text: string; path?: string; /** Only people who can do this see it */ needs?: string; except?: string }

/** News in both directions: to the people of a workspace, and to the people inside who look after it. */
@Injectable()
export class ExternalNews {
  private log = new Logger("ExternalNews");
  constructor(private prisma: PrismaService, private notify: NotifyService, private mailer: SystemMailer) {}

  /** The text never names a price: it also goes out by e-mail. */
  async tell(workspaceId: string, n: ExtNews) {
    const w = await this.prisma.externalWorkspace.findUniqueOrThrow({ where: { id: workspaceId }, include: { tenant: true, users: { where: { status: "ACTIVE" } } } });
    if (w.status !== "ACTIVE") return;
    const people = w.users.filter((u) => u.id !== n.except && (!n.needs || extEffective(w.side as ExtSide, w.modules, u.permissions).includes(n.needs)));
    if (!people.length) return;
    await this.prisma.externalNotice.createMany({ data: people.map((u) => ({ userId: u.id, kind: n.kind, text: n.text.slice(0, 500), path: n.path })) });
    for (const u of people) if (u.emailNews && u.activatedAt) await this.mailer.sendTemplate("EXT_NEWS", u.email, { user_name: u.name, company_name: brandOf(w.tenant).brand, workspace_name: w.name, message: n.text, link: workspaceUrl(w, n.path ?? "") }, { tenantId: w.tenantId, queue: true }).catch((e) => this.log.warn(String(e)));
  }

  /** The people who answer for a workspace: its manager and the Super Admins, and for a bid its owner and the Admins of the team. */
  async inside(w: { tenantId: string; managerId: string | null }, about?: { ownerId?: string | null; workspaceId?: string | null }) {
    return [...new Set([w.managerId, about?.ownerId, ...(await this.notify.superAdmins(w.tenantId)), ...(await teamAdmins(this.prisma, w.tenantId, about?.workspaceId))].filter((x): x is string => !!x))];
  }
  async tellInside(ids: string[], n: NotifyInput) { await this.notify.send(ids, n); }
}
