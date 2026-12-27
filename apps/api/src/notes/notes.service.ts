import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { NOTES_MAX, NOTE_FILE_URL, NOTE_FILES_MAX, NOTE_MAX, cleanNoteDoc, cleanTags, foldNote, noteDoc, noteSnippet, noteTasks, noteText, noteTitle, noteWords, type NoteLinkKind, type NoteNode, type NoteSort, type NoteView } from "@sampbidx/core";
import { can, type AuthUser } from "../common/context";
import { teamAdmins } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { bidWhere, projectWhere, workspaceScope } from "../common/scope";
import { FilesService, type UploadInput } from "../files/files.service";
import { NotifyService } from "../notifications/notify.service";
import { EventsService } from "../realtime/events.service";

type Db = PrismaService | Prisma.TransactionClient;
const MARKS = ["pinned", "starred", "favourite"] as const;
/** How long one writer adds to the same earlier version and the same line of the history. */
const STEP = 10 * 60_000;
const VERSIONS_KEPT = 50, EVENTS_KEPT = 200;
const { sql, empty, join } = Prisma;

export interface NoteFilter {
  view: NoteView; q?: string; folder?: string; category?: string; tag?: string; priority?: number; color?: string; link?: string; pinned?: boolean; starred?: boolean;
  createdFrom?: Date; createdTo?: Date; modifiedFrom?: Date; modifiedTo?: Date; reminderFrom?: Date; reminderTo?: Date; sort: NoteSort; page: number; pageSize: number;
}
export interface NotePatch {
  title?: string; pinned?: boolean; starred?: boolean; favourite?: boolean; draft?: boolean; archived?: boolean; deleted?: boolean;
  folderId?: string | null; category?: string | null; tags?: string[]; addTags?: string[]; color?: string | null; priority?: number; reviewAt?: Date | null; reviewKind?: "REVIEW" | "EXPIRY";
}
interface Row {
  id: string; mine: boolean; userId: string; title: string; text: string; pinned: boolean; starred: boolean; favourite: boolean; draft: boolean; folderId: string | null; category: string | null; tags: string[] | null; color: string | null; priority: number;
  reviewAt: Date | null; reviewKind: string; version: number; archivedAt: Date | null; deletedAt: Date | null; createdAt: Date; updatedAt: Date; tasksDone: number; tasksAll: number; access: string; remindAt: Date | null; files: number; shares: number; total: number;
}

/** One order of keys, because the database gives them back in its own. */
const canonical = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const searchOf = (title: string, text: string, tags: string[]) => foldNote([title, text, tags.join(" ")].join("\n"));

/**
 * Notes belong to one person. Every query starts from the signed-in person: their own notes, and those that somebody of the same
 * organisation shared with them by name. No role opens anything here, neither Super Admin nor Console.
 */
@Injectable()
export class NotesService {
  constructor(private prisma: PrismaService, private events: EventsService, private notify: NotifyService, private filesStore: FilesService) {}

  // ---------------------------------------------------------------- who may do what

  private sharing(u: AuthUser) { return !u.isPlatform && can(u, "notes_share"); }

  /** The note for this person, or 404 as if it did not exist. */
  private async open(u: AuthUser, id: string, need: "read" | "edit" | "own" = "read", db: Db = this.prisma) {
    const n = await db.quickNote.findUnique({ where: { id }, include: { shares: { where: { userId: u.id } } } });
    const mine = n?.userId === u.id, share = n?.shares[0];
    if (!n || (!mine && !(share && this.sharing(u) && n.tenantId === u.tenantId && !n.deletedAt))) throw new NotFoundException("This note does not exist");
    if (!mine && need === "own") throw new ForbiddenException("Only the owner of this note can do this");
    if (!mine && need === "edit" && share!.access !== "EDIT") throw new ForbiddenException("This note was shared with you to read. Ask its owner if you need to change it.");
    return { ...n, mine, share };
  }
  private async readers(id: string, db: Db = this.prisma) {
    const n = await db.quickNote.findUnique({ where: { id }, select: { userId: true, shares: { select: { userId: true } } } });
    return n ? [n.userId, ...n.shares.map((s) => s.userId)] : [];
  }
  /** Open pages of everybody who can read the note hear that it changed; the content itself is never sent this way. */
  private async tell(id: string, by: string, version?: number, people?: string[]) { this.events.publish(people ?? await this.readers(id), "note", { id, by, version }); }
  private async log(db: Db, noteId: string, userId: string, type: string, data: object = {}) {
    if (type === "edited" && (await db.noteEvent.findFirst({ where: { noteId }, orderBy: { createdAt: "desc" }, select: { type: true, userId: true, createdAt: true } }).then((e) => e && e.userId === userId && ["edited", "created"].includes(e.type) && +e.createdAt > Date.now() - STEP))) return;
    await db.noteEvent.create({ data: { noteId, userId, type, data } });
    const old = await db.noteEvent.findMany({ where: { noteId }, orderBy: { createdAt: "desc" }, skip: EVENTS_KEPT, select: { id: true } });
    if (old.length) await db.noteEvent.deleteMany({ where: { id: { in: old.map((x) => x.id) } } });
  }

  // ---------------------------------------------------------------- lists

