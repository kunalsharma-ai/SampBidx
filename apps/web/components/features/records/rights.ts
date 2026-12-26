import { blockedAction, RECORD_KINDS, type RecordKind } from "@sampbidx/core";
import { canUse } from "@/lib/hooks";
import type { Me } from "@/lib/types";

/** Who sees the button. The server decides again for every single record. */
export function mayRemove(me: Me | undefined, kind: RecordKind): boolean {
  if (!me || blockedAction(me.access, kind)) return false;
  switch (kind) {
    case "client": return canUse(me, "clients", "full");
    case "vendor": return canUse(me, "vendors", "full");
    case "bid": return canUse(me, "bids", "full") && canUse(me, "rfqs", "full");
    case "user": return canUse(me, "users", "edit");
    case "team": return me?.level === "super";
    case "rate_card": return canUse(me, "rate_cards", "edit");
    case "terms": return canUse(me, "terms", "edit");
    case "contract": return canUse(me, "contracts", "full");
    case "vendor_request": return canUse(me, "procurement", "edit");
    case "purchase_order": return canUse(me, "procurement", "edit") && canUse(me, "view_costs");
    case "client_onboarding": return canUse(me, "client_onboarding", "full");
    case "vendor_onboarding": return canUse(me, "vendor_onboarding", "full");
    case "workflow": return canUse(me, "workflows", "full");
    case "report": return canUse(me, "reports", "edit");
    default: return !!me; // Own signatures and own designs belong to everybody
  }
}
export const mayPurge = (me: Me | undefined) => canUse(me, "permanent_delete");

/** What archiving means for this kind, in one or two sentences. */
export const ARCHIVE_TEXT: Partial<Record<RecordKind, string>> = {
  client: "It leaves every list and can no longer be chosen for new bids. Its bids and history stay.",
  vendor: "It leaves every list and receives no more requests. Its requests, costings, orders and prices stay.",
  bid: "It leaves every list, dashboard and report. Follow-ups and planned e-mails stop.",
  user: "The person is signed out and can no longer sign in. Their work stays and the place becomes free.",
  team: "Its people can still sign in and have no team until you give them another one. Bids and history stay.",
  workflow: "It stops running.",
  rate_card: "New bids no longer use its prices.",
};
export const one = (k: RecordKind) => RECORD_KINDS[k].one;
export const many = (k: RecordKind) => RECORD_KINDS[k].many;
