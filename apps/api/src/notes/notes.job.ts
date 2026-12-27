import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { nextReminder, noteTitle, type NoteRepeat } from "@sampbidx/core";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { NotifyService } from "../notifications/notify.service";

/** Sends reminders and review dates of notes as notifications. Each one is claimed first, so that it is never sent twice. */
@Injectable()
export class NotesJob implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Notes"); private timer: NodeJS.Timeout | null = null; private busy = false;
  constructor(private prisma: PrismaService, private notify: NotifyService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { if (this.busy) return; this.busy = true; this.tick().catch((e) => this.log.warn(String(e))).finally(() => { this.busy = false; }); }, 30_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async tick(now = new Date()) {
    const closed = await closedTenantIds(this.prisma, "quick_notes");
    // Reminders of people and organisations that are closed now wait until they are back.
    const user = { status: "ACTIVE" as const, OR: [{ tenantId: null }, { tenantId: { notIn: closed } }] }; const note = { id: true, title: true, text: true, userId: true, tenantId: true } as const;
    const due = await this.prisma.noteReminder.findMany({ where: { nextAt: { lte: now }, user, note: { deletedAt: null } }, orderBy: { nextAt: "asc" }, take: 200, include: { note: { select: { ...note, shares: { select: { userId: true } } } }, user: { select: { tenantId: true } } } });
    for (const r of due) {
      const nextAt = nextReminder(r.at, r.repeat as NoteRepeat, r.timeZone, now);
      if (!(await this.prisma.noteReminder.updateMany({ where: { id: r.id, nextAt: r.nextAt }, data: { nextAt, lastAt: now } })).count) continue;
      if (r.note.userId === r.userId || (r.note.tenantId === r.user.tenantId && r.note.shares.some((s) => s.userId === r.userId))) await this.send(r.userId, `note.${r.kind}`, r.note);
    }
    const review = await this.prisma.quickNote.findMany({ where: { reviewAt: { lte: now }, reviewSentAt: null, deletedAt: null, archivedAt: null, user }, take: 200, select: { ...note, reviewAt: true, reviewKind: true } });
    for (const n of review) if ((await this.prisma.quickNote.updateMany({ where: { id: n.id, reviewSentAt: null, reviewAt: n.reviewAt }, data: { reviewSentAt: now } })).count) await this.send(n.userId, n.reviewKind === "EXPIRY" ? "note.expired" : "note.review", n);
  }
  private send(userId: string, type: string, n: { id: string; title: string; text: string; tenantId: string | null }) { return this.notify.send([userId], { category: "notes", type, params: { title: noteTitle(n.text, n.title) || "Note" }, link: `/notes/${n.id}`, tenantId: n.tenantId }); }
}
