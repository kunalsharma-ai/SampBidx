import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { NOTE_CATEGORIES, NOTE_COLOURS, NOTE_FOLDER_ICONS, NOTE_FOLDERS_MAX, NOTE_LINKS, NOTE_REMINDERS, NOTE_REPEATS, NOTE_SORTS, NOTE_VIEWS, type NoteLinkKind } from "@sampbidx/core";
import { AllowWhenLocked, CurrentUser } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";
import { sendFile } from "../files/files.controller";
import { NotesService } from "./notes.service";

const keys = <T extends object>(o: T) => Object.keys(o) as [string & keyof T, ...(string & keyof T)[]];
const category = z.enum(keys(NOTE_CATEGORIES)), color = z.enum(NOTE_COLOURS), kind = z.enum(keys(NOTE_LINKS)), flag = z.enum(["true", "false"]).transform((v) => v === "true").optional(), when = z.coerce.date().optional();
const link = z.object({ kind, refId: z.string().min(1).max(100) });
const LIST = z.object({
  view: z.enum(keys(NOTE_VIEWS)).default("all"), q: z.string().max(200).optional(), folder: z.union([z.literal("none"), z.uuid()]).optional(), category: category.optional(), tag: z.string().max(60).optional(), priority: z.coerce.number().int().min(0).max(4).optional(), color: color.optional(),
  link: z.string().regex(/^(bid|client|vendor|project)(:[\w-]{1,100})?$/).optional(), pinned: flag, starred: flag, createdFrom: when, createdTo: when, modifiedFrom: when, modifiedTo: when, reminderFrom: when, reminderTo: when,
  sort: z.enum(keys(NOTE_SORTS)).default("modified"), page: z.coerce.number().int().min(1).max(10_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(40),
});
const SAVE = z.object({
  title: z.string().max(200).default(""), doc: z.unknown().optional(), /** Plain words instead of a document */ text: z.string().max(200_000).optional(),
  /** The version the page started from; 0 for a new note. */
  base: z.number().int().min(0),
  start: z.object({ folderId: z.uuid().nullish(), category: category.nullish(), color: color.nullish(), draft: z.boolean().optional(), links: z.array(link).max(5).optional() }).optional(),
}).refine((b) => b.doc !== undefined || b.text !== undefined, "Send the content of the note");
const PATCH = z.object({
  title: z.string().max(200), pinned: z.boolean(), starred: z.boolean(), favourite: z.boolean(), draft: z.boolean(), archived: z.boolean(), deleted: z.boolean(), folderId: z.uuid().nullable(), category: category.nullable(), tags: z.array(z.string().max(60)).max(40), addTags: z.array(z.string().max(60)).max(40),
  color: color.nullable(), priority: z.number().int().min(0).max(4), reviewAt: z.coerce.date().nullable(), reviewKind: z.enum(["REVIEW", "EXPIRY"]),
}).partial();
const FOLDER = z.object({ name: z.string().trim().min(1, "Give the folder a name").max(60), icon: z.enum(NOTE_FOLDER_ICONS).default("folder"), color: color.default("yellow") });
const zone = z.string().max(60).refine((v) => { try { new Intl.DateTimeFormat("en", { timeZone: v }); return true; } catch { return false; } }, "Unknown time zone");
const REMIND = z.object({ kind: z.enum(keys(NOTE_REMINDERS)).default("reminder"), repeat: z.enum(keys(NOTE_REPEATS)).default("none"), at: z.coerce.date(), timeZone: zone }).refine((r) => +r.at > Date.now() - 60_000 && +r.at < Date.now() + 20 * 366 * 86400_000, { message: "Choose a time in the future", path: ["at"] });
const ids = z.array(z.uuid()).min(1).max(200);

/** My Notes and Quick Notes. All rules about who may open a note are in NotesService. No log entry contains anything a person wrote. */
@AllowWhenLocked()
@Controller("notes")
export class QuickNotesController {
  constructor(private prisma: PrismaService, private notes: NotesService) {}

  @Get() list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) { return this.notes.list(u, parse(LIST, Object.fromEntries(Object.entries(q).filter(([, v]) => v !== "")))); }
  @Get("overview") overview(@CurrentUser() u: AuthUser) { return this.notes.overview(u); }
  @Get("people") people(@CurrentUser() u: AuthUser, @Query("q") q?: string) { return this.notes.people(u, String(q ?? "").slice(0, 100)); }
  @Get("records") records(@CurrentUser() u: AuthUser, @Query("kind") k?: string, @Query("q") q?: string) { return this.notes.records(u, parse(kind, k) as NoteLinkKind, { q: String(q ?? "").slice(0, 100) }); }
  @Get("reminders") reminders(@CurrentUser() u: AuthUser) { return this.notes.reminders(u); }
  @Put("reminders/:reminderId") setReminder(@CurrentUser() u: AuthUser, @Param("reminderId") id: string, @Body() b: unknown) { return this.notes.setReminder(u, id, parse(REMIND, b)); }
  @Delete("reminders/:reminderId") endReminder(@CurrentUser() u: AuthUser, @Param("reminderId") id: string) { return this.notes.setReminder(u, id, null); }
  @Put("order") order(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = parse(z.object({ id: z.uuid(), after: z.uuid().nullable().default(null), before: z.uuid().nullable().default(null) }), body); return this.notes.order(u, b.id, b.after, b.before); }
  @HttpCode(200) @Post("bulk") bulk(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = parse(z.object({ ids, patch: PATCH.omit({ title: true }) }), body); return this.notes.change(u, [...new Set(b.ids)], b.patch); }
  /** Deletes for good, from the recycle bin only: the named notes, or all of it. */
  @HttpCode(200) @Post("purge") purge(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = parse(z.union([z.object({ ids }), z.object({ all: z.literal(true) })]), body); return this.notes.purge(u, "ids" in b ? b.ids : null); }

  @Post("folders")
  async addFolder(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(FOLDER, body); const n = await this.prisma.noteFolder.count({ where: { userId: u.id } }); if (n >= NOTE_FOLDERS_MAX) throw new BadRequestException(`You can have ${NOTE_FOLDERS_MAX} folders`);
    return this.prisma.noteFolder.create({ data: { ...b, userId: u.id, position: n }, select: { id: true, name: true, icon: true, color: true } });
  }
  @Put("folders/order")
  async orderFolders(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const list = parse(z.object({ ids: z.array(z.uuid()).max(NOTE_FOLDERS_MAX) }), body).ids;
    await this.prisma.$transaction(list.map((id, position) => this.prisma.noteFolder.updateMany({ where: { id, userId: u.id }, data: { position } }))); return { ok: true };
  }
  @Put("folders/:folderId")
  async setFolder(@CurrentUser() u: AuthUser, @Param("folderId") id: string, @Body() body: unknown) {
    if (!(await this.prisma.noteFolder.updateMany({ where: { id, userId: u.id }, data: parse(FOLDER, body) })).count) throw new NotFoundException("This folder does not exist"); return { ok: true };
  }
  /** Its notes stay and belong to no folder. */
  @Delete("folders/:folderId")
  async removeFolder(@CurrentUser() u: AuthUser, @Param("folderId") id: string) { return { deleted: (await this.prisma.noteFolder.deleteMany({ where: { id, userId: u.id } })).count }; }

  @Get(":id") one(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.notes.get(u, id); }
  @Put(":id") save(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { parse(z.uuid(), id); return this.notes.save(u, id, parse(SAVE, b)); }
  @Patch(":id") async change(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { await this.notes.change(u, [id], parse(PATCH, b)); return this.notes.get(u, id); }
  /** Into the recycle bin. */
  @Delete(":id") async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) { await this.notes.change(u, [id], { deleted: true }); return { deleted: 1 }; }
  @Post(":id/duplicate") duplicate(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.notes.duplicate(u, id); }
  @Get(":id/versions") versions(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.notes.versions(u, id); }
  @Get(":id/versions/:versionId") version(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("versionId") v: string) { return this.notes.version(u, id, v); }
  @HttpCode(200) @Post(":id/versions/:versionId/restore") restore(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("versionId") v: string) { return this.notes.restoreVersion(u, id, v); }
  @Get(":id/activity") activity(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.notes.activity(u, id); }
  @Put(":id/shares/:userId") share(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("userId") who: string, @Body() b: unknown) { return this.notes.share(u, id, who, parse(z.object({ access: z.enum(["VIEW", "EDIT"]) }), b).access); }
  @Delete(":id/shares/:userId") unshare(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("userId") who: string) { return this.notes.unshare(u, id, who); }
  @Post(":id/links") link(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.notes.link(u, id, parse(link, b) as { kind: NoteLinkKind; refId: string }); }
  @Delete(":id/links/:linkId") unlink(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("linkId") l: string) { return this.notes.unlink(u, id, l); }
  @Post(":id/reminders") remind(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.notes.remind(u, id, parse(REMIND, b)); }
  @Post(":id/files") upload(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.notes.addFile(u, id, parse(z.object({ name: z.string().min(1).max(200), mime: z.string().max(120).default(""), dataBase64: z.string().min(1) }), b)); }
  @Get(":id/files/:fileId") async file(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("fileId") f: string, @Res() res: Response, @Query("inline") inline?: string) {
    const a = await this.notes.file(u, id, f); res.setHeader("Cache-Control", "private, max-age=3600"); sendFile(res, a, inline !== "0" && (inline === "1" || a.mime.startsWith("image/")));
  }
  @Delete(":id/files/:fileId") removeFile(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("fileId") f: string) { return this.notes.removeFile(u, id, f); }
}
