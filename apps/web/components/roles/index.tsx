"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { Bell, Building2, CalendarClock, ChartNoAxesCombined, Database, FileText, FileUp, Inbox, LifeBuoy, Mail, Plug, Settings2, ShieldCheck, Store, Trophy, UsersRound, WalletCards, WandSparkles, type LucideIcon } from "lucide-react";
import type { PropName } from "@/lib/sections";
import { cx } from "@/lib/format";

/** The sign of each section. One drawing style in the whole application, in the colour of the role. */
const SIGN: Record<PropName, LucideIcon> = {
  bids: FileText, vendors: Store, clients: Building2, analytics: ChartNoAxesCombined, import: FileUp, database: Database, team: UsersRound, settings: Settings2, security: ShieldCheck,
  mail: Mail, studio: WandSparkles, plans: WalletCards, help: LifeBuoy, bell: Bell, link: Plug, empty: Inbox, time: CalendarClock, trophy: Trophy,
};
/** The sign of a section on its tile. Decoration only, so screen readers skip it. */
export function Prop({ name, size = 44, className }: { name: PropName; size?: number; className?: string }) {
  const Icon = SIGN[name];
  return <span aria-hidden className={cx("pic", className)} style={{ width: size, height: size }}><Icon /></span>;
}

/** The coloured head of a dashboard. A theme of the organisation or a running event takes it over (stage-wear). */
export function Stage({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("role-stage", className)}>{children}</section>;
}
export function StageLink({ href, main, icon, children }: { href: string; main?: boolean; icon?: ReactNode; children: ReactNode }) {
  return <Link href={href} className={cx("stage-btn", main ? "main" : "line")}>{icon}{children}</Link>;
}
