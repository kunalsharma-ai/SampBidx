import { Injectable } from "@nestjs/common";
import { PrismaService } from "./prisma.service";
import type { AuthUser } from "./context";

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}
  /** Told about every entry after it is stored, without its content. Live pages use it to know when to ask again. */
  static heard: ((tenantId: string | null, action: string) => void) | null = null;

  async log(
    actor: (Pick<AuthUser, "id" | "email" | "tenantId"> & Partial<Pick<AuthUser, "name" | "level" | "asConsole">>) | null,
    action: string,
    opts: { tenantId?: string | null; entityType?: string; entityId?: string; rfqId?: string | null; details?: Record<string, unknown>; before?: unknown; after?: unknown; ip?: string } = {},
  ) {
    await this.prisma.auditLog.create({
      data: {
        tenantId: opts.tenantId !== undefined ? opts.tenantId : actor?.tenantId ?? null,
        actorId: actor?.id,
        actorEmail: actor?.email,
        actorName: actor?.name,
        actorRole: actor?.asConsole ? "console" : actor?.level,
        action,
        entityType: opts.entityType,
        entityId: opts.entityId,
        rfqId: opts.rfqId ?? (opts.entityType === "rfq" ? opts.entityId : undefined),
        details: (opts.details ?? {}) as object,
        before: opts.before === undefined ? undefined : (JSON.parse(JSON.stringify(opts.before)) as object),
        after: opts.after === undefined ? undefined : (JSON.parse(JSON.stringify(opts.after)) as object),
        ip: opts.ip,
      },
    });
    AuditService.heard?.(opts.tenantId !== undefined ? opts.tenantId : actor?.tenantId ?? null, action);
  }
}
