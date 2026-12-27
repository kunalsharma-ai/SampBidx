import { Body, Controller, Delete, Get, Param, Post, Put } from "@nestjs/common";
import { CALC_HISTORY, CALC_TOOLS, sanitizeCalcSettings } from "@sampbidx/core";
import { AllowWhenLocked, CurrentUser } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { parse, z } from "../common/zod";

const number = z.string().regex(/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i, "Not a number").max(1200);
const entrySchema = z.object({
  id: z.uuid(),
  tool: z.enum(["calc", ...Object.keys(CALC_TOOLS)] as [string, ...string[]]),
  expression: z.string().trim().min(1).max(600),
  result: number,
  full: number,
});

/**
 * QuickCalc: a person's own calculator settings and history. Every query is tied to the signed-in person;
 * nobody else, not even an administrator, has an address to read them. Nothing here touches a bid or any other record.
 */
@AllowWhenLocked()
@Controller("calculator")
export class CalculatorController {
  constructor(private prisma: PrismaService) {}

  private async settingsOf(userId: string) {
    return sanitizeCalcSettings((await this.prisma.calculatorSetting.findUnique({ where: { userId } }))?.data);
  }

  @Get()
  async mine(@CurrentUser() u: AuthUser) {
    const [settings, history] = await Promise.all([
      this.settingsOf(u.id),
      this.prisma.calculatorEntry.findMany({ where: { userId: u.id }, orderBy: { createdAt: "desc" }, take: CALC_HISTORY, select: { id: true, tool: true, expression: true, result: true, full: true, createdAt: true } }),
    ]);
    return { settings, history };
  }

  /** Switching the history off also deletes what was kept. */
  @Put("settings")
  async settings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const data = sanitizeCalcSettings(body);
    await this.prisma.$transaction([
      this.prisma.calculatorSetting.upsert({ where: { userId: u.id }, create: { userId: u.id, data: { ...data } }, update: { data: { ...data } } }),
      ...(data.keepHistory ? [] : [this.prisma.calculatorEntry.deleteMany({ where: { userId: u.id } })]),
    ]);
    return data;
  }

  @Post("history")
  async add(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const e = parse(entrySchema, body);
    if (!(await this.settingsOf(u.id)).keepHistory) return { saved: false };
    // The browser names the entry, so a repeated request does not make a second one
    await this.prisma.calculatorEntry.createMany({ data: [{ ...e, userId: u.id }], skipDuplicates: true });
    const old = await this.prisma.calculatorEntry.findMany({ where: { userId: u.id }, orderBy: { createdAt: "desc" }, skip: CALC_HISTORY, select: { id: true } });
    if (old.length) await this.prisma.calculatorEntry.deleteMany({ where: { userId: u.id, id: { in: old.map((x) => x.id) } } });
    return { saved: true };
  }

  @Delete("history")
  async clear(@CurrentUser() u: AuthUser) {
    return { deleted: (await this.prisma.calculatorEntry.deleteMany({ where: { userId: u.id } })).count };
  }

  @Delete("history/:id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return { deleted: (await this.prisma.calculatorEntry.deleteMany({ where: { userId: u.id, id } })).count };
  }
}
