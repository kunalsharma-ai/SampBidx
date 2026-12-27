import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PricingError, FormulaError } from "@sampbidx/core";
import { PrismaService } from "./prisma.service";
import type { AuthUser } from "./context";
import { limitRefusal } from "../company/limits";

/** Turns errors into clear messages and never leaks stack traces or SQL to the browser. */
@Injectable()
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private log = new Logger("Errors");
  constructor(private prisma: PrismaService) {}

  /** Refused attempts to change people or their access stay on record next to the changes that went through. */
  private async refused(req: { method: string; path?: string; user?: AuthUser; params?: Record<string, string>; body?: { userIds?: unknown } }, message: string) {
    const u = req.user;
    if (!u?.tenantId || req.method === "GET" || !/^\/api\/org\/(users|access|role-access|ownership|invitations)(\/|$)/.test(req.path ?? "") || /\/plan$/.test(req.path ?? "")) return;
    const id = req.params?.id ?? (Array.isArray(req.body?.userIds) ? String(req.body.userIds[0]) : undefined);
    const x = id ? await this.prisma.user.findFirst({ where: { id, tenantId: u.tenantId }, select: { id: true, name: true } }) : null;
    await this.prisma.accessChange.create({ data: { tenantId: u.tenantId, userId: x?.id ?? null, subject: x?.name ?? "Organisation", kind: "ACCESS", before: {}, after: { attempted: `${req.method} ${(req.path ?? "").replace("/api/org/", "").replace(/[0-9a-f-]{36}/g, "…")}` }, reason: message, result: "REFUSED", byId: u.id, byName: u.name, byRole: u.isPrimary ? "primary" : u.level } });
  }
  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (err instanceof HttpException) {
      const body = err.getResponse();
      if (err.getStatus() === 403) this.refused(host.switchToHttp().getRequest(), err.message).catch((e) => this.log.warn(String(e)));
      return res.status(err.getStatus()).json(typeof body === "string" ? { message: body } : body);
    }
    const refused = limitRefusal(err, !!host.switchToHttp().getRequest<{ user?: AuthUser }>().user);
    if (refused) return res.status(HttpStatus.FORBIDDEN).json(refused);
    if (err instanceof PricingError || err instanceof FormulaError) return res.status(400).json({ message: err.message });
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === "P2002") return res.status(409).json({ message: "A record with these details already exists" });
      if (err.code === "P2025") return res.status(404).json({ message: "Record not found" });
    }
    this.log.error(err instanceof Error ? err.stack : String(err));
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ message: "Something went wrong. The error has been logged." });
  }
}
