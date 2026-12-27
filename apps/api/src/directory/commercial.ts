import type { CompanyType } from "@prisma/client";
import { can, mayDo, type AuthUser } from "../common/context";

/** Commercial details of a company. The registered address is not one of them: it stands in public registers. */
export const TERMS_KEYS = ["taxId", "registrationNo", "billingAddress", "paymentTerms", "creditTerms"] as const;
const sides = (type: CompanyType | string) => [...(type !== "VENDOR" ? ["client_terms"] : []), ...(["VENDOR", "BOTH"].includes(type) ? ["vendor_terms"] : [])];
export const seesTerms = (u: AuthUser, type: CompanyType | string) => sides(type).some((f) => can(u, f));
export const editsTerms = (u: AuthUser, type: CompanyType | string) => sides(type).some((f) => mayDo(u, f, "edit"));
/** The same company with the commercial details left empty for people who may not see them. */
export function withoutTerms<T extends { type: CompanyType | string }>(u: AuthUser, c: T): T { return seesTerms(u, c.type) ? c : { ...c, ...Object.fromEntries(TERMS_KEYS.filter((k) => k in c).map((k) => [k, null])) }; }
