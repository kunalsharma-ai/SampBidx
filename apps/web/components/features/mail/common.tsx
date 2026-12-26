"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { AlertTriangle, CheckCircle2, CircleDashed, Clock, Hourglass, KeyRound, PauseCircle, Unplug, XCircle } from "lucide-react";
import { Badge } from "@/components/ui";
import { cx } from "@/lib/format";
import { APP } from "@/lib/routing";
import type { MailPurpose, SmtpProviderPreset } from "@sampbidx/core";

export type MailLevel = "super" | "admin" | "member";
export interface Connection {
  id: string; scope: "ORG" | "WORKSPACE" | "USER" | "PLATFORM"; name: string; provider: string; status: string; active: boolean; isDefault: boolean;
  host?: string; port?: number; encryption?: string; authEnabled?: boolean; username?: string | null; hasPassword?: boolean; hidden?: boolean;
  fromName: string; fromEmail: string; replyTo: string | null; defaultCc: string[]; defaultBcc: string[]; signatureHtml: string | null;
  providerDailyLimit?: number; providerPerMinute?: number; timeoutSec?: number; fallbackOrder?: number | null; workspaceId?: string | null;
  lastTestedAt: string | null; lastError?: string | null; authType?: string; oauthProvider?: string | null; oauthClientId?: string | null; oauthTenant?: string | null; oauthAccount?: string | null; oauthSignedIn?: boolean; hasClientSecret?: boolean;
  lastAcceptedAt?: string | null; lastFailedAt?: string | null; lastFailure?: string | null;
  eventsConnected?: boolean; eventsUrl?: string; usable?: boolean; source?: string;
  owner?: { id: string; name: string; email: string } | null; workspace?: { id: string; name: string; kind?: string } | null; last7?: Record<string, number>;
}
export interface CheckStep { key: "connection" | "encryption" | "sign_in"; ok: boolean | null; detail?: string }
export interface Check { ok: boolean; error?: string | null; steps?: CheckStep[] }
const STEP: Record<CheckStep["key"], string> = { connection: "Reach the server", encryption: "Encrypted connection", sign_in: "Sign in" };

/** What the last connection test did, step by step. */
export function CheckResult({ r }: { r: Check }) {
  return (
    <div className="space-y-3">
      <ul className="space-y-2">{(r.steps ?? []).map((s) => (
        <li key={s.key} className="flex items-start gap-3 rounded-(--radius-sm) border p-3 text-sm">
          {s.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-(--ok)" /> : s.ok === null ? <CircleDashed className="mt-0.5 size-4 shrink-0 muted" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-(--bad)" />}
          <div className="min-w-0"><b>{STEP[s.key]}</b>{s.detail && <div className="break-words text-xs muted" data-no-translate>{s.detail}</div>}</div>
        </li>
      ))}</ul>
      {r.ok ? <p className="text-sm">The server accepts SampBidX. This does not send anything: use the test email to check that messages arrive.</p> : <p className="break-words text-sm text-(--bad)" data-no-translate>{r.error}</p>}
    </div>
  );
}
export interface Limits { daily: number; monthly: number; perUserDaily: number; perWorkspaceDaily: number; perMinute: number; maxRecipients: number; maxAttachmentMb: number; maxScheduled: number }
export interface Features { compose: boolean; schedule: boolean; attachments: boolean; templates: boolean; history: boolean }
export interface EffPolicy { level: MailLevel; mode: "ORG_ONLY" | "PERSONAL" | "CHOOSE"; personalEntitled: boolean; canConfigurePersonal: boolean; canEditPersonal: boolean; canDeletePersonal: boolean; showOrgDetails: boolean; features: Features; suspended: string | null; limits: Limits }
export interface Usage { orgToday: number; orgMonth: number; mineToday: number; workspaceToday: number; scheduled: number }
export interface Overview {
  level: MailLevel; policy: EffPolicy; config: Connection | null; organisation: Connection | null; personal: Connection[]; sending: Connection | null;
  settings: { source: "ORG" | "PERSONAL"; signatureHtml: string | null; replyTo: string | null; confirmBeforeSend: boolean; copyToMe?: boolean }; usage: Usage;
  providers: SmtpProviderPreset[]; canConfigure: boolean;
  oauth: { redirectUri: string; providers: Record<string, { name: string; console: string; smtp: { host: string }; imap: { host: string } }> };
}
export interface Message {
  id: string; to: string[]; cc: string[]; bcc: string[]; subject: string; kind: string; status: string; error: string | null; createdAt: string; sentAt: string | null; scheduledAt: string | null;
  deliveredAt: string | null; bouncedAt: string | null; openedAt: string | null; fromEmail: string | null; fromName: string | null; configScope: string | null; provider: string | null; attempts: number; nextAttemptAt: string | null;
  senderName?: string | null; secret: boolean; html?: string | null; /** The message as the recipient sees it */ view?: string | null; text?: string | null; replyTo: string | null; attachmentIds: string[]; events: { type: string; at: string; detail?: string; source?: string; recipient?: string }[];
  smtpResponse: string | null; messageId: string | null; sentById: string | null; source: string | null; configId: string | null; signatureHtml: string | null;
  attachments?: { id: string; name: string; mime: string; size: number }[]; sender?: { name: string; email: string } | null;
  starred?: boolean; archived?: boolean; bidId?: string | null; bid?: { id: string; ref: string; title: string; client: { id: string; name: string } } | null; purpose?: MailPurpose | null; conversationId?: string | null;
  templateKey?: string | null; templateId?: string | null;
  followUp?: { on?: boolean | null; at?: string | null; template?: string | null; assigneeId?: string | null; chain?: "continue" | "new" | null } | null;
}

