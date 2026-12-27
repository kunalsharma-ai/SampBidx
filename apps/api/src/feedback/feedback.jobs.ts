import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { FEEDBACK_DONE, statusKeys } from "@sampbidx/core";
import { backgroundJobs } from "../common/jobs";
import { closedTenantIds } from "../common/organisation";
import { AuditService } from "../common/audit.service";
import { PrismaService } from "../common/prisma.service";
import { FeedbackService } from "./feedback.service";
import { FeedbackSettingsService } from "./settings.service";

const EVERY = 6 * 3600_000;
const ago = (months: number) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() - months); return d; };

/** Keeps the promise of the retention settings: finished submissions and old files go after the time the Console chose. Off until then. */
@Injectable()
export class FeedbackJobs implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Feedback"); private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private settings: FeedbackSettingsService, private svc: FeedbackService, private audit: AuditService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { this.run().catch((e) => this.log.warn(String(e))); }, EVERY); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async run() {
    const { retention } = await this.settings.config(), x = await this.settings.config(); const closed = await closedTenantIds(this.prisma, "feedback"), done = statusKeys(x, FEEDBACK_DONE); const out = { submissions: 0, files: 0, unused: 0 };
    if (retention.months) { const old = await this.prisma.feedback.findMany({ where: { tenantId: { notIn: closed }, status: { in: done }, updatedAt: { lt: ago(retention.months) } }, select: { id: true }, take: 1000 }); out.submissions = await this.svc.erase(old.map((f) => f.id)); }
    if (retention.filesMonths) {
      const old = await this.prisma.feedback.findMany({ where: { tenantId: { notIn: closed }, status: { in: done }, updatedAt: { lt: ago(retention.filesMonths) }, OR: [{ attachmentIds: { isEmpty: false } }, { recordingId: { not: null } }, { entries: { some: { attachmentIds: { isEmpty: false } } } }] }, include: { entries: { select: { id: true, attachmentIds: true } } }, take: 500 });
      for (const f of old) {
        const files = [...f.attachmentIds, ...(f.recordingId ? [f.recordingId] : []), ...f.entries.flatMap((e) => e.attachmentIds)];
        await this.prisma.$transaction([this.prisma.attachment.deleteMany({ where: { id: { in: files }, scope: "feedback" } }), this.prisma.feedbackEntry.updateMany({ where: { feedbackId: f.id }, data: { attachmentIds: [] } }), this.prisma.feedback.update({ where: { id: f.id }, data: { attachmentIds: [], recordingId: null } }), this.prisma.feedbackEntry.create({ data: { feedbackId: f.id, kind: "FILES_DELETED", side: "SYSTEM", details: { count: files.length, months: retention.filesMonths } } })]); out.files += files.length;
      }
    }
    // Uploaded, but never sent
    out.unused = await this.prisma.$executeRaw`DELETE FROM "Attachment" a WHERE a.scope = 'feedback' AND a."createdAt" < now() - interval '1 day' AND NOT EXISTS (SELECT 1 FROM "Feedback" f WHERE a.id = ANY (f."attachmentIds") OR f."recordingId" = a.id) AND NOT EXISTS (SELECT 1 FROM "FeedbackEntry" e WHERE a.id = ANY (e."attachmentIds"))`;
    if (out.submissions || out.files) await this.audit.log(null, "feedback.retention", { tenantId: null, entityType: "feedback", details: out }); return out;
  }
}
