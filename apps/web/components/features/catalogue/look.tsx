"use client";
import { AppMark } from "@/components/brand/AppBrand";
import { sampApp } from "@/lib/apps";
import { BadgeCheck, Blocks, Boxes, BriefcaseBusiness, Building2, Calculator, ChartColumn, ChartPie, Clapperboard, Cloud, CodeXml, Factory, FileCheck2, FlaskConical, Globe, GraduationCap, HardHat, Headset, HeartPulse, Landmark, Layers3, Leaf, Megaphone, MessagesSquare, Package, Palette, Plane, Receipt, RadioTower, Rocket, Route, Scale, Shapes, ShieldCheck, ShoppingCart, Sparkles, Target, Truck, Users, UsersRound, Workflow, Wrench, type LucideIcon } from "lucide-react";
import type { CatalogueEntry, EnabledEntry } from "@sampbidx/core";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";

/** The pictures an entry can have. The Console chooses one by its name; an unknown name gets the general one. */
export const CATALOGUE_ICONS: Record<string, LucideIcon> = {
  "chart-column": ChartColumn, megaphone: Megaphone, "code-xml": CodeXml, calculator: Calculator, boxes: Boxes, "briefcase-business": BriefcaseBusiness, "heart-pulse": HeartPulse, "hard-hat": HardHat, "graduation-cap": GraduationCap, "users-round": UsersRound, workflow: Workflow, headset: Headset, "chart-pie": ChartPie, factory: Factory, truck: Truck, scale: Scale, clapperboard: Clapperboard,
  "shopping-cart": ShoppingCart, "radio-tower": RadioTower, "shield-check": ShieldCheck, "flask-conical": FlaskConical, "building-2": Building2, shapes: Shapes, sparkles: Sparkles, users: Users, route: Route, "messages-square": MessagesSquare, globe: Globe, "file-check-2": FileCheck2, target: Target, receipt: Receipt, landmark: Landmark, leaf: Leaf, plane: Plane, rocket: Rocket, palette: Palette, cloud: Cloud, wrench: Wrench, package: Package, blocks: Blocks, "layers-3": Layers3, "badge-check": BadgeCheck,
};
export const TONES = ["#1D4ED8", "#0284C7", "#2563EB", "#4F46E5", "#7C3AED", "#C026D3", "#DB2777", "#DC2626", "#C2410C", "#A16207", "#0F766E", "#0D9488", "#475569", "#1E3A8A"];
type Look = Pick<CatalogueEntry, "data"> & Partial<Pick<CatalogueEntry, "kind" | "name">>;
export const toneOf = (e: Look | undefined): React.CSSProperties => ({ "--tone": e?.data.accent ?? "var(--accent)" }) as React.CSSProperties;
export function EntryIcon({ e, size = 46, className }: { e: Look; size?: number; className?: string }) {
  const Icon = CATALOGUE_ICONS[e.data.icon ?? ""] ?? Shapes;
  // eslint-disable-next-line @next/next/no-img-element
  if (e.data.logo) return <span aria-hidden className={cx("grid shrink-0 place-items-center overflow-hidden rounded-[15px] border bg-white p-1", className)} style={{ width: size, height: size }}><img src={e.data.logo} alt="" className="max-h-full max-w-full object-contain" /></span>;
  const app = e.kind === "PRODUCT" && e.name ? sampApp(e.name) : null; if (app) return <AppMark app={app} size={size} tile className={className} />;
  return <span aria-hidden className={cx("cat-icon", className)} style={{ width: size, height: size, ...toneOf(e) }}><Icon style={{ width: size * 0.52, height: size * 0.52 }} strokeWidth={2} /></span>;
}
export type Catalogue = { canAdd: boolean; canManage: boolean; entries: EnabledEntry[] };
/** What this organisation may use now. Asked again whenever somebody comes back to the page, because the Console can change it at any time. */
export const useCatalogue = (on = true) => useApi<Catalogue>(on ? "/catalogue" : null, { dedupingInterval: 5_000, revalidateOnFocus: true });
export const nameOf = (entries: CatalogueEntry[], key: string) => entries.find((e) => e.key === key)?.name ?? key;
