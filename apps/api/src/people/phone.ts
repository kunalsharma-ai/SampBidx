import type { Prisma } from "@prisma/client";
import { sanitizeProfile } from "@sampbidx/core";
import type { AuthUser } from "../common/context";
import type { NotifyService } from "../notifications/notify.service";

export const OWN_PHONE = { personal: { select: { ownPhone: true, data: true } } } satisfies Prisma.UserInclude;

/** The phone number for administrators: one they entered is theirs to see, one the person entered only when the person shares it. */
export function phoneFor(x: { phone: string | null; personal?: { ownPhone: boolean; data: Prisma.JsonValue } | null }): { phone: string | null; phonePrivate: boolean } {
  const kept = !!x.phone && !!x.personal?.ownPhone && sanitizeProfile(x.personal.data).visibility.phone === "ME";
  return { phone: kept ? null : x.phone, phonePrivate: !!x.personal?.ownPhone };
}

const DETAILS = { name: "name", title: "designation", department: "department", employeeCode: "employee ID", phone: "phone number" } as const;
type Details = Partial<Record<keyof typeof DETAILS, unknown>>;
/** Nobody changes a person's details silently: they are told by whom and what. */
export async function tellChanged(notify: NotifyService, by: AuthUser, id: string, before: Details, after: Details) {
  const what = (Object.keys(DETAILS) as (keyof typeof DETAILS)[]).filter((k) => after[k] !== undefined && (after[k] ?? "") !== (before[k] ?? "")).map((k) => DETAILS[k]);
  if (what.length && id !== by.id) await notify.send([id], { category: "announcement", type: "profile.changed", params: { from: by.name, what: what.join(", ") }, link: "/profile", tenantId: by.tenantId, priority: "high" });
}
