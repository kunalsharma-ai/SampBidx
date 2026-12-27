import { Body, Controller, Get, HttpCode, Post, Query } from "@nestjs/common";
import { isRecordKind, MAX_RECORDS, type RecordKind } from "@sampbidx/core";
import { CurrentUser } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { RecordsService } from "./records.service";

const kind = z.string().refine(isRecordKind, "Unknown kind of record").transform((k) => k as RecordKind);
const ids = z.array(z.string().min(1).max(80)).min(1, "Choose at least one").max(MAX_RECORDS, `At most ${MAX_RECORDS} at a time`);
const options = { withBids: z.boolean().default(false), handOverTo: z.string().uuid().nullish() };

/** One archive for everything. The rights of each kind of record are checked in RecordsService, because they differ by kind. */
@Controller("records")
export class RecordsController {
  constructor(private records: RecordsService) {}

  @Get("archived")
  list(@CurrentUser() u: AuthUser, @Query() q: unknown) {
    const f = parse(z.object({ kind, q: z.string().trim().max(120).default(""), page: z.coerce.number().int().min(1).max(100_000).default(1), size: z.coerce.number().int().min(1).max(100).default(25) }), q);
    return this.records.list(u, f.kind, f.q, f.page, f.size);
  }
  @Get("archived/counts")
  counts(@CurrentUser() u: AuthUser, @Query("kinds") kinds?: string) { return this.records.counts(u, [...new Set((kinds ?? "").split(","))].filter(isRecordKind)); }

  @Post("preview")
  @HttpCode(200)
  preview(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind, ids, action: z.enum(["archive", "delete"]), ...options }), body);
    return this.records.preview(u, b.kind, b.ids, b.action, b);
  }
  @Post("archive")
  @HttpCode(200)
  archive(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind, ids, reason: z.string().trim().max(500).optional() }), body);
    return this.records.change(u, b.kind, b.ids, true, b.reason);
  }
  @Post("restore")
  @HttpCode(200)
  restore(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = parse(z.object({ kind, ids }), body); return this.records.change(u, b.kind, b.ids, false); }

  @Post("delete")
  @HttpCode(200)
  remove(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind, ids, confirm: z.string().max(400), reason: z.string().trim().min(3, "Give a reason").max(500), password: z.string().max(200).optional(), ...options }), body);
    return this.records.remove(u, b.kind, b);
  }
}
