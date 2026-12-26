import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/context";

export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const BLOCKED = /\.(exe|bat|cmd|com|msi|scr|js|vbs|ps1|sh|jar)$/i;

/** Files that people attach by hand; the database counts the same ones (sbx_people_file). */
const PEOPLE_SCOPES = ["procurement", "remark", "contract", "rfq", "vendor_quote", "submission", "client_document", "onboarding", "company_file"];
const KINDS: [string, RegExp][] = [["documents", /\.(pdf|docx?|odt|rtf|txt|pptx?|odp|md|eml|msg)$/i], ["sheets", /\.(xlsx?|xlsm|ods|csv|tsv)$/i], ["images", /\.(png|jpe?g|gif|webp|svg|bmp|tiff?|heic)$/i], ["archives", /\.(zip|rar|7z|tar|gz)$/i]];
export const fileKind = (name: string) => KINDS.find(([, r]) => r.test(name))?.[0] ?? "other";
const KIND_LABEL: Record<string, string> = { documents: "documents", sheets: "spreadsheets", images: "pictures", archives: "archives", other: "other files" };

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
    const own = tenantId !== undefined ? tenantId : u.tenantId;
    if (own && PEOPLE_SCOPES.includes(scope)) await this.checkPreference(own, name, data.length);
    const mime = /^[\w.+-]+\/[\w.+-]+$/.test(f.mime ?? "") ? f.mime : "application/octet-stream";
    const row = await this.prisma.attachment.create({ data: { tenantId: tenantId !== undefined ? tenantId : u.tenantId, ownerId: u.id, scope, name, mime, size: data.length, data } });
    return { id: row.id, name: row.name, mime: row.mime, size: row.size };
  }

  /** Size and kinds of files as the company chose them in Company Setup > Workspace Preferences. */
  private async checkPreference(tenantId: string, name: string, size: number) {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
    const p = (t?.settings as { uploads?: { maxMb?: number; kinds?: string[] } } | undefined)?.uploads; if (!p) return;
    if (p.maxMb && size > p.maxMb * 1024 * 1024) throw new BadRequestException(`Your company allows files up to ${p.maxMb} MB`);
    const kind = fileKind(name); if (p.kinds && !p.kinds.includes(kind)) throw new BadRequestException(`Your company does not allow this kind of file (${KIND_LABEL[kind]})`);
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
