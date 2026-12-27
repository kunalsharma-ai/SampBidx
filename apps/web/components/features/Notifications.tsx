"use client";
import { AppMark } from "@/components/brand/AppBrand";
import { noteApp } from "@/lib/apps";
import { Avatar } from "@/components/ui/Avatar";
import { MasterOne } from "@/components/features/MasterPick";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { NOTIFICATION_CATEGORIES } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, PageHeader, Select, Tabs, Toggle, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { useRealtime } from "@/lib/realtime";
import { routeFor } from "@/lib/routing";
import { fmtDateTime, cx } from "@/lib/format";
import type { Note } from "@/components/shells/HeaderTools";

/** Full notification history with filters. */
export function NotificationsPage() {
  const t = useT();
  const router = useRouter();
  const { data: me } = useMe();
  const [tab, setTab] = useState<"all" | "unread">("all");
  const [cat, setCat] = useState("");
  const { data, mutate } = useApi<{ items: Note[]; unread: number; disabled?: boolean }>(`/notifications?take=100${tab === "unread" ? "&unread=1" : ""}${cat ? `&category=${cat}` : ""}`);
  useRealtime("notification", () => mutate());
  const open = async (n: Note) => {
    if (!n.readAt) { await post(`/notifications/${n.id}/read`); mutate(); }
    const href = me && routeFor(me.level, n.link);
    if (href) router.push(href);
  };
  return (
    <div className="space-y-5">
      <PageHeader title={t("ntf.title")} subtitle={data ? `${data.unread} ${t("ntf.unread").toLowerCase()}` : undefined}
        actions={<Button variant="soft" icon={<CheckCheck className="size-4" />} disabled={!data?.unread} onClick={async () => { await post("/notifications/read", { all: true }); mutate(); }}>{t("ntf.markAll")}</Button>} />
      <div className="flex flex-wrap items-center gap-3">
        <Tabs tabs={[{ key: "all", label: t("ntf.all") }, { key: "unread", label: t("ntf.unread") }]} value={tab} onChange={setTab} />
        <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-auto!" aria-label={t("ntf.categories")}>
          <option value="">{t("ntf.categories")}: {t("ntf.all")}</option>
          {NOTIFICATION_CATEGORIES.map((c) => <option key={c} value={c}>{t(`cat.${c}`)}</option>)}
        </Select>
      </div>
      <div className="card divide-y overflow-hidden">
        {data?.items.map((n) => (
          <button key={n.id} onClick={() => open(n)} className={cx("flex w-full items-start gap-4 px-5 py-4 text-start transition hover:bg-(--surface-2)", !n.readAt && "bg-(--surface-2)/50")}>
            <span className={cx("mt-1.5 size-2.5 shrink-0 rounded-full", n.readAt ? "bg-(--border)" : "bg-(--accent) pulse-dot")} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><Badge tone="accent">{t(`cat.${n.category}`)}</Badge><span className="text-xs muted">{fmtDateTime(n.createdAt)}</span></div>
              <div className={cx("mt-1 flex items-center gap-2", !n.readAt && "font-semibold")}>{typeof n.params.from === "string" && <Avatar find name={n.params.from} size={26} />}{noteApp(n) && <AppMark app={noteApp(n)!} size={28} still />}<span>{t(`n.${n.type}`, n.params)}</span></div>
              {(n.type === "announcement" || n.type === "subscription.notice") && typeof n.params.body === "string" && <p className="mt-1 text-sm muted">{n.params.body}</p>}
            </div>
            {n.link && <span className="text-xs font-bold text-(--accent)">{t("ntf.open")} →</span>}
          </button>
        ))}
        {data && !data.items.length && <Empty icon={<Bell className="size-6" />} title={t("ntf.empty")} />}
      </div>
    </div>
  );
}

/** In-app, email, sound, categories and frequency. */
export function NotificationPrefs() {
  const t = useT();
  const toast = useToast();
  const { data: me, mutate } = useMe();
  const [p, setP] = useState(me ? { ...me.preferences.notifications, quiet: me.preferences.notifications.quiet ?? { enabled: false, start: "21:00", end: "08:00", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, allowUrgent: true } } : undefined);
  if (!me || !p) return null;
  const save = async () => {
    try { await put("/auth/preferences", { ...me.preferences, notifications: p }); await mutate(); toast({ tone: "ok", text: t("msg.saved") }); }
    catch (e) { toast({ tone: "bad", text: (e as Error).message }); }
  };
  const row = (label: string, v: boolean, set: (v: boolean) => void, hint?: string) => (
    <div className="flex items-center justify-between gap-4 py-2"><div><div className="font-semibold">{label}</div>{hint && <div className="text-xs muted">{hint}</div>}</div><Toggle checked={v} onChange={set} label={label} /></div>
  );
  return (
    <div className="card p-6">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-bold wrap-anywhere"><Bell className="size-5 text-(--accent)" />{t("ntf.prefs")}</h2>
      <div className="divide-y">
        {row(t("ntf.inApp"), p.inApp, (v) => setP({ ...p, inApp: v }))}
        {row(t("ntf.sound"), p.sound, (v) => setP({ ...p, sound: v }))}
        {row(t("ntf.email"), p.email, (v) => setP({ ...p, email: v }), me.level === "console" ? "Console notifications are in-app only." : "Sent through your organisation's SMTP server once it is connected.")}
      </div>
      {p.email && (
        <Field label={t("ntf.frequency")} className="mt-3 max-w-xs">
          <Select value={p.frequency} onChange={(e) => setP({ ...p, frequency: e.target.value as "instant" | "daily" })}><option value="instant">{t("ntf.instant")}</option><option value="daily">{t("ntf.daily")}</option></Select>
        </Field>
      )}
      <div className="mt-5 rounded-(--radius-sm) border p-4">
        {row("Quiet hours", p.quiet.enabled, (v) => setP({ ...p, quiet: { ...p.quiet, enabled: v } }), "Notifications still arrive, but without sound, and e-mails wait until quiet hours end.")}
        {p.quiet.enabled && (
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <Field label="From"><Input type="time" value={p.quiet.start} onChange={(e) => setP({ ...p, quiet: { ...p.quiet, start: e.target.value } })} /></Field>
            <Field label="Until"><Input type="time" value={p.quiet.end} onChange={(e) => setP({ ...p, quiet: { ...p.quiet, end: e.target.value } })} /></Field>
            <Field label="Time zone"><MasterOne list="timeZones" label="Time zone" value={p.quiet.timeZone} onChange={(v) => setP({ ...p, quiet: { ...p.quiet, timeZone: v } })} placeholder={Intl.DateTimeFormat().resolvedOptions().timeZone} /></Field>
            <div className="sm:col-span-3">{row("Let urgent alerts through", p.quiet.allowUrgent, (v) => setP({ ...p, quiet: { ...p.quiet, allowUrgent: v } }), "Security, integration and backup failures, and urgent escalations.")}</div>
          </div>
        )}
      </div>
      <div className="mt-4 text-sm font-semibold">{t("ntf.categories")}</div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {NOTIFICATION_CATEGORIES.map((c) => {
          const on = !p.muted.includes(c);
          return (
            <label key={c} className="flex items-center justify-between gap-3 rounded-(--radius-sm) border px-3 py-2 text-sm">
              {t(`cat.${c}`)}
              <Toggle checked={on} onChange={(v) => setP({ ...p, muted: v ? p.muted.filter((x) => x !== c) : [...p.muted, c] })} label={t(`cat.${c}`)} />
            </label>
          );
        })}
      </div>
      <Button className="mt-5" onClick={save}>{t("ntf.save")}</Button>
    </div>
  );
}
