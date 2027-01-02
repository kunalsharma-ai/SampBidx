import type { Prisma, Plan, Registration } from "@prisma/client";
import { createPendingUser } from "../common/users";

/** What is needed of a registration. */
type Opening = Pick<Registration, "companyName" | "name" | "email" | "phone" | "country" | "username" | "passwordHash" | "emailVerifiedAt" | "data" | "consents">;

/**
 * Turns a verified registration into a client: the organisation on its plan, and the person as its owner. Used by the
 * Console's approval and by free accounts that open themselves, inside the caller's transaction, so there is never
 * half an account. The owner is the primary Super Admin of this one organisation and nothing else.
 */
export async function openOrganisation(tx: Prisma.TransactionClient, reg: Opening, o: { plan: Plan; slug: string; start: Date; trialEndsAt: Date | null; username?: string | null; createdById: string | null }) {
  const d = reg.data as Record<string, string>;
  const tenant = await tx.tenant.create({ data: {
    name: reg.companyName || reg.name, slug: o.slug, planId: o.plan.id, status: o.trialEndsAt ? "TRIAL" : "ACTIVE", subscriptionStart: o.start, trialEndsAt: o.trialEndsAt,
    contactName: reg.name, contactEmail: reg.email, phone: reg.phone, country: reg.country, website: d.website ?? null, address: [d.address, d.city, d.state, d.postalCode].filter(Boolean).join(", ") || null,
  } });
  const user = reg.passwordHash
    ? await tx.user.create({ data: { tenantId: tenant.id, email: reg.email, name: reg.name, username: o.username === undefined ? reg.username : o.username, phone: reg.phone, passwordHash: reg.passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), activatedAt: new Date(), emailVerifiedAt: reg.emailVerifiedAt, role: "SUPER_ADMIN", title: d.designation ?? "Super Admin", createdById: o.createdById, profile: { ...d, consents: reg.consents } as object, preferences: d.language ? { language: d.language } : {} } })
    : await createPendingUser(tx, { tenantId: tenant.id, email: reg.email, name: reg.name, role: "SUPER_ADMIN", title: d.designation ?? "Super Admin", createdById: o.createdById as string });
  await tx.tenant.update({ where: { id: tenant.id }, data: { primaryAdminId: user.id } });
  return { tenant, user };
}
