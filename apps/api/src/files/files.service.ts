import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/context";

export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const BLOCKED = /\.(exe|bat|cmd|com|msi|scr|js|vbs|ps1|sh|jar)$/i;

export interface UploadInput { name: string; mime: string; dataBase64: string }

/** Small file storage in PostgreSQL. Each file belongs to a tenant (or the platform) and a scope. */
@Injectable()
export class FilesService {
  constructor(private prisma: PrismaService) {}

  async store(u: Pick<AuthUser, "id" | "tenantId">, scope: string, f: UploadInput, tenantId?: string | null) {
    const name = String(f.name ?? "").replace(/[\\/\0]/g, "_").slice(0, 200);
    if (!name) throw new BadRequestException("File name is required");
    if (BLOCKED.test(name)) throw new BadRequestException("This file type is not allowed");
    const data = Buffer.from(String(f.dataBase64 ?? ""), "base64");
    if (!data.length) throw new BadRequestException("The file is empty");
    if (data.length > MAX_FILE_BYTES) throw new BadRequestException("Files can be at most 8 MB");
    const mime = /^[\w.+-]+\/[\w.+-]+$/.test(f.mime ?? "") ? f.mime : "application/octet-stream";
    const row = await this.prisma.attachment.create({ data: { tenantId: tenantId !== undefined ? tenantId : u.tenantId, ownerId: u.id, scope, name, mime, size: data.length, data } });
    return { id: row.id, name: row.name, mime: row.mime, size: row.size };
  }

  /** Makes sure every id is a file of this tenant and scope uploaded by this user (used before linking). */
  async ownIds(u: Pick<AuthUser, "id" | "tenantId">, scope: string, ids: string[] | undefined, tenantId?: string | null) {
    if (!ids?.length) return [];
    const rows = await this.prisma.attachment.findMany({ where: { id: { in: ids }, ownerId: u.id, scope, tenantId: tenantId !== undefined ? tenantId : u.tenantId }, select: { id: true } });
    if (rows.length !== new Set(ids).size) throw new BadRequestException("One or more attachments were not found");
    return rows.map((r) => r.id);
  }

  async meta(ids: string[]) {
    if (!ids.length) return [];
    return this.prisma.attachment.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, mime: true, size: true } });
  }
}
