import { BarChart3, Boxes, Building2, ClipboardList, Handshake, Inbox, Layers, ReceiptText, Send, ShieldCheck, Stamp, type LucideIcon } from "lucide-react";

/** The sign of every step of a bid, for the Console. */
export const STEP_ICON: Record<string, LucideIcon> = { rfq: Inbox, bids: ClipboardList, partners: Handshake, quotation: ReceiptText, approval: Stamp, followup: Send, analytics: BarChart3, c_clients: Building2, c_plans: Layers, c_access: ShieldCheck, c_health: Boxes };
