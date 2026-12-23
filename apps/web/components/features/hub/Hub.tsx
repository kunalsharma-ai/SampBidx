"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Building2, FileText, Inbox, LayoutDashboard, Kanban, List, Lock, ScrollText, Settings2, Truck } from "lucide-react";
import { Empty, PageHeader, Skeleton, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { HubDashboard } from "./Dashboard";
import { AllRecords, DocumentsPage, NewSubmissions, StatusBoard } from "./Lists";
import { RecordPage } from "./Record";
import { FormSettings, LogsPage } from "./Settings";
import { UnreadCount } from "./UnreadCount";
import { SIDES, useHubAccess, type HubAccess, type PageProps, type Side } from "./shared";

const TABS: { key: string; label: (s: Side) => string; icon: React.ReactNode; manage?: boolean; page: (p: PageProps) => React.ReactNode }[] = [
  { key: "dashboard", label: () => "Dashboard", icon: <LayoutDashboard className="size-4" />, page: (p) => <HubDashboard {...p} /> },
  { key: "new", label: () => "New submissions", icon: <Inbox className="size-4" />, page: (p) => <NewSubmissions {...p} /> },
  { key: "all", label: (s) => (s === "clients" ? "All clients" : "All vendors"), icon: <List className="size-4" />, page: (p) => <AllRecords {...p} /> },
  { key: "documents", label: () => "Documents", icon: <FileText className="size-4" />, page: (p) => <DocumentsPage {...p} /> },
  { key: "status", label: () => "Status", icon: <Kanban className="size-4" />, page: (p) => <StatusBoard {...p} /> },
  { key: "settings", label: () => "Form settings", icon: <Settings2 className="size-4" />, manage: true, page: (p) => <FormSettings {...p} /> },
  { key: "logs", label: () => "Logs", icon: <ScrollText className="size-4" />, manage: true, page: (p) => <LogsPage {...p} /> },
];
const LAST = "sbx-onboarding-side";
const lastSide = (): Side | null => { try { const v = localStorage.getItem(LAST); return SIDES.includes(v as Side) ? (v as Side) : null; } catch { return null; } };

function SideToggle({ base, side, tab, access }: { base: string; side: Side; tab: string; access: HubAccess }) {
  return (
    <nav aria-label="Side" className="inline-flex gap-1 rounded-(--radius-sm) border bg-(--surface-2) p-1">
      {SIDES.map((s) => {
        const a = access[s], on = s === side;
        const body = <>{a.state === "locked" ? <Lock className="size-4" /> : s === "clients" ? <Building2 className="size-4" /> : <Truck className="size-4" />}<span>{s === "clients" ? "New Clients" : "New Vendors"}</span>{a.unread > 0 && <UnreadCount n={a.unread} />}</>;
        const cls = "inline-flex items-center gap-2 rounded-[calc(var(--radius-sm)-4px)] px-4 py-2 text-sm font-bold";
        if (a.state === "locked") return <span key={s} aria-disabled title={a.reason ?? "Locked"} className={cx(cls, "cursor-not-allowed opacity-50")}>{body}</span>;
        const keep = TABS.find((t) => t.key === tab && (!t.manage || a.canManage))?.key ?? "dashboard";
        return <Link key={s} href={`${base}/onboarding/${s}/${keep}`} aria-current={on ? "true" : undefined} className={cx(cls, "transition-colors", on ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink) shadow-sm" : "hover:bg-(--surface-solid)")}>{body}</Link>;
      })}
    </nav>
  );
}
/**
 * Onboarding Hub, shared by the Super, Bid Manager and Bid Executive workspaces.
 * Addresses: /onboarding/{clients|vendors}/{page} and /onboarding/{clients|vendors}/{record id}.
 * /onboarding opens the side used last; /onboarding/{record id} is the address used before the Hub existed.
 */
export function OnboardingHub({ base, path }: { base: string; path: string[] }) {
  const router = useRouter();
  const { data: access, error } = useHubAccess();
  const side = SIDES.includes(path[0] as Side) ? (path[0] as Side) : null;
  const old = path[0] && !side ? path[0] : null;
  const { data: found, error: gone } = useApi<{ kind: string }>(old ? `/onboarding/submissions/${encodeURIComponent(old)}` : null, { shouldRetryOnError: false });
  useEffect(() => {
    if (side) { try { localStorage.setItem(LAST, side); } catch { /* private window */ } return; }
    if (old) { if (found) router.replace(`${base}/onboarding/${found.kind === "VENDOR" ? "vendors" : "clients"}/${old}`); return; }
    if (!access) return;
    const last = lastSide(), open = [last, ...SIDES].find((s): s is Side => !!s && access[s].state === "active") ?? "clients";
    router.replace(`${base}/onboarding/${open}/dashboard`);
  }, [side, old, found, access, base, router]);
  if (error || gone) return <Empty icon={<Lock className="size-6" />} title={gone ? "Record not available" : "Onboarding Hub is not available"} text={errorText(error ?? gone)} />;
  if (!access || !side) return <Skeleton className="h-64" />;
  const a = access[side];
  const tab = TABS.find((t) => t.key === (path[1] ?? "dashboard"));
  const p: PageProps = { base, side, access: a };
  return (
    <div>
      <PageHeader title="Onboarding Hub" subtitle="Finished client and vendor onboarding forms, with every answer and document. Review them, then add them to your lists." actions={<SideToggle base={base} side={side} tab={tab?.key ?? "all"} access={access} />} />
      {a.state === "locked" ? <div className="card"><Empty icon={<Lock className="size-6" />} title={side === "clients" ? "New Clients is locked" : "New Vendors is locked"} text={a.reason ?? undefined} /></div> : (
        <>
          <nav aria-label="Onboarding pages" className="scroll-thin mb-5 flex gap-1 overflow-x-auto border-b">
            {TABS.filter((t) => !t.manage || a.canManage).map((t) => {
              const on = tab ? t.key === tab.key : t.key === "all";
              return <Link key={t.key} href={`${base}/onboarding/${side}/${t.key}`} aria-current={on ? "page" : undefined} className={cx("-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold", on ? "border-(--accent)! text-(--accent)" : "border-transparent! muted hover:text-(--text)")}>{t.icon}<span>{t.label(side)}</span>{t.key === "new" && a.unread > 0 && <UnreadCount n={a.unread} />}</Link>;
            })}
          </nav>
          {!tab ? <RecordPage key={path[1]} {...p} id={path[1]} /> : tab.manage && !a.canManage ? <Empty icon={<Lock className="size-6" />} title="Not available" text="Your workspace cannot manage form connections." /> : tab.page(p)}
        </>
      )}
    </div>
  );
}
