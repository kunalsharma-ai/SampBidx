import { Injectable } from "@nestjs/common";
import { PrismaService } from "./prisma.service";
import type { AuthUser } from "./context";

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  async log(
    actor: Pick<AuthUser, "id" | "email" | "tenantId"> | null,
    action: string,
    opts: { tenantId?: string | null; entityType?: string; entityId?: string; details?: Record<string, unknown>; ip?: string } = {},
  ) {
    await this.prisma.auditLog.create({
      data: {
        tenantId: opts.tenantId !== undefined ? opts.tenantId : actor?.tenantId ?? null,
        actorId: actor?.id,
        actorEmail: actor?.email,
        action,
        entityType: opts.entityType,
        entityId: opts.entityId,
        details: (opts.details ?? {}) as object,
        ip: opts.ip,
      },
    });
  }
}
