import { Prisma } from "@prisma/client";
import * as argon2 from "argon2";
import { temporaryPassword } from "./crypto";
import { TEMP_PASSWORD_TTL_HOURS } from "./constants";

export const hashPassword = (pw: string) => argon2.hash(pw, { type: argon2.argon2id });

/** Creates a user with a one-time temporary password. The plain password is returned once and never stored. */
export async function createUserWithTempPassword(
  tx: Prisma.TransactionClient,
  data: { tenantId: string; email: string; name: string; tenantRole: "SUPER_ADMIN" | "MEMBER"; workspaceId?: string | null; title?: string | null; createdById: string },
) {
  const pw = temporaryPassword();
  const user = await tx.user.create({
    data: {
      tenantId: data.tenantId, email: data.email.trim().toLowerCase(), name: data.name.trim(), passwordHash: await hashPassword(pw),
      mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 3600_000),
      tenantRole: data.tenantRole, workspaceId: data.workspaceId ?? null, title: data.title ?? null, createdById: data.createdById,
    },
  });
  return { user, temporaryPassword: pw };
}
