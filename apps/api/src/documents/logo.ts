import { BadRequestException } from "@nestjs/common";
import type { PrismaService } from "../common/prisma.service";
import { z } from "../common/zod";

const URL_ID = /^(?:https?:\/\/[^/]+)?\/api\/public\/assets\/([0-9a-f-]{36})$/;

/** A logo address as it is saved: a full web address or a logo uploaded here. */
export const logoAddress = z.string().trim().max(500).refine((v) => !v || URL_ID.test(v) || (/^https?:\/\//i.test(v) && z.string().url().safeParse(v).success), "Enter a full web address");
/** What the logo endpoints accept: a picture, or null to remove the logo. */
export const logoBody = z.object({ dataBase64: z.string().min(1).max(450_000).nullable() });

const MAX_BYTES = 300_000, MAX_PIXELS = 1_500_000;

/** Width and height from the header of a PNG or JPEG, without unpacking it. Null for every other file. */
export function imageSize(b: Buffer): { mime: "image/png" | "image/jpeg"; width: number; height: number } | null {
  if (b.length > 24 && b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return { mime: "image/png", width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { mime: "image/jpeg", height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
const fits = (b: Buffer) => { const s = imageSize(b); return s && b.length <= MAX_BYTES && s.width > 0 && s.height > 0 && s.width * s.height <= MAX_PIXELS ? s : null; };

/** Stores a company logo as a public picture (mail programs load it from there) and returns its address. The browser has already made it small. */
export async function storeLogo(prisma: PrismaService, tenantId: string, ownerId: string, dataBase64: string): Promise<string> {
  const data = Buffer.from(dataBase64, "base64"); const s = fits(data);
  if (!s) throw new BadRequestException("Use a PNG or JPEG logo of at most 300 KB");
  const row = await prisma.attachment.create({ data: { tenantId, ownerId, scope: "asset", name: `logo.${s.mime === "image/png" ? "png" : "jpg"}`, mime: s.mime, size: data.length, data: new Uint8Array(data) } });
  return `/api/public/assets/${row.id}`;
}

/** The bytes of an uploaded logo for a PDF, or null when there is none that can be printed. */
export async function logoBytes(prisma: PrismaService, tenantId: string, url?: string | null): Promise<Buffer | null> {
  const id = URL_ID.exec(url ?? "")?.[1]; if (!id) return null;
  const f = await prisma.attachment.findFirst({ where: { id, tenantId, scope: "asset" } });
  const b = f && Buffer.from(f.data);
  return b && fits(b) ? b : null;
}
