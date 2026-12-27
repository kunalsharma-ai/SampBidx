"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { HUB_PRIORITIES, HUB_STATUSES, countryName, hubStatusLabel, type HubPriority, type OnboardingKind } from "@sampbidx/core";
import { Badge, Button, Select, errorText, useToast } from "@/components/ui";
import { useApi } from "@/lib/hooks";

export type Side = "clients" | "vendors";
export const SIDES: Side[] = ["clients", "vendors"];
export const kindOf = (s: Side): OnboardingKind => (s === "clients" ? "CLIENT" : "VENDOR");
export interface SideAccess { state: "active" | "locked"; reason: string | null; level: string; unread: number; canManage: boolean; canAdd: boolean }
export interface HubAccess { clients: SideAccess; vendors: SideAccess; unread: number }
export const useHubAccess = (on = true) => useApi<HubAccess>(on ? "/onboarding/access" : null, { refreshInterval: 60_000 });

/** What every Hub page receives. */
export interface PageProps { base: string; side: Side; access: SideAccess }
export const sideUrl = (p: { base: string; side: Side }, path = "") => `${p.base}/onboarding/${p.side}${path ? `/${path}` : ""}`;
export const fileHref = (side: Side, id: string, inline = false) => `/api/onboarding/${side}/documents/${id}/file${inline ? "?inline=1" : ""}`;

export interface Row {
  id: string; ref: string; formRef: string | null; name: string; contactName: string | null; email: string | null; country: string | null; services: string[]; status: string; priority: HubPriority; source: string;
  unread: boolean; assigneeId: string | null; assignee: string | null; followUpAt: string | null; documents: number; duplicates: number; receivedAt: string; updatedAt: string;
}
export interface Paged<T> { total: number; page: number; pages: number; items: T[] }
export interface Options { countries: string[]; services: string[]; assignees: { id: string; name: string }[]; people: { id: string; name: string }[] }

export const place = (c: string | null) => (!c ? "—" : /^[A-Z]{2}$/.test(c) ? countryName(c) : c);
export const PRIORITY_LABEL: Record<HubPriority, string> = { LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent" };
export const overdue = (d: string | null, status: string) => !!d && d.slice(0, 10) <= new Date().toISOString().slice(0, 10) && !["ADDED", "REJECTED", "DUPLICATE"].includes(status);

export function HubStatusBadge({ status, side }: { status: string; side: Side }) {
  return <Badge tone={HUB_STATUSES.find((s) => s.key === status)?.tone ?? "neutral"}>{hubStatusLabel(status, kindOf(side))}</Badge>;
}
export function PriorityBadge({ p }: { p: HubPriority }) {
  return p === "NORMAL" ? <span className="text-xs muted">Normal</span> : <Badge tone={p === "URGENT" ? "bad" : p === "HIGH" ? "warn" : "neutral"}>{PRIORITY_LABEL[p]}</Badge>;
}
export function PrioritySelect({ value, onChange, any, disabled, className }: { value: string; onChange: (v: string) => void; any?: boolean; disabled?: boolean; className?: string }) {
  return <Select aria-label="Priority" className={className} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}>{any && <option value="">Any priority</option>}{[...HUB_PRIORITIES].reverse().map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</Select>;
}

export function RecordLink({ p, r, className }: { p: { base: string; side: Side }; r: { id: string; ref: string; name: string }; className?: string }) {
  return <Link href={sideUrl(p, r.id)} className={className ?? "font-semibold hover:underline"}><span data-no-translate>{r.name || r.ref}</span></Link>;
}

export function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (n: number) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm">
      <span className="muted"><b className="tabular-nums">{total}</b> <span>in total</span></span>
      {pages > 1 && <span className="flex items-center gap-2"><Button size="sm" variant="soft" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button><span className="tabular-nums">{page} / {pages}</span><Button size="sm" variant="soft" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button></span>}
    </div>
  );
}

/** Runs one action at a time and reports how it went. `run` answers true when it worked. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const active = useRef(false);
  const run = async (name: string, fn: () => Promise<unknown>, ok?: string) => {
    if (active.current) return false;
    active.current = true; setBusy(name);
    try { await fn(); if (ok) toast({ tone: "ok", text: ok }); return true; }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); return false; }
    finally { active.current = false; setBusy(null); }
  };
  return { busy, run };
}

export function useCopy() {
  const toast = useToast();
  return async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast({ tone: "ok", text: "Copied" }); }
    catch { toast({ tone: "bad", text: "Your browser did not allow copying. Select the text and copy it." }); }
  };
}

export const readBase64 = (f: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
  r.onerror = () => reject(new Error("The file could not be read"));
  r.readAsDataURL(f);
});
