"use client";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Briefcase, Check, Copy, Eye, EyeOff, Handshake, KeyRound, Link2, UserRound, type LucideIcon } from "lucide-react";
import { AnimatedNumber, Badge, Button, useToast } from "@/components/ui";
import { cx } from "@/lib/format";
import type { ExtSide, ExtState } from "@sampbidx/core";

export type SideKey = "clients" | "vendors";
export const sideOf = (k: SideKey): ExtSide => (k === "clients" ? "CLIENT" : "VENDOR");
export const FEATURE_OF: Record<SideKey, string> = { clients: "client_workspaces", vendors: "vendor_workspaces" };
/** The words that differ between the two sides, so that every page is written once. */
export const WORDS: Record<SideKey, { title: string; one: string; company: string; manager: string; create: string; requests: string; quotations: string; decided: string; open: string; icon: LucideIcon; text: string }> = {
  clients: { title: "Client Workspace Management", one: "Client Workspace", company: "client", manager: "Account manager", create: "Create Client Workspace", requests: "RFQs received", quotations: "Quotations sent", decided: "Quotations accepted", open: "Pending client approvals", icon: Briefcase, text: "Portals in which clients send requests, answer quotations and follow their projects." },
  vendors: { title: "Vendor Workspace Management", one: "Vendor Workspace", company: "vendor", manager: "Vendor manager", create: "Create Vendor Workspace", requests: "RFQs distributed", quotations: "Quotations received", decided: "Awarded projects", open: "Quotations pending", icon: Handshake, text: "Portals in which vendors receive requests, send quotations and confirm awarded projects." },
};
export const STATE_TONE: Record<ExtState, "ok" | "warn" | "bad" | "info" | "neutral"> = { ACTIVE: "ok", PENDING: "warn", SCHEDULED: "info", SUSPENDED: "bad", EXPIRED: "bad", REVOKED: "neutral" };

export interface Person { id: string; name: string; email: string; username: string; jobTitle: string | null; phone: string | null; preset: string; permissions: string[]; status: "ACTIVE" | "LOCKED"; paused: boolean; mustChangePassword: boolean; tempPasswordExpiresAt: string | null; mfaEnabled: boolean; invitedAt: string | null; inviteOpenedAt: string | null; activatedAt: string | null; lastLoginAt: string | null; sessions: number; createdAt: string }
export interface Part { key: string; name: string; text: string; module?: string }
export interface Sets { modules: Part[]; permissions: Part[]; presets: { key: string; name: string; permissions: string[] }[]; mfa: Record<string, string> }
export interface Credentials { url: string; username: string; password: string | null; invitation?: { sent: boolean; to: string; expiresAt: string | null; error: string | null } | null }

export async function copyText(t: string) {
  try { await navigator.clipboard.writeText(t); return true; } catch { const a = document.createElement("textarea"); a.value = t; a.style.position = "fixed"; a.style.opacity = "0"; document.body.appendChild(a); a.select(); const ok = document.execCommand("copy"); a.remove(); return ok; }
}
export function CopyButton({ text, what, size = "sm" }: { text: string; what: string; size?: "sm" | "md" }) {
  const toast = useToast(); const [done, setDone] = useState(false);
  return <Button type="button" size={size} variant="outline" aria-label={`Copy ${what}`} icon={done ? <Check className="size-4 text-(--ok)" /> : <Copy className="size-4" />} onClick={async () => { const ok = await copyText(text); toast(ok ? { tone: "ok", text: "Copied" } : { tone: "bad", text: "Copying is not possible in this browser. Mark the text and copy it." }); if (ok) { setDone(true); setTimeout(() => setDone(false), 1600); } }}>Copy</Button>;
}

/** Address, username and, right after it was made, the password. The password is nowhere else afterwards. */
export function CredentialRows({ c, typed }: { c: Credentials; /** The password was typed by the person, who knows it */ typed?: boolean }) {
  const [show, setShow] = useState(false);
  const row = (I: LucideIcon, label: string, value: string, extra?: ReactNode) => <li className="flex flex-wrap items-center gap-3 p-3.5"><span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-(--surface-solid) text-(--accent) shadow-sm"><I className="size-4" /></span><span className="min-w-0 flex-1 basis-52"><span className="block text-xs muted">{label}</span><span className="block font-bold wrap-anywhere" data-no-translate>{value}</span></span><span className="flex gap-2">{extra}</span></li>;
  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-2xl border bg-(--surface-2)">
        {row(Link2, "Login address", c.url, <CopyButton text={c.url} what="the login address" />)}{row(UserRound, "Username", c.username, <CopyButton text={c.username} what="the username" />)}
        {c.password && row(KeyRound, "Temporary password", show ? c.password : "•".repeat(12), <><Button type="button" size="sm" variant="outline" aria-label={show ? "Hide password" : "Show password"} icon={show ? <EyeOff className="size-4" /> : <Eye className="size-4" />} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</Button><CopyButton text={c.password} what="the password" /></>)}
      </ul>
      {c.password ? <p className="rounded-xl bg-[color-mix(in_oklab,var(--warn)_12%,transparent)] p-3 text-sm">This password is shown only now. Copy it before you close this window. It has to be changed at the first sign-in.</p> : typed && <p className="text-sm muted">The password you typed is not shown again. It has to be changed at the first sign-in.</p>}
      {c.invitation && (c.invitation.sent ? <p className="rounded-xl bg-[color-mix(in_oklab,var(--ok)_12%,transparent)] p-3 text-sm">An invitation was sent to <b data-no-translate>{c.invitation.to}</b>. It has a one-time link to choose a password, never the password itself.</p> : <p role="alert" className="rounded-xl bg-[color-mix(in_oklab,var(--bad)_10%,transparent)] p-3 text-sm">The invitation could not be sent: <span>{c.invitation.error}</span></p>)}
    </div>
  );
}

