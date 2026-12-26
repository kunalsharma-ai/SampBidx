import { MessageSquareHeart, Unlock, Calculator, CalendarCheck, Scale, Box, Building2, ChartColumn, CheckCircle2, FileText, Gauge, History, Inbox, Layers, Lock, Mail, Palette, Percent, Plug, Repeat, Send, Settings, Shield, Shuffle, Tag, TrendingUp, Truck, UserPlus, Users, Zap, Star, Globe, Briefcase, Calendar, Bell, Bot, Database, LucideIcon } from "lucide-react";
import { AppMark } from "@/components/brand/AppBrand";
import { SAMP_APPS, type SampApp } from "./apps";

const isApp = (k?: string): k is SampApp => (SAMP_APPS as readonly string[]).includes(k ?? "");

export const ICONS: Record<string, LucideIcon> = {
  "message-square-heart": MessageSquareHeart, unlock: Unlock, calculator: Calculator, "calendar-check": CalendarCheck, scale: Scale, box: Box, building: Building2, chart: ChartColumn, "check-circle": CheckCircle2, "file-text": FileText, gauge: Gauge, history: History, inbox: Inbox,
  layers: Layers, lock: Lock, mail: Mail, palette: Palette, percent: Percent, plug: Plug, repeat: Repeat, send: Send, settings: Settings, shield: Shield,
  shuffle: Shuffle, tag: Tag, "trending-up": TrendingUp, truck: Truck, "user-plus": UserPlus, users: Users, zap: Zap, star: Star, globe: Globe,
  briefcase: Briefcase, calendar: Calendar, bell: Bell, bot: Bot, database: Database,
};
/** `feature` is the key of the feature: the connected applications show their own logo instead of an icon. */
export function FeatureIcon({ name, feature, className }: { name: string; feature?: string; className?: string }) {
  if (isApp(feature)) return <AppMark app={feature} size={24} />;
  const I = ICONS[name] ?? Box;
  return <I className={className ?? "size-4"} />;
}
