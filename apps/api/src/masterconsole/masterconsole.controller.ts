import { Controller, Get, NotFoundException, Param, Query, UseGuards } from "@nestjs/common";
import { Public } from "../common/decorators";
import { parse, z } from "../common/zod";
import { LISTS } from "./manifest";
import { MasterConsoleGuard } from "./masterconsole.guard";
import { MasterConsoleService } from "./masterconsole.service";

const listQuery = z.object({ q: z.string().trim().max(200).optional(), after: z.string().regex(/^\d{1,18}$/, "Unknown page").optional(), limit: z.coerce.number().int().min(1).max(100).default(25) });

/**
 * The connection to the Master Samp Console (docs/MASTER-CONSOLE.md). Off unless MASTER_CONSOLE_KEYS is set, and read-only:
 * nothing here changes anything. Public only to the sign-in guard: MasterConsoleGuard checks every request.
 */
@Public()
@UseGuards(MasterConsoleGuard)
@Controller("master/v1")
export class MasterConsoleController {
  constructor(private master: MasterConsoleService) {}

  @Get("manifest") manifest() { return this.master.manifest(); }
  @Get("health") health() { return this.master.health(); }
  @Get("stats") stats() { return this.master.stats(); }

  @Get(":list")
  list(@Param("list") name: string, @Query() query: unknown) {
    const list = LISTS.find((l) => l.resource === name);
    if (!list) throw new NotFoundException();
    return this.master.list(list.resource, parse(listQuery, query));
  }
}
