/** Bid lifecycle (spec sections 13 and 50). Transitions are enforced by the API. */
export const BID_STATUSES = [
  "draft", "under_analysis", "procurement_pending", "quotation_prepared", "approval_pending", "approved",
  "scheduled", "quotation_sent", "awaiting_response", "negotiation", "revised",
  "won", "partially_won", "lost", "on_hold", "cancelled", "no_bid", "expired", "converted_to_project",
] as const;
export type BidStatus = (typeof BID_STATUSES)[number];

export const BID_STATUS_LABELS: Record<BidStatus, string> = {
  draft: "Draft", under_analysis: "Under analysis", procurement_pending: "Procurement pending", quotation_prepared: "Quotation prepared",
  approval_pending: "Approval pending", approved: "Approved", scheduled: "Scheduled", quotation_sent: "Quotation sent",
  awaiting_response: "Awaiting response", negotiation: "Negotiation", revised: "Revised", won: "Won", partially_won: "Partially won",
  lost: "Lost", on_hold: "On hold", cancelled: "Cancelled", no_bid: "No bid", expired: "Expired", converted_to_project: "Converted to project",
};

const T: Partial<Record<BidStatus, BidStatus[]>> = {
  draft: ["under_analysis", "procurement_pending", "quotation_prepared", "on_hold", "cancelled", "no_bid"],
  under_analysis: ["draft", "procurement_pending", "quotation_prepared", "on_hold", "cancelled", "no_bid"],
  procurement_pending: ["under_analysis", "quotation_prepared", "on_hold", "cancelled"],
  quotation_prepared: ["approval_pending", "under_analysis", "on_hold", "cancelled"],
  approval_pending: ["approved", "quotation_prepared"], // approve or return for revision (via approvals endpoint)
  approved: ["scheduled", "quotation_sent", "quotation_prepared"],
  scheduled: ["quotation_sent", "approved"],
  quotation_sent: ["awaiting_response", "negotiation", "won", "partially_won", "lost", "on_hold", "expired"],
  awaiting_response: ["negotiation", "won", "partially_won", "lost", "on_hold", "expired"],
  negotiation: ["revised", "won", "partially_won", "lost", "on_hold"],
  revised: ["quotation_prepared"],
  on_hold: ["under_analysis", "quotation_prepared", "awaiting_response", "cancelled"],
  won: ["converted_to_project"],
  partially_won: ["converted_to_project"],
  expired: ["revised", "lost"],
};

export function canTransition(from: BidStatus, to: BidStatus): boolean {
  return (T[from] ?? []).includes(to);
}

/** Statuses that need commercial approval to have been granted. */
export const REQUIRES_APPROVAL: BidStatus[] = ["approved", "scheduled", "quotation_sent"];
/** Once a quotation is in any of these states its pricing snapshot is immutable. */
export const LOCKED_PRICING: BidStatus[] = ["approved", "scheduled", "quotation_sent", "awaiting_response", "won", "partially_won", "lost", "converted_to_project"];

export const BID_CATEGORIES = {
  quantitative: "Quantitative",
  qualitative: "Qualitative",
  mixed: "Both — Quantitative and Qualitative",
  other: "Other Industries",
} as const;
export type BidCategory = keyof typeof BID_CATEGORIES;