  /** Every note this person can open, with their own marks. */
  private base(u: AuthUser) {
    const shared = this.sharing(u) ? sql`UNION ALL SELECT s."noteId" FROM "NoteShare" s JOIN "QuickNote" x ON x.id = s."noteId" WHERE s."userId" = ${u.id} AND x."tenantId" = ${u.tenantId} AND x."deletedAt" IS NULL AND x."userId" <> ${u.id}` : empty;
    return sql`(SELECT n.*, n."userId" = ${u.id} AS mine, CASE WHEN n."userId" = ${u.id} THEN 'OWN' ELSE s.access END AS access,
        COALESCE(s.pinned, n.pinned) AS p, COALESCE(s.starred, n.starred) AS st, COALESCE(s.favourite, n.favourite) AS fav,
        (n."deletedAt" IS NULL AND (n."archivedAt" IS NULL OR n."userId" <> ${u.id})) AS live,
        (SELECT min(r."nextAt") FROM "NoteReminder" r WHERE r."noteId" = n.id AND r."userId" = ${u.id}) AS "remindAt"
      FROM "QuickNote" n LEFT JOIN "NoteShare" s ON s."noteId" = n.id AND s."userId" = ${u.id} AND n."userId" <> ${u.id}
      WHERE n.id IN (SELECT id FROM "QuickNote" WHERE "userId" = ${u.id} ${shared})) n`;
  }
  private static VIEW: Record<NoteView, Prisma.Sql> = {
    all: sql`n.live`, recent: sql`n.live AND n."updatedAt" > now() AT TIME ZONE 'UTC' - interval '14 days'`, pinned: sql`n.live AND n.p`, starred: sql`n.live AND n.st`, favourite: sql`n.live AND n.fav`, draft: sql`n.live AND n.mine AND n.draft`,
    shared: sql`n.live AND NOT n.mine`, sharing: sql`n.live AND n.mine AND EXISTS (SELECT 1 FROM "NoteShare" x WHERE x."noteId" = n.id)`,
    archived: sql`n.mine AND n."archivedAt" IS NOT NULL AND n."deletedAt" IS NULL`, bin: sql`n.mine AND n."deletedAt" IS NOT NULL`,
  };

