import type { Prisma, OrgRole } from "@prisma/client";
import * as argon2 from "argon2";
import { newToken } from "./crypto";

export const hashPassword = (pw: string) => argon2.hash(pw, { type: argon2.argon2id });

/** A password nobody knows, for accounts whose owner has yet to choose one. */
export const unusablePassword = () => hashPassword(newToken());

/** Creates an account that waits for its owner: they open the link in their invitation e-mail and choose a password. */
export async function createPendingUser(
  tx: Prisma.TransactionClient,
  data: { tenantId: string; email: string; name: string; role: OrgRole; createdById: string } & Pick<Prisma.UserUncheckedCreateInput, "managedById" | "workspaceId" | "title" | "access" | "manageScope" | "managedTeamIds" | "mayManageAdmins" | "mayManageSuperAdmins" | "department" | "employeeCode" | "phone">,
) {
  return tx.user.create({ data: { ...data, email: data.email.trim().toLowerCase(), name: data.name.trim(), passwordHash: await unusablePassword(), mustChangePassword: false } });
}
