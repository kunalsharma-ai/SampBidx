import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Put } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { NOTES_MAX, NOTE_MAX } from "@sampbidx/core";
import { AllowWhenLocked, CurrentUser } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";

const noteSchema = z.object({
  // PostgreSQL cannot store the character 0
  text: z.string().max(NOTE_MAX).transform((s) => s.replaceAll("\0", "")),
  pinned: z.boolean(),
  /** The version the page started from; 0 for a new note. */
  base: z.number().int().min(0),
});
const FIELDS = { id: true, text: true, pinned: true, version: true, updatedAt: true } as const;

/**
 * Quick Notes: a person's own notepad. Every query is tied to the signed-in person; nobody else, not even an administrator,
 * has an address to read a note, and no log entry contains its text.
 */
@AllowWhenLocked()
@Controller("notes")
export class QuickNotesController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async mine(@CurrentUser() u: AuthUser) {
    return { notes: await this.prisma.quickNote.findMany({ where: { userId: u.id }, orderBy: { updatedAt: "desc" }, select: FIELDS }) };
  }

  /**
   * Saves a note, a new one or a change. The page chooses the id, so a repeated request never makes a second note. When the note was
   * changed somewhere else in between, nothing is overwritten: 409 with the stored note. A note deleted elsewhere is written again.
   */
  @Put(":id")
  async save(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    parse(z.uuid(), id);
    const { text, pinned, base } = parse(noteSchema, body);
    const now = await this.prisma.quickNote.findUnique({ where: { id }, select: { ...FIELDS, userId: true } });
    if (now && now.userId !== u.id) throw new NotFoundException("This note does not exist");
    if (!now) {
      if ((await this.prisma.quickNote.count({ where: { userId: u.id } })) >= NOTES_MAX) throw new BadRequestException({ message: `You have ${NOTES_MAX} notes. Delete one you no longer need first.`, code: "NOTES_FULL" });
      try { return await this.prisma.quickNote.create({ data: { id, userId: u.id, text, pinned }, select: FIELDS }); } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return this.answer(u.id, id, text, pinned);
        throw e;
      }
    }
    // Only when nobody was faster; whether it worked is seen from what is stored afterwards
    if (now.version === base && (now.text !== text || now.pinned !== pinned)) await this.prisma.quickNote.updateMany({ where: { id, userId: u.id, version: base }, data: { text, pinned, version: { increment: 1 } } });
    return this.answer(u.id, id, text, pinned);
  }

  /** The stored note, when it says what was sent; otherwise a conflict that carries it. */
  private async answer(userId: string, id: string, text: string, pinned: boolean) {
    const n = await this.prisma.quickNote.findFirst({ where: { id, userId }, select: FIELDS });
    if (!n) throw new NotFoundException("This note does not exist");
    if (n.text !== text || n.pinned !== pinned) throw new ConflictException({ message: "This note was changed somewhere else in the meantime", code: "NOTE_CHANGED", note: n });
    return n;
  }

  @Delete(":id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return { deleted: (await this.prisma.quickNote.deleteMany({ where: { userId: u.id, id } })).count };
  }
}
