import { Body, Controller, Get, MessageEvent, Param, Post, Query, Sse } from "@nestjs/common";
import { Observable } from "rxjs";
import { NOTIFICATION_CATEGORIES } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { EventsService } from "../realtime/events.service";
import { AllowWhenLocked, CurrentUser } from "../common/decorators";
import { PresenceService } from "../people/presence.service";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";

/** The bell: every signed-in user (all four levels) has their own notifications. */
@AllowWhenLocked()
@Controller()
export class NotificationsController {
  constructor(private prisma: PrismaService, private events: EventsService, private presence: PresenceService) {}

  /** Server-sent events: notifications, chat messages, typing and support updates for this user. */
  @Sse("events")
  stream(@CurrentUser() u: AuthUser): Observable<MessageEvent> {
    return this.events.stream(u.id, () => {}, () => {}, () => this.presence.follows(u)) as Observable<MessageEvent>;
  }

  @Get("notifications")
  async list(@CurrentUser() u: AuthUser, @Query("unread") unread?: string, @Query("category") category?: string, @Query("before") before?: string, @Query("take") take?: string) {
    if (!u.isPlatform && (!u.access.notifications || u.access.notifications.level === "none")) return { items: [], unread: 0, disabled: true };
    const where = {
      userId: u.id,
      ...(unread === "1" ? { readAt: null } : {}),
      ...(category && (NOTIFICATION_CATEGORIES as readonly string[]).includes(category) ? { category } : {}),
      ...(before ? { createdAt: { lt: new Date(before) } } : {}),
    };
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: Math.min(100, Number(take) || 30) }),
      this.prisma.notification.count({ where: { userId: u.id, readAt: null } }),
    ]);
    return { items, unread: unreadCount };
  }

  @Get("notifications/unread-count")
  async count(@CurrentUser() u: AuthUser) {
    return { unread: await this.prisma.notification.count({ where: { userId: u.id, readAt: null } }) };
  }

  @Post("notifications/:id/read")
  async read(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.prisma.notification.updateMany({ where: { id, userId: u.id, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }

  @Post("notifications/read")
  async readMany(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ ids: z.array(z.string()).max(500).optional(), all: z.boolean().optional() }), body ?? {});
    const r = await this.prisma.notification.updateMany({ where: { userId: u.id, readAt: null, ...(b.all ? {} : { id: { in: b.ids ?? [] } }) }, data: { readAt: new Date() } });
    return { updated: r.count };
  }
}