export const CONNECTION_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "neutral" | "info"; icon: typeof CheckCircle2 }> = {
  CONNECTED: { label: "Connected", tone: "ok", icon: CheckCircle2 },
  NOT_TESTED: { label: "Pending verification", tone: "warn", icon: Hourglass },
  ERROR: { label: "Connection failed", tone: "bad", icon: AlertTriangle },
  AUTH_FAILED: { label: "Authentication failed", tone: "bad", icon: KeyRound },
  DISCONNECTED: { label: "Disconnected", tone: "neutral", icon: Unplug },
  SUSPENDED: { label: "Temporarily suspended", tone: "warn", icon: PauseCircle },
};
export function ConnectionStatus({ c, className }: { c: Pick<Connection, "status" | "active"> | null; className?: string }) {
  if (!c) return <Badge className={className}><Unplug className="size-3.5" />Not connected</Badge>;
  if (!c.active) return <Badge className={className}><PauseCircle className="size-3.5" />Switched off</Badge>;
  const s = CONNECTION_STATUS[c.status] ?? CONNECTION_STATUS.NOT_TESTED;
  return <Badge tone={s.tone} className={className}><s.icon className="size-3.5" />{s.label}</Badge>;
}

export const MESSAGE_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "neutral" | "info" | "accent"; hint: string }> = {
  DRAFT: { label: "Draft", tone: "neutral", hint: "Not sent" },
  SCHEDULED: { label: "Scheduled", tone: "info", hint: "Goes out at the scheduled time" },
  QUEUED: { label: "Queued", tone: "info", hint: "Waiting to be sent" },
  SENDING: { label: "Sending", tone: "info", hint: "Being handed to the mail server" },
  RETRYING: { label: "Retrying", tone: "warn", hint: "A temporary problem; SampBidX tries again automatically" },
  SENT: { label: "Accepted", tone: "accent", hint: "The SMTP server accepted the message. Delivery is confirmed only by provider events." },
  DELIVERED: { label: "Delivered", tone: "ok", hint: "The provider reported delivery to the recipient's server" },
  BOUNCED: { label: "Bounced", tone: "bad", hint: "The recipient's server rejected the message" },
  FAILED: { label: "Failed", tone: "bad", hint: "Not sent" },
  CANCELLED: { label: "Cancelled", tone: "neutral", hint: "Will not be sent" },
};
export function MessageStatus({ s }: { s: string }) {
  const m = MESSAGE_STATUS[s] ?? { label: s, tone: "neutral" as const, hint: "" };
  return <span title={m.hint}><Badge tone={m.tone}>{s === "RETRYING" ? <Clock className="size-3" /> : s === "FAILED" || s === "BOUNCED" ? <XCircle className="size-3" /> : null}{m.label}</Badge></span>;
}

export const SCOPE_LABEL: Record<string, string> = { ORG: "Organisation", WORKSPACE: "Team", USER: "Personal", PLATFORM: "Platform", ENV: "Server" };
export const KIND_LABEL: Record<string, string> = { COMPOSED: "Composed", ACCOUNT: "Account", TEST: "Test", NOTIFICATION: "Notification", QUOTATION: "Quotation", FOLLOW_UP: "Follow-up", REPORT: "Report", VENDOR_RFQ: "Vendor request", VENDOR_PO: "Purchase order", VENDOR_REMINDER: "Vendor reminder" };

export type Section = "compose" | "mailbox" | "templates" | "connections" | "permissions" | "analytics" | "logs" | "settings";
export function SectionNav({ active, sections }: { active: Section; sections: { key: Section; label: string; icon: ReactNode; badge?: number }[] }) {
  return (
    <nav className="scroll-thin -mx-1 mb-6 flex gap-1 overflow-x-auto rounded-(--radius) border bg-(--surface-2) p-1" aria-label="Email sections">
      {sections.map((s) => (
        <Link key={s.key} href={`${APP}/email/${s.key}`} className={cx("relative flex shrink-0 items-center gap-2 rounded-[calc(var(--radius)-4px)] px-3.5 py-2 text-sm font-semibold transition-colors", active === s.key ? "text-(--text)" : "muted hover:text-(--text)")}>
          {active === s.key && <motion.span layoutId="mail-section" className="absolute inset-0 rounded-[calc(var(--radius)-4px)] bg-(--surface-solid) shadow-sm ring-1 ring-(--border)" transition={{ type: "spring", stiffness: 480, damping: 36 }} />}
          <span className="relative flex items-center gap-2">{s.icon}{s.label}{!!s.badge && <span className="rounded-full bg-(--accent) px-1.5 text-[0.65rem] font-bold text-(--accent-ink)">{s.badge}</span>}</span>
        </Link>
      ))}
    </nav>
  );
}

export function Stat({ label, value, sub, tone, icon }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string; icon?: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="card relative overflow-hidden p-4">
      <div className="absolute -end-6 -top-6 size-20 rounded-full opacity-15 blur-xl" style={{ background: tone ?? "var(--accent)" }} />
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide muted">{icon}{label}</div>
      <div className="mt-1 text-2xl font-extrabold tracking-tight" style={tone ? { color: tone } : undefined}>{value}</div>
      {sub && <div className="mt-0.5 text-xs muted">{sub}</div>}
    </motion.div>
  );
}

/** "12 of 100 today" bar. */
export function QuotaBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs"><span className="font-semibold">{label}</span><span className="muted">{limit > 0 ? `${used} of ${limit}` : `${used} · no limit`}</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-(--surface-2)"><motion.div className="h-full rounded-full" initial={{ width: 0 }} animate={{ width: `${limit > 0 ? pct : 4}%` }} style={{ background: pct > 90 ? "var(--bad)" : pct > 70 ? "var(--warn)" : "var(--accent)" }} /></div>
    </div>
  );
}

export const splitList = (s: string) => s.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
export const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
