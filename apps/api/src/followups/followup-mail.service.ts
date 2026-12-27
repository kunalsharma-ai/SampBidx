import { Injectable } from "@nestjs/common";
import { FOLLOW_UP_TEMPLATES, defaultMailTemplate, namesPrice, renderMailTemplate } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { MailDataService } from "../design/mail-data";
import { SmtpService } from "../smtp/smtp.service";
import type { PlanStep } from "./plans.service";

/** Turns a follow-up template and the records of a bid into the mail that would go out now. */
@Injectable()
export class FollowUpMailService {
  constructor(private prisma: PrismaService, private data: MailDataService, private smtp: SmtpService) {}

  /** A company template by id, a built-in one as the company changed it, or the original. Switched off ones fall back to the first follow-up. */
  async template(tenantId: string, ref: string | null | undefined): Promise<{ id: string | null; key: string | null; name: string; subject: string; html: string }> {
    const fallback = FOLLOW_UP_TEMPLATES.find((t) => t.key === "FU_POLITE_FIRST")!; const r = (ref ?? fallback.key).replace(/^default:/, "");
    const own = await this.prisma.mailTemplate.findFirst({ where: { tenantId, OR: [{ id: r }, { key: r, scope: "ORG" }] } });
    if (own?.active) return { id: own.id, key: own.key, name: own.name, subject: own.subject, html: own.html };
    const d = own ? undefined : defaultMailTemplate(r); const use = d ?? fallback;
    return { id: null, key: use.key, name: use.name, subject: use.subject, html: use.html };
  }

  async draft(tenantId: string, bidId: string, userId: string, step: PlanStep | undefined, done: number) {
    const t = await this.template(tenantId, step?.template); const { vars } = await this.data.all(tenantId, userId, { bidId });
    const r = renderMailTemplate(t.subject, t.html, { ...vars, follow_up_number: String(done + 1) });
    return { subject: r.subject.slice(0, 250), body: r.text, html: r.html, step: done, templateKey: t.key, templateId: t.id, missing: [...r.missing, ...r.unknown], pdf: namesPrice(t.subject, t.html) };
  }

  async signature(tenantId: string, userId: string) {
    return (await this.prisma.mailUserSettings.findUnique({ where: { userId } }))?.signatureHtml ?? (await this.smtp.resolve(tenantId, userId, { kind: "FOLLOW_UP" })).chain[0]?.signatureHtml ?? null;
  }
}