  async list(u: AuthUser, f: NoteFilter) {
    const like = (w: string) => `%${w.replace(/[\\%_]/g, "\\$&")}%`; const words = noteWords(f.q ?? "");
    const where: Prisma.Sql[] = [NotesService.VIEW[f.view]];
    for (const w of words) where.push(sql`(n.search LIKE ${like(w)} OR (n.mine AND EXISTS (SELECT 1 FROM "NoteLink" l WHERE l."noteId" = n.id AND l.search LIKE ${like(w)})))`);
    if (f.folder) where.push(f.folder === "none" ? sql`n.mine AND n."folderId" IS NULL` : sql`n.mine AND n."folderId" = ${f.folder}`);
    if (f.category) where.push(sql`n.category = ${f.category}`);
    if (f.tag) where.push(sql`${foldNote(f.tag)} = ANY (SELECT lower(regexp_replace(normalize(t, NFD), '[\\u0300-\\u036f]', '', 'g')) FROM unnest(n.tags) t)`);
    if (f.priority !== undefined) where.push(sql`n.priority = ${f.priority}`);
    if (f.color) where.push(sql`n.color = ${f.color}`);
    if (f.pinned) where.push(sql`n.p`); if (f.starred) where.push(sql`n.st`);
    if (f.link) { const [kind, ref] = f.link.split(":"); where.push(sql`n.mine AND EXISTS (SELECT 1 FROM "NoteLink" l WHERE l."noteId" = n.id AND l.kind = ${kind} ${ref ? sql`AND l."refId" = ${ref}` : empty})`); }
    for (const [col, from, to] of [[sql`n."createdAt"`, f.createdFrom, f.createdTo], [sql`n."updatedAt"`, f.modifiedFrom, f.modifiedTo], [sql`n."remindAt"`, f.reminderFrom, f.reminderTo]] as const) { if (from) where.push(sql`${col} >= ${from}`); if (to) where.push(sql`${col} < ${to}`); }
    const name = sql`lower(CASE WHEN n.title <> '' THEN n.title ELSE ltrim(left(n.text, 200)) END)`;
    const order = { modified: sql`n."updatedAt" DESC`, created: sql`n."createdAt" DESC`, oldest: sql`n."createdAt" ASC`, title: sql`${name} ASC`, priority: sql`n.priority DESC, n."updatedAt" DESC`, custom: sql`CASE WHEN n.mine THEN n.position ELSE -extract(epoch FROM n."createdAt") END ASC` }[f.sort];
    // Pinned notes stand first where notes are read by date; an order somebody asked for by name stays as it is.
    const first = ["modified", "created"].includes(f.sort) && !["bin", "archived", "recent"].includes(f.view) ? sql`n.p DESC,` : empty;
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT n.id, n.mine, n."userId", n.title, left(n.text, ${words.length ? 20_000 : 700}::int) AS text, n.p AS pinned, n.st AS starred, n.fav AS favourite, n.mine AND n.draft AS draft, CASE WHEN n.mine THEN n."folderId" END AS "folderId", n.category, n.tags, n.color, n.priority,
        n."reviewAt", n."reviewKind", n.version, CASE WHEN n.mine THEN n."archivedAt" END AS "archivedAt", n."deletedAt", n."createdAt", n."updatedAt", n."tasksDone", n."tasksAll", n.access, n."remindAt",
        (SELECT count(*)::int FROM "NoteFile" x WHERE x."noteId" = n.id) AS files, (SELECT count(*)::int FROM "NoteShare" x WHERE x."noteId" = n.id) AS shares, (count(*) OVER ())::int AS total
      FROM ${this.base(u)} WHERE ${join(where, " AND ")} ORDER BY ${first} ${order}, n.id LIMIT ${f.pageSize} OFFSET ${(f.page - 1) * f.pageSize}`;
    const links = await this.links(u, rows.map((r) => r.id)); const names = await this.names(rows.filter((r) => !r.mine).map((r) => r.userId));
    return { total: rows[0]?.total ?? 0, page: f.page, pageSize: f.pageSize, notes: rows.map(({ total: _t, text, userId, tags, ...r }) => ({ ...r, tags: tags ?? [], title: noteTitle(text, r.title), snippet: noteSnippet(text, f.q, r.title), owner: r.mine ? null : { id: userId, name: names.get(userId) ?? "" }, links: links.get(r.id) ?? [] })) };
  }

  /** The numbers beside the views, folders, categories and tags. */
  async overview(u: AuthUser) {
    const base = this.base(u), v = NotesService.VIEW; const day = new Date();
    const [counts, folders, places, tags, reminders] = await Promise.all([
      this.prisma.$queryRaw<Record<string, number>[]>`SELECT ${join(Object.entries(v).map(([k, c]) => sql`(count(*) FILTER (WHERE ${c}))::int AS ${Prisma.raw(`"${k}"`)}`))} FROM ${base}`,
      this.prisma.noteFolder.findMany({ where: { userId: u.id }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, icon: true, color: true } }),
      this.prisma.$queryRaw<{ folderId: string | null; category: string | null; n: number }[]>`SELECT CASE WHEN n.mine THEN n."folderId" END AS "folderId", n.category, count(*)::int AS n FROM ${base} WHERE n.live GROUP BY 1, 2`,
      this.prisma.$queryRaw<{ tag: string; n: number }[]>`SELECT min(t) AS tag, count(*)::int AS n FROM ${base}, unnest(n.tags) t WHERE n.live GROUP BY lower(t) ORDER BY 2 DESC, 1 LIMIT 100`,
      this.prisma.noteReminder.count({ where: { userId: u.id, nextAt: { gt: day }, note: { deletedAt: null } } }),
    ]);
    const sum = (f: (p: { folderId: string | null; category: string | null }) => boolean) => places.filter(f).reduce((a, p) => a + p.n, 0);
    return {
      counts: counts[0], reminders, folders: folders.map((f) => ({ ...f, notes: sum((p) => p.folderId === f.id) })), tags,
      categories: Object.fromEntries([...new Set(places.map((p) => p.category))].filter((c): c is string => !!c).map((c) => [c, sum((p) => p.category === c)])),
      may: { share: this.sharing(u), files: u.isPlatform || can(u, "notes_files"), link: this.kinds(u) },
    };
  }

  private async names(ids: string[]) {
    return new Map((ids.length ? await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, isPlatform: true } }) : []).map((x) => [x.id, x.name]));
  }

  // ---------------------------------------------------------------- one note

  async get(u: AuthUser, id: string) {
    const n = await this.open(u, id);
    const [files, reminders, shares, links] = await Promise.all([
      this.prisma.noteFile.findMany({ where: { noteId: id }, orderBy: { createdAt: "asc" }, select: { attachmentId: true, name: true, mime: true, size: true, createdAt: true } }),
      this.prisma.noteReminder.findMany({ where: { noteId: id, userId: u.id }, orderBy: [{ nextAt: { sort: "asc", nulls: "last" } }, { at: "desc" }], select: { id: true, kind: true, repeat: true, at: true, nextAt: true, lastAt: true } }),
      this.prisma.noteShare.findMany({ where: { noteId: id }, orderBy: { createdAt: "asc" }, select: { access: true, createdAt: true, user: { select: { id: true, name: true, title: true } } } }),
      this.links(u, [id]),
    ]);
    const names = await this.names([n.userId, ...(n.updatedById ? [n.updatedById] : [])]); const own = n.share ?? n;
    return {
      id, version: n.version, title: n.title, doc: (n.doc as NoteNode | null) ?? noteDoc(n.text), mine: n.mine, access: n.mine ? "OWN" : n.share!.access, owner: { id: n.userId, name: names.get(n.userId) ?? "" },
      updatedBy: n.updatedById ? { id: n.updatedById, name: names.get(n.updatedById) ?? "" } : null, createdAt: n.createdAt, updatedAt: n.updatedAt, pinned: own.pinned, starred: own.starred, favourite: own.favourite,
      draft: n.mine && n.draft, folderId: n.mine ? n.folderId : null, category: n.category, tags: n.tags, color: n.color, priority: n.priority, reviewAt: n.reviewAt, reviewKind: n.reviewKind, archivedAt: n.mine ? n.archivedAt : null, deletedAt: n.deletedAt,
      files: files.map(({ attachmentId, ...f }) => ({ id: attachmentId, ...f })), reminders, links: links.get(id) ?? [], shares: shares.map((s) => ({ access: s.access, since: s.createdAt, ...s.user })),
    };
  }

  /**
   * Saves title and content, for a new note or a change. The page chooses the id, so a repeated request never makes a second note. When
   * the note was changed somewhere else in between, nothing is overwritten: 409 with the stored note, and the page keeps both. A note
   * that was deleted elsewhere while somebody went on writing comes back.
   */
  async save(u: AuthUser, id: string, b: { title: string; doc?: unknown; text?: string; base: number; start?: { folderId?: string | null; category?: string | null; color?: string | null; draft?: boolean; links?: { kind: NoteLinkKind; refId: string }[] } }) {
    const doc = cleanNoteDoc(b.doc ?? noteDoc(b.text ?? "")); if (!doc) throw new BadRequestException({ message: "This note is too large to be saved. Move a part of it to a second note.", code: "NOTE_TOO_LONG" });
    const text = noteText(doc); if (text.length > NOTE_MAX) throw new BadRequestException({ message: `A note has room for ${NOTE_MAX.toLocaleString("en")} characters. Move a part of it to a second note.`, code: "NOTE_TOO_LONG" });
    const tasks = noteTasks(doc), title = b.title.replaceAll("\0", "").replace(/\s+/g, " ").trim();
    const data = { title, doc: doc as unknown as Prisma.InputJsonValue, text, tasksDone: tasks?.done ?? 0, tasksAll: tasks?.all ?? 0, updatedById: u.id };
    const same = (n: { title: string; doc: unknown; text: string }) => n.title === title && n.text === text && canonical(n.doc ?? noteDoc(n.text)) === canonical(doc);
    const now = await this.prisma.quickNote.findUnique({ where: { id }, select: { id: true } });
    if (!now) {
      if ((await this.prisma.quickNote.count({ where: { userId: u.id } })) >= NOTES_MAX) throw new BadRequestException({ message: `You have ${NOTES_MAX.toLocaleString("en")} notes. Delete some you no longer need first, also from the recycle bin.`, code: "NOTES_FULL" });
      const s = b.start ?? {}; const folder = s.folderId ? await this.prisma.noteFolder.findFirst({ where: { id: s.folderId, userId: u.id }, select: { id: true } }) : null;
      const links = u.isPlatform ? [] : await this.checkLinks(u, s.links ?? []);
      try {
        const n = await this.prisma.$transaction(async (tx) => {
          const x = await tx.quickNote.create({ data: { id, userId: u.id, tenantId: u.tenantId, ...data, search: searchOf(title, text, []), position: -Date.now() / 1000, folderId: folder?.id, category: s.category, color: s.color, draft: s.draft ?? false, tags: [], links: { create: links } } });
          await this.log(tx, id, u.id, "created"); return x;
        });
        await this.tell(id, u.id, n.version, [u.id]); return { id, version: n.version, createdAt: n.createdAt, updatedAt: n.updatedAt };
      } catch (e) { if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e; }
    }
    const saved = await this.prisma.$transaction(async (tx) => {
      const n = await this.open(u, id, "edit", tx);
      if (same(n) && !n.deletedAt) return n;
      if (n.version !== b.base && !same(n)) return null;
      const at = new Date();
      // Only when nobody was faster
      const hit = await tx.quickNote.updateMany({ where: { id, version: n.version }, data: { ...data, search: searchOf(title, text, n.tags), version: { increment: 1 }, updatedAt: at, ...(n.mine ? { deletedAt: null } : {}) } });
      if (!hit.count) return null;
      if (!same(n)) await this.keep(tx, n, u.id);
      await this.log(tx, id, u.id, n.deletedAt ? "restored" : "edited");
      return { ...n, version: n.version + 1, updatedAt: at };
    });
    if (!saved) throw new ConflictException({ message: "This note was changed somewhere else in the meantime", code: "NOTE_CHANGED", note: await this.get(u, id) });
    await this.tell(id, u.id, saved.version); return { id, version: saved.version, createdAt: saved.createdAt, updatedAt: saved.updatedAt };
  }

  /** Keeps the state before a change, unless the same writer changed the note a moment ago. */
  private async keep(tx: Prisma.TransactionClient, n: { id: string; title: string; text: string; doc: Prisma.JsonValue; updatedById: string | null; updatedAt: Date }, by: string, always = false) {
    if (!n.text.trim() && !n.title && !(n.doc && JSON.stringify(n.doc).includes('"image"'))) return;
    const last = await tx.noteVersion.findFirst({ where: { noteId: n.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (!always && last && +last.createdAt > Date.now() - STEP && (n.updatedById ?? by) === by) return;
    await tx.noteVersion.create({ data: { noteId: n.id, title: n.title, text: n.text, doc: n.doc ?? Prisma.DbNull, byId: n.updatedById, writtenAt: n.updatedAt } });
    const old = await tx.noteVersion.findMany({ where: { noteId: n.id }, orderBy: { createdAt: "desc" }, skip: VERSIONS_KEPT, select: { id: true } });
    if (old.length) await tx.noteVersion.deleteMany({ where: { id: { in: old.map((x) => x.id) } } });
  }

  /** Everything about notes except their content. Marks belong to each person; the rest to the owner. */
  async change(u: AuthUser, ids: string[], p: NotePatch) {
    const own = (Object.keys(p) as (keyof NotePatch)[]).some((k) => p[k] !== undefined && k !== "title" && !(MARKS as readonly string[]).includes(k));
    if (p.folderId && !(await this.prisma.noteFolder.findFirst({ where: { id: p.folderId, userId: u.id }, select: { id: true } }))) throw new NotFoundException("This folder does not exist");
    const told: { id: string; people: string[] }[] = [];
    await this.prisma.$transaction(async (tx) => {
      for (const id of ids) {
        const n = await this.open(u, id, own ? "own" : p.title !== undefined ? "edit" : "read", tx); told.push({ id, people: await this.readers(id, tx) });
        const marks = Object.fromEntries(MARKS.filter((m) => p[m] !== undefined).map((m) => [m, p[m]]));
        if (!n.mine && Object.keys(marks).length) await tx.noteShare.update({ where: { noteId_userId: { noteId: id, userId: u.id } }, data: marks });
        const title = p.title?.replace(/\s+/g, " ").trim(), renamed = title !== undefined && title !== n.title;
        const tags = p.tags || p.addTags ? cleanTags([...(p.tags ?? n.tags), ...(p.addTags ?? [])]) : undefined;
        const at = new Date(), pick = <K extends keyof NotePatch>(...k: K[]) => Object.fromEntries(k.filter((x) => p[x] !== undefined).map((x) => [x, p[x]]));
        const data: Prisma.QuickNoteUncheckedUpdateInput = {
          ...(n.mine ? marks : {}), ...pick("draft", "folderId", "category", "color", "priority", "reviewAt", "reviewKind"), ...(tags ? { tags } : {}), ...(p.reviewAt !== undefined ? { reviewSentAt: null } : {}),
          ...(p.archived !== undefined ? { archivedAt: p.archived ? n.archivedAt ?? at : null } : {}), ...(p.deleted !== undefined ? { deletedAt: p.deleted ? n.deletedAt ?? at : null } : {}),
          ...(renamed ? { title, version: { increment: 1 }, updatedAt: at, updatedById: u.id } : {}), ...(renamed || tags ? { search: searchOf(title ?? n.title, n.text, tags ?? n.tags) } : {}),
        };
        if (renamed) { await this.keep(tx, n, u.id); await this.log(tx, id, u.id, "renamed", { title }); }
        if (Object.keys(data).length) await tx.quickNote.update({ where: { id }, data });
        if (p.archived !== undefined && p.archived !== !!n.archivedAt) await this.log(tx, id, u.id, p.archived ? "archived" : "unarchived");
        if (p.deleted !== undefined && p.deleted !== !!n.deletedAt) await this.log(tx, id, u.id, p.deleted ? "deleted" : "restored");
      }
    });
    for (const t of told) await this.tell(t.id, u.id, undefined, t.people);
    return { changed: told.length };
  }

  /** For good: from the recycle bin only, with files, reminders, versions and shares. */
  async purge(u: AuthUser, ids: string[] | null) {
    const where = { userId: u.id, deletedAt: { not: null }, ...(ids ? { id: { in: ids } } : {}) };
    return this.prisma.$transaction(async (tx) => {
      const gone = (await tx.quickNote.findMany({ where, select: { id: true } })).map((n) => n.id); if (!gone.length) return { deleted: 0 };
      const files = (await tx.noteFile.findMany({ where: { noteId: { in: gone } }, select: { attachmentId: true } })).map((f) => f.attachmentId);
      await tx.quickNote.deleteMany({ where: { id: { in: gone } } }); await tx.attachment.deleteMany({ where: { id: { in: files }, scope: "note" } });
      await tx.notification.deleteMany({ where: { category: "notes", link: { in: gone.map((id) => `/notes/${id}`) } } });
      this.events.publish(u.id, "note", { by: u.id }); return { deleted: gone.length };
    });
  }

  /** A copy of its own: private, not shared, without reminders. Files are copied, so that deleting one note never empties the other. */
  async duplicate(u: AuthUser, id: string) {
    const n = await this.open(u, id); const copy = randomUUID();
    if ((await this.prisma.quickNote.count({ where: { userId: u.id } })) >= NOTES_MAX) throw new BadRequestException({ message: "You have reached the number of notes one person can keep", code: "NOTES_FULL" });
    const files = u.isPlatform || can(u, "notes_files") ? await this.prisma.noteFile.findMany({ where: { noteId: id } }) : [];
    await this.prisma.$transaction(async (tx) => {
      const to = new Map(files.map((f) => [f.attachmentId, randomUUID()]));
      for (const [a, b] of to) await tx.$executeRaw`INSERT INTO "Attachment" (id, "tenantId", "ownerId", scope, name, mime, size, data) SELECT ${b}, "tenantId", ${u.id}, scope, name, mime, size, data FROM "Attachment" WHERE id = ${a}`;
      const move = (x: NoteNode): NoteNode => { const m = x.type === "image" ? NOTE_FILE_URL.exec(String(x.attrs?.src)) : null; return { ...x, ...(m && to.has(m[2]) ? { attrs: { ...x.attrs, src: `/api/notes/${copy}/files/${to.get(m[2])}` } } : {}), ...(x.content ? { content: x.content.map(move) } : {}) }; };
      const title = `${noteTitle(n.text, n.title) || "Note"} (copy)`.slice(0, 200);
      await tx.quickNote.create({ data: {
        id: copy, userId: u.id, tenantId: u.tenantId, title, text: n.text, doc: n.doc ? (move(n.doc as unknown as NoteNode) as unknown as Prisma.InputJsonValue) : Prisma.DbNull, search: searchOf(title, n.text, n.tags), tasksDone: n.tasksDone, tasksAll: n.tasksAll, tags: n.tags, color: n.color, priority: n.priority, category: n.category,
        folderId: n.mine ? n.folderId : null, updatedById: u.id, position: -Date.now() / 1000, files: { create: files.map((f) => ({ attachmentId: to.get(f.attachmentId)!, byId: u.id, name: f.name, mime: f.mime, size: f.size })) },
        links: { create: await this.checkLinks(u, (await tx.noteLink.findMany({ where: { noteId: id } })) as unknown as { kind: NoteLinkKind; refId: string }[], false) },
      } });
      await this.log(tx, copy, u.id, "created", { copy: true });
    }, { timeout: 30_000 });
    await this.tell(copy, u.id, 1, [u.id]); return { id: copy };
  }

  /** Puts a note between two others in the person's own order. */
  async order(u: AuthUser, id: string, after: string | null, before: string | null) {
    await this.open(u, id, "own"); const at = async (x: string | null) => (x ? (await this.prisma.quickNote.findFirst({ where: { id: x, userId: u.id }, select: { position: true } }))?.position : undefined);
    for (let turn = 0; ; turn++) {
      const [a, b] = await Promise.all([at(after), at(before)]); const position = a !== undefined && b !== undefined ? (a + b) / 2 : a !== undefined ? a + 60 : b !== undefined ? b - 60 : undefined;
      if (position === undefined) return { position: null };
      if (turn || (position !== a && position !== b)) { await this.prisma.quickNote.update({ where: { id }, data: { position } }); return { position }; }
      // No room left between the two: number everything again
      await this.prisma.$executeRaw`UPDATE "QuickNote" n SET position = x.r * 1000 FROM (SELECT id, row_number() OVER (ORDER BY position, id) AS r FROM "QuickNote" WHERE "userId" = ${u.id}) x WHERE x.id = n.id`;
    }
  }

  // ---------------------------------------------------------------- earlier versions and history

  async versions(u: AuthUser, id: string) {
    await this.open(u, id); const rows = await this.prisma.noteVersion.findMany({ where: { noteId: id }, orderBy: { writtenAt: "desc" }, select: { id: true, title: true, text: true, byId: true, writtenAt: true } }); const names = await this.names(rows.flatMap((r) => r.byId ?? []));
    return rows.map((r) => ({ id: r.id, title: noteTitle(r.text, r.title), snippet: noteSnippet(r.text, "", r.title), by: names.get(r.byId ?? "") ?? "", writtenAt: r.writtenAt }));
  }
  async version(u: AuthUser, id: string, versionId: string) {
    await this.open(u, id); const v = await this.prisma.noteVersion.findFirst({ where: { id: versionId, noteId: id } }); if (!v) throw new NotFoundException("This version does not exist any more");
    return { id: v.id, title: v.title, doc: v.doc ?? noteDoc(v.text), writtenAt: v.writtenAt };
  }
  async restoreVersion(u: AuthUser, id: string, versionId: string) {
    await this.prisma.$transaction(async (tx) => {
      const n = await this.open(u, id, "edit", tx); const v = await tx.noteVersion.findFirst({ where: { id: versionId, noteId: id } }); if (!v) throw new NotFoundException("This version does not exist any more");
      await this.keep(tx, n, u.id, true); const tasks = noteTasks(v.doc as NoteNode | null);
      await tx.quickNote.update({ where: { id }, data: { title: v.title, doc: v.doc ?? Prisma.DbNull, text: v.text, search: searchOf(v.title, v.text, n.tags), tasksDone: tasks?.done ?? 0, tasksAll: tasks?.all ?? 0, version: { increment: 1 }, updatedAt: new Date(), updatedById: u.id } });
      await this.log(tx, id, u.id, "version_restored", { from: v.writtenAt });
    });
    await this.tell(id, "", undefined); return this.get(u, id);
  }
  async activity(u: AuthUser, id: string) {
    await this.open(u, id); const rows = await this.prisma.noteEvent.findMany({ where: { noteId: id }, orderBy: { createdAt: "desc" }, take: 100 });
    const names = await this.names(rows.flatMap((r) => [r.userId, (r.data as { who?: string }).who ?? ""]).filter(Boolean));
    return rows.map((r) => { const { who, ...data } = r.data as { who?: string }; return { id: r.id, type: r.type, by: names.get(r.userId) ?? "", at: r.createdAt, data: { ...data, ...(who ? { who: names.get(who) ?? "" } : {}) } }; });
  }

  // ---------------------------------------------------------------- sharing

  /** Colleagues a person may choose: the whole organisation for those who see it, otherwise their teams, the Admins of these teams and the Super Admins. */
  private async colleagues(u: AuthUser): Promise<Prisma.UserWhereInput> {
    const all = { tenantId: u.tenantId as string, isPlatform: false, status: "ACTIVE" as const, deletedAt: null, id: { not: u.id } };
    const teams = await workspaceScope(this.prisma, u); if (teams === null) return all;
    const admins = await teamAdmins(this.prisma, u.tenantId as string, u.workspaceId);
    return { ...all, OR: [{ workspaceId: { in: teams } }, { id: { in: admins } }, { role: "SUPER_ADMIN" }] };
  }
  async people(u: AuthUser, q = "") {
    const c = { contains: q, mode: "insensitive" as const };
    return this.prisma.user.findMany({ where: { AND: [await this.colleagues(u), q ? { OR: [{ name: c }, { title: c }, { email: c }] } : {}] }, orderBy: { name: "asc" }, take: 30, select: { id: true, name: true, title: true } });
  }
  async share(u: AuthUser, id: string, userId: string, access: "VIEW" | "EDIT") {
    const n = await this.open(u, id, "own"); if (n.deletedAt) throw new BadRequestException("Restore the note before you share it");
    const has = await this.prisma.noteShare.findUnique({ where: { noteId_userId: { noteId: id, userId } } });
    if (!has && !(await this.prisma.user.findFirst({ where: { AND: [await this.colleagues(u), { id: userId }] }, select: { id: true } }))) throw new NotFoundException("You cannot share notes with this person");
    if (has?.access !== access) {
      await this.prisma.noteShare.upsert({ where: { noteId_userId: { noteId: id, userId } }, create: { noteId: id, userId, access }, update: { access } });
      await this.log(this.prisma, id, u.id, has ? "access_changed" : "shared", { who: userId, access });
      if (!has) await this.notify.send([userId], { category: "notes", type: "note.shared", params: { from: u.name, title: noteTitle(n.text, n.title) || "Note" }, link: `/notes/${id}`, tenantId: u.tenantId });
      await this.tell(id, u.id);
    }
    return this.get(u, id);
  }
  /** The owner takes the access back, or somebody leaves a note that was shared with them. */
  async unshare(u: AuthUser, id: string, userId: string) {
    const n = await this.prisma.quickNote.findUnique({ where: { id }, select: { userId: true } });
    if (!n || (n.userId !== u.id && userId !== u.id)) throw new NotFoundException("This note does not exist");
    const people = await this.readers(id); const { count } = await this.prisma.noteShare.deleteMany({ where: { noteId: id, userId } });
    if (count) { await this.prisma.noteReminder.deleteMany({ where: { noteId: id, userId } }); await this.log(this.prisma, id, u.id, "unshared", { who: userId }); await this.tell(id, u.id, undefined, people); }
    return { removed: count };
  }

  // ---------------------------------------------------------------- records of the business

  private kinds(u: AuthUser): NoteLinkKind[] { return u.isPlatform ? [] : ([["bid", "bids"], ["client", "clients"], ["vendor", "vendors"], ["project", "pm_dashboard"]] as const).filter(([, f]) => can(u, f)).map(([k]) => k); }
  /** Records this person may open, by id or by a search. */
  async records(u: AuthUser, kind: NoteLinkKind, by: { ids: string[] } | { q: string }): Promise<{ id: string; label: string }[]> {
    if (!this.kinds(u).includes(kind)) return []; const q = "q" in by ? { contains: by.q, mode: "insensitive" as const } : null; const id = "ids" in by ? { id: { in: by.ids } } : {}; const take = q ? 12 : undefined;
    if (kind === "bid") return (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { ...id, ...(q ? { archivedAt: null, OR: [{ ref: q }, { title: q }, { client: { name: q } }] } : {}) }), orderBy: { createdAt: "desc" }, take, select: { id: true, ref: true, title: true } })).map((b) => ({ id: b.id, label: `${b.ref} · ${b.title}` }));
    if (kind === "project") return (await this.prisma.projectTracking.findMany({ where: { AND: [await projectWhere(this.prisma, u), id, q ? { OR: [{ name: q }, { externalId: q }, { bidRef: q }, { clientName: q }] } : {}] }, orderBy: { createdAt: "desc" }, take, select: { id: true, name: true, externalId: true } })).map((p) => ({ id: p.id, label: p.externalId ? `${p.externalId} · ${p.name}` : p.name }));
    const type = kind === "client" ? { not: "VENDOR" as const } : { in: ["VENDOR" as const, "BOTH" as const] };
    return (await this.prisma.company.findMany({ where: { tenantId: u.tenantId as string, type, ...id, ...(q ? { archivedAt: null, OR: [{ name: q }, { code: q }] } : {}) }, orderBy: { name: "asc" }, take, select: { id: true, name: true } })).map((c) => ({ id: c.id, label: c.name }));
  }
  private async checkLinks(u: AuthUser, links: { kind: NoteLinkKind; refId: string }[], strict = true) {
    const out: { kind: string; refId: string; label: string; search: string }[] = [];
    for (const l of links) { const [r] = await this.records(u, l.kind, { ids: [l.refId] }); if (r) out.push({ kind: l.kind, refId: r.id, label: r.label, search: foldNote(r.label) }); else if (strict) throw new NotFoundException("This record does not exist, or you cannot open it"); }
    return out;
  }
  /** Links of these notes, with the names of today. Records a reader may not open are left out. */
  private async links(u: AuthUser, noteIds: string[]) {
    const out = new Map<string, { id: string; kind: string; refId: string; label: string }[]>(); if (!noteIds.length) return out;
    const rows = await this.prisma.noteLink.findMany({ where: { noteId: { in: noteIds } }, orderBy: { createdAt: "asc" } });
    const known = new Map<string, string>(); for (const kind of new Set(rows.map((r) => r.kind))) for (const r of await this.records(u, kind as NoteLinkKind, { ids: rows.filter((x) => x.kind === kind).map((x) => x.refId) })) known.set(`${kind}:${r.id}`, r.label);
    for (const r of rows) { const label = known.get(`${r.kind}:${r.refId}`); if (label) out.set(r.noteId, [...(out.get(r.noteId) ?? []), { id: r.id, kind: r.kind, refId: r.refId, label }]); }
    return out;
  }
  async link(u: AuthUser, id: string, l: { kind: NoteLinkKind; refId: string }) {
    await this.open(u, id, "own"); const [data] = await this.checkLinks(u, [l]); if ((await this.prisma.noteLink.count({ where: { noteId: id } })) >= 30) throw new BadRequestException("A note can be linked with 30 records");
    const r = await this.prisma.noteLink.createMany({ data: { noteId: id, ...data }, skipDuplicates: true }); if (r.count) await this.log(this.prisma, id, u.id, "link_added", { label: data.label, kind: l.kind }); await this.tell(id, u.id); return this.get(u, id);
  }
  async unlink(u: AuthUser, id: string, linkId: string) {
    await this.open(u, id, "own"); const r = await this.prisma.noteLink.deleteMany({ where: { id: linkId, noteId: id } }); if (r.count) await this.log(this.prisma, id, u.id, "link_removed"); await this.tell(id, u.id); return this.get(u, id);
  }

  // ---------------------------------------------------------------- reminders

  async reminders(u: AuthUser) {
    const mine = { OR: [{ userId: u.id }, ...(this.sharing(u) ? [{ tenantId: u.tenantId, shares: { some: { userId: u.id } } }] : [])], deletedAt: null }; const pick = { select: { id: true, title: true, text: true, color: true } };
    const [next, past, review] = await Promise.all([
      this.prisma.noteReminder.findMany({ where: { userId: u.id, nextAt: { not: null }, note: mine }, orderBy: { nextAt: "asc" }, take: 200, include: { note: pick } }), this.prisma.noteReminder.findMany({ where: { userId: u.id, nextAt: null, note: mine }, orderBy: { at: "desc" }, take: 50, include: { note: pick } }),
      this.prisma.quickNote.findMany({ where: { userId: u.id, deletedAt: null, archivedAt: null, reviewAt: { not: null } }, orderBy: { reviewAt: "asc" }, take: 200, select: { ...pick.select, reviewAt: true, reviewKind: true } }),
    ]);
    const name = (n: { id: string; title: string; text: string; color: string | null }) => ({ id: n.id, title: noteTitle(n.text, n.title), color: n.color }); const show = (r: (typeof next)[number]) => ({ id: r.id, kind: r.kind, repeat: r.repeat, at: r.at, nextAt: r.nextAt, lastAt: r.lastAt, note: name(r.note) });
    return { next: next.map(show), past: past.map(show), review: review.map((n) => ({ at: n.reviewAt, kind: n.reviewKind, note: name(n) })) };
  }
  async remind(u: AuthUser, id: string, r: { kind: string; repeat: string; at: Date; timeZone: string }) {
    const n = await this.open(u, id); if (n.deletedAt) throw new BadRequestException("Restore the note before you set a reminder"); if ((await this.prisma.noteReminder.count({ where: { noteId: id, userId: u.id } })) >= 20) throw new BadRequestException("A note can have 20 reminders");
    await this.prisma.noteReminder.create({ data: { noteId: id, userId: u.id, ...r, nextAt: r.at } }); this.events.publish(u.id, "note", { id, by: u.id }); return this.get(u, id);
  }
  async setReminder(u: AuthUser, reminderId: string, r: { kind: string; repeat: string; at: Date; timeZone: string } | null) {
    const x = await this.prisma.noteReminder.findFirst({ where: { id: reminderId, userId: u.id }, select: { noteId: true } }); if (!x) throw new NotFoundException("This reminder does not exist any more");
    if (r) await this.prisma.noteReminder.update({ where: { id: reminderId }, data: { ...r, nextAt: r.at } }); else await this.prisma.noteReminder.delete({ where: { id: reminderId } });
    this.events.publish(u.id, "note", { id: x.noteId, by: u.id }); return { noteId: x.noteId };
  }

  // ---------------------------------------------------------------- files

  async addFile(u: AuthUser, id: string, f: UploadInput) {
    await this.open(u, id, "edit"); if ((await this.prisma.noteFile.count({ where: { noteId: id } })) >= NOTE_FILES_MAX) throw new BadRequestException(`A note can carry ${NOTE_FILES_MAX} files`);
    const a = await this.filesStore.store(u, "note", f); await this.prisma.noteFile.create({ data: { attachmentId: a.id, noteId: id, byId: u.id, name: a.name, mime: a.mime, size: a.size } });
    await this.log(this.prisma, id, u.id, "file_added", { name: a.name }); await this.tell(id, u.id); return { ...a, url: `/api/notes/${id}/files/${a.id}` };
  }
  async file(u: AuthUser, id: string, fileId: string) {
    await this.open(u, id); const f = await this.prisma.noteFile.findFirst({ where: { attachmentId: fileId, noteId: id }, select: { attachmentId: true } }); const a = f && (await this.prisma.attachment.findFirst({ where: { id: fileId, scope: "note" } })); if (!a) throw new NotFoundException("File not found"); return a;
  }
  async removeFile(u: AuthUser, id: string, fileId: string) {
    await this.open(u, id, "edit"); const f = await this.prisma.noteFile.findFirst({ where: { attachmentId: fileId, noteId: id } }); if (!f) throw new NotFoundException("File not found");
    await this.prisma.$transaction([this.prisma.noteFile.delete({ where: { attachmentId: fileId } }), this.prisma.attachment.deleteMany({ where: { id: fileId, scope: "note" } })]); await this.log(this.prisma, id, u.id, "file_removed", { name: f.name }); await this.tell(id, u.id); return { deleted: 1 };
  }
}
