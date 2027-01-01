import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import type { SiteEnquiry } from "@prisma/client";
import { ENQUIRY_FILES, ENQUIRY_KINDS, countryName, escapeHtml, mailLayout } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { keyedHash } from "../common/crypto";
import { FilesService, type UploadInput } from "../files/files.service";
import { NotifyService } from "../notifications/notify.service";
import { SmtpService } from "../smtp/smtp.service";
import { checkHuman } from "../auth/human-check";
import { SiteService } from "./site.service";

export interface EnquiryInput { kind: "SUPPORT" | "DEMO" | "SALES"; name: string; email: string; company: string; phone: string; subject: string; message: string; page: string; country: string; industry: string; wishDate: string; wishTime: string; timeZone: string; landing: string; source: string; files: UploadInput[]; website: string; took: number; captcha?: string }
const HOUR = 60 * 60_000;
export const enquiryRef = (n: number) => `W-${String(n).padStart(4, "0")}`;
/** "2027-02-03, 09:00 to 11:00 (Europe/Berlin)" */
export const wish = (e: { wishDate: string; wishTime: string; timeZone: string }) => [e.wishDate, e.wishTime].filter(Boolean).join(", ") + (e.wishTime && e.timeZone ? ` (${e.timeZone})` : "");
const one = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();
const bad = (path: string, message: string) => new BadRequestException({ message, fields: [{ path, message }] });

/** The first bytes have to match the name, so a program cannot arrive as a picture. */
export function looksRight(name: string, b: Buffer): boolean {
  const ext = name.toLowerCase().split(".").pop() ?? "", at = (s: string, i = 0) => b.subarray(i, i + s.length).toString("latin1") === s;
  if (ext === "pdf") return at("%PDF");
  if (ext === "png") return at("\x89PNG");
  if (ext === "jpg" || ext === "jpeg") return at("\xff\xd8\xff");
  if (ext === "gif") return at("GIF8");
  if (ext === "webp") return at("RIFF") && at("WEBP", 8);
  if (ext === "docx" || ext === "xlsx" || ext === "pptx") return at("PK");
  if (ext === "doc" || ext === "xls" || ext === "ppt") return at("\xd0\xcf\x11\xe0");
  return !b.subarray(0, 4096).includes(0); // csv and txt are plain text
}

/** Questions from the website: checked, stored, and sent to the support address through the platform's own mail server. */
@Injectable()
export class EnquiryService {
  private log = new Logger("Website");
  constructor(private prisma: PrismaService, private site: SiteService, private files: FilesService, private smtp: SmtpService, private notify: NotifyService) {}