/** A figure on the coloured head of a page. */
export function HeadFigure({ value, label, onClick, on }: { value: number; label: string; onClick?: () => void; on?: boolean }) {
  const inner = <><span className="block text-2xl font-extrabold tabular-nums leading-none sm:text-3xl"><AnimatedNumber value={value} /></span><span className="mt-1.5 block text-xs leading-snug text-white/85">{label}</span></>;
  return onClick ? <button type="button" aria-pressed={on} onClick={onClick} className={cx("xw-fig", on && "xw-on")}>{inner}</button> : <div className="xw-fig">{inner}</div>;
}
export function Head({ side, title, text, actions, children }: { side: "clients" | "vendors" | "both"; title: ReactNode; text?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="xw-head" data-side={side}><i aria-hidden className="xw-orb" /><i aria-hidden className="xw-orb xw-orb2" />
      <div className="relative flex flex-wrap items-center justify-between gap-5"><div className="min-w-0 max-w-2xl flex-1 basis-72"><h1 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">{title}</h1>{text && <div className="mt-2 text-sm text-white/90">{text}</div>}</div>{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}</div>
      {children && <div className="relative mt-6 grid grid-cols-[repeat(auto-fill,minmax(8.25rem,1fr))] gap-2.5">{children}</div>}
    </header>
  );
}
/** White on a coloured head */
export function HeadButton({ children, icon, solid, ...p }: { children: ReactNode; icon?: ReactNode; solid?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) { return <button type="button" {...p} className={cx("xw-btn", solid && "xw-solid", p.className)}>{icon}<span className="min-w-0">{children}</span></button>; }

export function StateBadge({ state, label }: { state: ExtState; label: string }) { return <Badge tone={STATE_TONE[state]}>{label}</Badge>; }
export const toneVar = (c: string) => ({ "--tone": c }) as CSSProperties;

/** What somebody may do: a ready set, or single permissions. Switched-off modules are named, because they cut every permission. */
export function PermissionPicker({ sets, modules, preset, permissions, onChange, mine }: { sets: Pick<Sets, "permissions" | "presets">; modules: string[]; preset: string; permissions: string[]; onChange: (preset: string, permissions: string[]) => void; /** Nobody gives more than they have */ mine?: string[] }) {
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x)); const usual = sets.presets.find((p) => p.key === preset);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Role in the workspace">{sets.presets.filter((p) => !mine || p.permissions.every((k) => mine.includes(k) || !sets.permissions.some((x) => x.key === k))).map((p) => <button key={p.key} type="button" aria-pressed={preset === p.key} onClick={() => onChange(p.key, p.permissions)} className="xw-chip">{p.name}</button>)}</div>
      <ul className="grid gap-2 sm:grid-cols-2">{sets.permissions.map((p) => { const on = permissions.includes(p.key), off = !!p.module && !modules.includes(p.module), no = !!mine && !mine.includes(p.key) && !on; return <li key={p.key}><label className={cx("flex h-full cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm transition-colors", on && !off && "border-(--accent) bg-[color-mix(in_oklab,var(--accent)_7%,transparent)]", (off || no) && "opacity-60")}><input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-(--accent)" checked={on} disabled={no} onChange={(e) => onChange(preset, e.target.checked ? [...permissions, p.key] : permissions.filter((k) => k !== p.key))} /><span className="min-w-0"><b className="block">{p.name}</b><span className="text-xs muted">{off ? "This part of the workspace is switched off" : p.text}</span></span></label></li>; })}</ul>
      {usual && !same(usual.permissions.filter((k) => sets.permissions.some((x) => x.key === k)), permissions) && <p className="text-xs muted">Changed for this person. Choose the role again to go back to its usual permissions.</p>}
    </div>
  );
}
