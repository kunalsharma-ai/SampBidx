"use client";
import { Suspense } from "react";
import { useParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { BarChart3, FileText, History, Inbox, PenSquare, ServerCog, Settings2, ShieldCheck } from "lucide-react";
import { Empty, PageHeader, Skeleton } from "@/components/ui";
import { useApi, useMe, canUse } from "@/lib/hooks";
import { AnalyticsPanel } from "./Analytics";
import { Composer } from "./Composer";
import { SuperConnections } from "./Connections";
import { Mailbox } from "./Mailbox";
import { PolicyPanel } from "./Policy";
import { MySettings } from "./Settings";
import { TemplatesPanel } from "./Templates";
import { ConnectionStatus, SectionNav, type MailLevel, type Overview, type Section } from "./common";

const SUBTITLE: Record<MailLevel, string> = {
  super: "Your organisation's SMTP connections, who may use them, templates, every email sent and how it performed.",
  manager: "Write and track email for your bids, and manage your email settings.",
  executive: "Write and track email for your work, and manage your email settings.",
};

/** Email workspace with sections. One page serves the Super, Manager and Executive workspaces; what shows depends on the Super Workspace's policy. */
export function EmailHub({ level }: { level: MailLevel }) {
  return <Suspense fallback={<Skeleton className="h-96" />}><Hub level={level} /></Suspense>;
}

function Hub({ level }: { level: MailLevel }) {
  const params = useParams<{ section?: string[] }>();
  const { data: me } = useMe();
  const { data: ov, mutate, error } = useApi<Overview>("/smtp", { refreshInterval: 30_000 });
  if (error) return <Empty icon={<ServerCog className="size-6" />} title="Email is not available" text={(error as Error).message} />;
  if (!ov || !me) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-12" /><Skeleton className="h-96" /></div>;
  const p = ov.policy;
  const isSuper = ov.level === "super";
  const canSend = canUse(me, "smtp", "edit");
  const sections: { key: Section; label: string; icon: React.ReactNode }[] = [];
  if (p.features.compose && canSend) sections.push({ key: "compose", label: "Compose", icon: <PenSquare className="size-4" /> });
  if (p.features.history || isSuper) sections.push({ key: "mailbox", label: "Email history", icon: <Inbox className="size-4" /> });
  sections.push({ key: "templates", label: "Templates", icon: <FileText className="size-4" /> });
  if (isSuper) {
    sections.push({ key: "connections", label: "SMTP configuration", icon: <ServerCog className="size-4" /> });
    sections.push({ key: "permissions", label: "SMTP permissions", icon: <ShieldCheck className="size-4" /> });
    if (canUse(me, "email_analytics", "view")) sections.push({ key: "analytics", label: "Analytics", icon: <BarChart3 className="size-4" /> });
  }
  if (p.features.history || isSuper) sections.push({ key: "logs", label: "Delivery logs", icon: <History className="size-4" /> });
  sections.push({ key: "settings", label: isSuper ? "My settings" : "Email & SMTP settings", icon: <Settings2 className="size-4" /> });

  const asked = params.section?.[0] as Section | undefined;
  const active = sections.find((s) => s.key === asked)?.key ?? sections[0].key;

  return (
    <div className="space-y-2">
      <PageHeader title="Email" subtitle={SUBTITLE[ov.level]} actions={<div className="flex items-center gap-2 text-xs"><span className="muted">{isSuper ? "Organisation SMTP" : "Sending through"}</span><ConnectionStatus c={isSuper ? ov.config : ov.sending} /></div>} />
      <SectionNav level={level} active={active} sections={sections} />
      <AnimatePresence mode="wait">
        <motion.div key={active} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
          {active === "compose" && <Composer ov={ov} reload={() => mutate()} />}
          {active === "mailbox" && <Mailbox level={ov.level} canSend={canSend} />}
          {active === "templates" && <TemplatesPanel />}
          {active === "connections" && <SuperConnections ov={ov} />}
          {active === "permissions" && <PolicyPanel />}
          {active === "analytics" && <AnalyticsPanel />}
          {active === "logs" && <Mailbox level={ov.level} mode="logs" canSend={canSend} />}
          {active === "settings" && <MySettings ov={ov} reload={() => mutate()} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