  async receive(b: EnquiryInput, ip: string | undefined) {
    const { forms, support } = await this.site.settings();
    if (forms[b.kind.toLowerCase()] !== true) throw new BadRequestException("This form is closed at the moment");
    const answer = { ok: true as const, message: String(forms.thanks), answerTime: String(support.answerTime ?? "") };
    // A field that people cannot see. Programs fill it in; they get the same answer and nothing is stored.
    if (b.website) return { ...answer, ref: null };
    if (b.took < 2000) throw new BadRequestException("That was very quick. Please check your message and send it again.");
    const visitor = keyedHash(`site:${ip ?? "?"}`);
    rateLimit(`site-enquiry:${visitor}`, 5, HOUR, "You have sent several messages already. Please wait an hour before you send another one.");
    rateLimit(`site-enquiry-mail:${b.email}`, 5, HOUR, "Several messages came from this e-mail address already. Please wait an hour.");
    rateLimit("site-enquiry-all", 200, HOUR, "We are receiving many messages at the moment. Please try again later.");
    await checkHuman(b.captcha);
    const files = this.checkFiles(forms.files === true ? b.files : []);
    // Nothing is thrown away: what looks like advertising waits in the Console without sending a mail.
    const links = (b.message.match(/https?:\/\/|www\./gi) ?? []).length, twin = await this.prisma.siteEnquiry.findFirst({ where: { message: b.message, email: b.email, createdAt: { gt: new Date(Date.now() - 24 * HOUR) } }, select: { number: true } });
    if (twin) return { ...answer, ref: enquiryRef(twin.number) };
    const spam = links > 6 || /\[url=|<a\s+href/i.test(b.message);
    const ids: string[] = [], demo = b.kind === "DEMO";
    for (const f of files) ids.push((await this.files.store({ id: "website", tenantId: null }, "site_enquiry", f, null)).id);
    const row = await this.prisma.siteEnquiry.create({ data: {
      kind: b.kind, name: one(b.name), email: b.email, company: demo || forms.company === true ? one(b.company) : "", phone: demo || forms.phone === true ? one(b.phone) : "",
      ...(demo ? { country: b.country, industry: b.industry, wishDate: b.wishDate, wishTime: b.wishTime, timeZone: one(b.timeZone) } : {}), landing: one(b.landing), source: one(b.source), subject: one(b.subject), message: b.message, page: b.page, attachmentIds: ids, visitor, status: spam ? "SPAM" : "NEW",
    } });
    // The visitor's answer does not depend on the mail server: the enquiry is safe, and the Console sees when the mail failed.
    if (!spam) await this.pass(row).catch((e) => this.log.warn(`Enquiry ${enquiryRef(row.number)}: ${String(e)}`));
    return { ...answer, ref: enquiryRef(row.number) };
  }

  private checkFiles(files: UploadInput[]) {
    if (files.length > ENQUIRY_FILES.count) throw bad("files", `Add at most ${ENQUIRY_FILES.count} files`);
    let total = 0;
    for (const f of files) {
      const b = Buffer.from(f.dataBase64, "base64"); total += b.length;
      if (!ENQUIRY_FILES.types.test(f.name)) throw bad("files", `${f.name}: this kind of file cannot be sent. Use PDF, pictures, Word, Excel, CSV or text.`);
      if (b.length > ENQUIRY_FILES.bytes) throw bad("files", `${f.name} is larger than 5 MB`);
      if (!looksRight(f.name, b)) throw bad("files", `${f.name} is damaged or is not the kind of file its name says`);
    }
    if (total > ENQUIRY_FILES.total) throw bad("files", "The files are larger than 8 MB together");
    return files;
  }

  async address(kind: string): Promise<string | null> {
    const { support } = await this.site.settings();
    const official = ((await this.prisma.systemState.findUnique({ where: { id: 1 } }))?.settings as { supportEmail?: string } | null)?.supportEmail;
    return (kind !== "SUPPORT" && String(support.salesEmail || "")) || String(support.email || "") || official?.trim() || null;
  }

  /** Tells the Console team in the application and by e-mail. Runs again when the Console presses "Send again". */
  async pass(e: SiteEnquiry, again = false) {
    const ref = enquiryRef(e.number), kind = ENQUIRY_KINDS.find(([k]) => k === e.kind)?.[1] ?? e.kind;
    if (!again) {
      const team = await this.prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE" }, select: { id: true } });
      await this.notify.send(team.map((u) => u.id), { category: "support_message", type: "site.enquiry", params: { ref, name: e.name, subject: e.subject }, link: "/console/website?tab=enquiries", tenantId: null, email: false }).catch(() => undefined);
    }
    const to = await this.address(e.kind);
    if (!to) return this.prisma.siteEnquiry.update({ where: { id: e.id }, data: { sentTo: null, mailProblem: "No support e-mail address is set" } });
    if (!(await this.smtp.canDeliverAccountMail(null))) return this.prisma.siteEnquiry.update({ where: { id: e.id }, data: { sentTo: to, mailProblem: "The platform has no mail server yet" } });
    const files = await this.files.meta(e.attachmentIds);
    const rows = [["Kind", kind], ["Name", e.name], ["E-mail", e.email], ["Company", e.company], ["Phone", e.phone], ["Country", e.country && countryName(e.country)], ["Industry", e.industry], ["Wished time", wish(e)], ["Sent from", e.page], ["Visit began on", e.landing], ["Came from", e.source], ["Files", files.map((f) => f.name).join(", ")]].filter(([, v]) => v);
    const subject = `[${ref}] ${kind}: ${e.subject}`;
    const html = `<table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:3px 16px 3px 0;color:#64748b">${escapeHtml(k)}</td><td style="padding:3px 0"><b>${escapeHtml(v)}</b></td></tr>`).join("")}</table><p style="margin-top:18px;white-space:pre-wrap">${escapeHtml(e.message).replace(/\n/g, "<br>")}</p><p style="margin-top:18px;color:#64748b">Reply to this e-mail to answer ${escapeHtml(e.name)} directly.</p>`;
    const r = await this.smtp.send(null, null, { to: [to], subject, text: `${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${e.message}`, html: mailLayout(html, { title: e.subject, footer: "Sent by the form on the SampBidx website." }) },
      { kind: "WEBSITE", platform: true, replyTo: e.email, attachmentIds: e.attachmentIds, automatic: true }, { deliver: "queue" });
    return this.prisma.siteEnquiry.update({ where: { id: e.id }, data: { sentTo: to, mailLogId: r.log.id, mailProblem: null } });
  }
}
