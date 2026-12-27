import { CallHandler, ExecutionContext, ForbiddenException, Injectable, type NestInterceptor } from "@nestjs/common";
import type { Request, Response } from "express";
import { concatMap, from, Observable } from "rxjs";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import { monthIn } from "@sampbidx/core";
import { companyClock } from "./clock";
import { companyFormat, companyZone, limitText } from "./limits";
import { CompanyService } from "./company.service";

/** Lists and dashboards as a file. Report files have their own counter; templates, logs and single documents are not lists. */
const EXPORT = /\/export$|\.xlsx$/;
const NOT = /template|^\/api\/(reports|archive|onboarding|console)\//;

/** Counts downloads of lists and stops them when the month is used up. */
@Injectable()
export class UsageInterceptor implements NestInterceptor {
  constructor(private prisma: PrismaService, private catalog: CatalogService, private company: CompanyService) {}

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (ctx.getType() !== "http") return next.handle();
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>(); const u = req.user;
    const path = (req.originalUrl ?? req.url).split("?")[0];
    if (!u?.tenantId || !EXPORT.test(path) || NOT.test(path)) return next.handle();
    const tenantId = u.tenantId; const t = await this.company.org(tenantId); const most = this.catalog.limitValues(t).exportsPerMonth;
    if (most !== null) {
      const c = await this.prisma.usageCounter.findUnique({ where: { tenantId_key_month: { tenantId, key: "exportsPerMonth", month: monthIn(new Date(), companyZone(t.settings) ?? "UTC") } } });
      if ((c?.used ?? 0) >= most) throw new ForbiddenException({ message: limitText("exportsPerMonth", most), code: "limit_reached", limit: "exportsPerMonth", most });
    }
    // Counted once the file is on its way. A download that failed costs nothing.
    const clock = companyFormat(t.settings); const written = new Observable<unknown>((out) => companyClock.run(clock, () => next.handle().subscribe(out)));
    return written.pipe(concatMap((v) => from((async () => { if (ctx.switchToHttp().getResponse<Response>().statusCode < 400) await this.company.countExport(tenantId).catch(() => undefined); return v; })())));
  }
}
