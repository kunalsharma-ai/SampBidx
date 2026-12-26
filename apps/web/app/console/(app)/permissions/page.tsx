"use client";
import { AppName } from "@/components/brand/AppBrand";
import { APP_BRANDS, sampApp } from "@/lib/apps";
import { useEffect, useState } from "react";
import { Ban, CheckCircle2, Megaphone, Palette, PlugZap, ScrollText, ShieldCheck } from "lucide-react";
import { LANGUAGES, PALETTES, type AppearancePolicy } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, PageHeader, Select, Skeleton, Tabs, Textarea, Toggle, ToggleRow, errorText, useToast } from "@/components/ui";
import { ConsoleSampConnect } from "@/components/features/sampconnect/ConsoleSampConnect";
import { IntegrationStatusBadge, STATUS_META } from "@/components/features/Integrations";
import { FeatureIcon } from "@/lib/icons";
import { useApi } from "@/lib/hooks";
import { post, put } from "@/lib/api";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";

interface Feat { key: string; name: string; description: string | null; icon: string | null; module: string; enabled: boolean; locked: boolean; deleted: boolean }
interface Tenant { id: string; name: string; status: string; plan: string | null; features: Record<string, { allowed: boolean; source: string }> }
type Tab = "features" | "sampconnect" | "health" | "logs" | "appearance" | "announcements";

/** Console: Feature & Integration Permissions. */
export default function PermissionsPage() {
  const [tab, setTab] = useState<Tab>("features");
  // Links from other pages: ?tab=sampconnect
  useEffect(() => { if (new URLSearchParams(window.location.search).get("tab") === "sampconnect") setTab("sampconnect"); }, []);
  return (
    <div className="space-y-5">
      <PageHeader title="Feature & Integration Permissions" subtitle="Switch features on or off for the whole platform or per client. A client can only use and hand out what is allowed here." />
      <Tabs tabs={[{ key: "features", label: "Features by client" }, { key: "sampconnect", label: "SampConnect" }, { key: "health", label: "Integration health" }, { key: "logs", label: "Integration logs" }, { key: "appearance", label: "Appearance policy" }, { key: "announcements", label: "Announcements" }]} value={tab} onChange={setTab} />
      {tab === "features" && <Matrix />}
      {tab === "sampconnect" && <ConsoleSampConnect />}
      {tab === "health" && <Health />}
      {tab === "logs" && <Logs />}
      {tab === "appearance" && <AppearanceEditor />}
      {tab === "announcements" && <Announcements />}
    </div>
  );
}

function Matrix() {
  const toast = useToast();
  const { data, mutate } = useApi<{ features: Feat[]; tenants: Tenant[] }>("/console/permissions");
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (k: string, fn: () => Promise<unknown>, ok: string) => { setBusy(k); try { await fn(); await mutate(); toast({ tone: "ok", text: ok }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); } };
  if (!data) return <Skeleton className="h-64" />;
  const feats = data.features.filter((f) => !f.deleted);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {feats.map((f) => (
          <div key={f.key} className={cx("card flex items-start gap-3 p-4", !f.enabled && "opacity-70")}>
            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--accent)]/15 text-[var(--accent)]"><FeatureIcon name={f.icon ?? "box"} feature={f.key} className="size-4" /></div>
            <div className="min-w-0 flex-1"><div className="font-medium">{f.name}</div><div className="line-clamp-2 text-xs text-[var(--muted)]">{f.description}</div></div>
            <Toggle checked={f.enabled} disabled={busy === f.key} onChange={(v) => run(f.key, () => put(`/console/permissions/global/${f.key}`, { enabled: v }), `${f.name} ${v ? "enabled" : "disabled"} for all clients`)} />
          </div>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-[var(--muted)]"><th className="sticky start-0 z-1 bg-(--surface-solid) p-3 text-start font-medium">Client</th>{feats.map((f) => <th key={f.key} className="p-2 text-center font-medium" title={f.name}><div className="mx-auto w-20 text-[11px] leading-tight">{f.name}</div></th>)}</tr></thead>
          <tbody>
            {data.tenants.length === 0 && <tr><td colSpan={feats.length + 1}><Empty title="No clients yet" /></td></tr>}
            {data.tenants.map((t) => (
              <tr key={t.id} className="border-t border-[var(--line)]">
                <td className="sticky start-0 z-1 bg-(--surface-solid) p-3"><div className="font-medium">{t.name}</div><div className="text-xs text-[var(--muted)]">{t.plan ?? "No plan"}</div></td>
                {feats.map((f) => {
                  const a = t.features[f.key];
                  const k = `${t.id}:${f.key}`;
                  return (
                    <td key={f.key} className="p-2 text-center">
                      <button type="button" disabled={busy === k} title={`${a.allowed ? "Allowed" : "Blocked"} (${a.source === "plan" ? "from plan" : a.source === "added" ? "added for this client" : a.source === "removed" ? "removed for this client" : "not in plan"})${f.enabled ? "" : ". Disabled platform-wide"}`}
                        onClick={() => run(k, () => put(`/console/permissions/${t.id}`, { feature: f.key, allowed: !a.allowed }), `${f.name} ${a.allowed ? "blocked" : "allowed"} for ${t.name}`)}
                        className={cx("mx-auto grid size-8 place-items-center rounded-lg border transition", a.allowed && f.enabled ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500" : a.allowed ? "border-(--accent-3)/50 bg-(--accent-3)/10 text-(--accent-3)" : "border-[var(--line)] text-[var(--muted)] hover:border-[var(--accent)]")}>
                        {a.allowed ? <CheckCircle2 className="size-4" /> : <Ban className="size-4" />}
                      </button>
                      {a.source === "added" || a.source === "removed" ? <div className="mt-0.5 text-[10px] text-[var(--muted)]">{a.source}</div> : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-[var(--muted)]">Green: allowed. Amber: allowed for the client but switched off platform-wide. Grey: blocked. Blocking SMTP also blocks Quotation Email. A blocked integration is hidden completely from that client.</p>
    </div>
  );
}

interface HealthRow { id: string; name: string; providers: { provider: string; name: string; status: keyof typeof STATUS_META; lastSyncAt: string | null; lastTestedAt: string | null; lastError: string | null; failures7d: number }[]; smtp: { allowed: boolean; status: string; provider: string | null; lastTestedAt: string | null; lastError: string | null } }
function Health() {
  const { data } = useApi<HealthRow[]>("/console/integrations");
  if (!data) return <Skeleton className="h-64" />;
  if (!data.length) return <Empty icon={<PlugZap className="size-6" />} title="No clients yet" />;
  const all = data.flatMap((t) => t.providers);
  const n = (s: string) => all.filter((p) => p.status === s).length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {(["CONNECTED", "CONFIGURATION_REQUIRED", "CONNECTION_ERROR", "NOT_CONNECTED", "DISABLED_BY_CONSOLE"] as const).map((s) => <div key={s} className="card p-4"><div className="text-xs text-[var(--muted)]">{STATUS_META[s].label}</div><div className="mt-1 text-2xl font-semibold">{n(s)}</div></div>)}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-[var(--muted)]"><tr><th className="p-3 text-start font-medium">Client</th><th className="p-3 text-start text-sm font-semibold text-(--text)"><AppName name="SampForce" size={26} /></th><th className="p-3 text-start text-sm font-semibold text-(--text)"><AppName name="SampTrek" size={26} /></th><th className="p-3 text-start text-sm font-semibold text-(--text)"><AppName name="SampConnect" size={26} /></th><th className="p-3 text-start font-medium">SMTP</th></tr></thead>
          <tbody>{data.map((t) => (
            <tr key={t.id} className="border-t border-[var(--line)] align-top">
              <td className="p-3 font-medium">{t.name}</td>
              {t.providers.map((p) => <td key={p.provider} className="p-3"><IntegrationStatusBadge s={p.status} /><div className="mt-1 text-xs text-[var(--muted)]">{p.lastTestedAt ? `Tested ${timeAgo(p.lastTestedAt)}` : "Never tested"}{p.failures7d ? ` · ${p.failures7d} failures (7 days)` : ""}</div></td>)}
              <td className="p-3">{!t.smtp.allowed ? <IntegrationStatusBadge s="DISABLED_BY_CONSOLE" /> : <IntegrationStatusBadge s={t.smtp.status === "CONNECTED" ? "CONNECTED" : t.smtp.status === "ERROR" ? "CONNECTION_ERROR" : t.smtp.status === "NOT_TESTED" ? "CONFIGURATION_REQUIRED" : "NOT_CONNECTED"} />}<div className="mt-1 text-xs text-[var(--muted)]">{t.smtp.provider ?? ""}</div></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="flex items-center gap-2 text-xs text-[var(--muted)]"><ShieldCheck className="size-4" />The Console sees connection status only. Credentials, payloads and client records stay inside each client.</p>
    </div>
  );
}

function Logs() {
  const [f, setF] = useState({ provider: "", status: "" });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data } = useApi<{ id: string; tenant: string; provider: string; direction: string; action: string; status: string; message: string | null; createdAt: string }[]>(`/console/integration-logs${qs ? `?${qs}` : ""}`);
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap gap-2 border-b border-[var(--line)] p-3">
        <Select className="w-44" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })}><option value="">All integrations</option><option value="sampforce">SampForce</option><option value="samptrek">SampTrek</option><option value="sampconnect">SampConnect</option><option value="onboarding">Onboarding intake</option></Select>
        <Select className="w-40" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">All results</option>{["SUCCESS", "FAILED", "CONFLICT", "DUPLICATE", "SKIPPED"].map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}</Select>
      </div>
      {!data && <Skeleton className="h-40" />}
      {data?.length === 0 && <Empty icon={<ScrollText className="size-6" />} title="No integration activity yet" />}
      <div className="scroll-thin overflow-x-auto"><table className="w-full text-sm"><tbody>{data?.map((l) => (
        <tr key={l.id} className="border-b border-[var(--line)] last:border-0">
          <td className="p-3 whitespace-nowrap text-xs text-[var(--muted)]">{fmtDateTime(l.createdAt)}</td><td className="p-3">{l.tenant}</td><td className="p-3 text-xs">{sampApp(l.provider) ? <AppName name={APP_BRANDS[sampApp(l.provider)!].name} still /> : <span className="uppercase">{l.provider}</span>}</td><td className="p-3">{l.action}</td>
          <td className="p-3"><Badge tone={l.status === "SUCCESS" ? "ok" : l.status === "FAILED" ? "bad" : "neutral"}>{l.status.toLowerCase()}</Badge></td><td className="p-3 text-xs">{l.message}</td>
        </tr>
      ))}</tbody></table></div>
    </div>
  );
}

function AppearanceEditor() {
  const toast = useToast();
  const { data, mutate } = useApi<AppearancePolicy>("/console/appearance");
  const [p, setP] = useState<AppearancePolicy | null>(null);
  const cur = p ?? data;
  if (!cur) return <Skeleton className="h-64" />;
  const tog = <T extends string>(arr: T[], k: T) => (arr.includes(k) ? arr.filter((x) => x !== k) : [...arr, k]);
  const save = async () => { try { await put("/console/appearance", cur); await mutate(); setP(null); toast({ tone: "ok", text: "Appearance policy saved for all workspaces" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div className="card max-w-4xl space-y-5 p-5">
      <div className="flex items-center gap-2"><Palette className="size-5" /><h3 className="font-semibold">Themes and languages available to client workspaces</h3></div>
      <div className="flex flex-wrap gap-6">
        <ToggleRow checked={cur.allowCustomization} onChange={(v) => setP({ ...cur, allowCustomization: v })} label="Users may change theme and mode" />
        <Toggle checked={cur.allowCustomTheme} onChange={(v) => setP({ ...cur, allowCustomTheme: v })} label="Allow custom colours" />
      </div>
      <div><div className="mb-2 text-sm font-medium">Palettes</div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {PALETTES.filter((x) => x.key !== "custom").map((x) => (
            <button key={x.key} type="button" disabled={x.key === "signature"} onClick={() => setP({ ...cur, palettes: tog(cur.palettes, x.key) })} className={cx("rounded-lg border p-2 text-start text-xs", cur.palettes.includes(x.key) ? "border-[var(--accent)] ring-1 ring-[var(--accent)]" : "border-[var(--line)] opacity-60")}>
              <div className="mb-1 flex gap-1">{x.accent ? [x.accent, x.accent2, x.accent3].map((c) => <span key={c} className="size-4 rounded-full" style={{ background: c }} />) : <span className="text-[10px] text-[var(--muted)]">Per workspace</span>}</div>{x.name}
            </button>
          ))}
        </div>
      </div>
      <div><div className="mb-2 text-sm font-medium">Languages</div>
        <div className="flex flex-wrap gap-2">{LANGUAGES.map((l) => <button key={l.code} type="button" onClick={() => setP({ ...cur, languages: tog(cur.languages, l.code) })} className={cx("rounded-full border px-3 py-1 text-sm", cur.languages.includes(l.code) ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--line)] opacity-60")}>{l.native}</button>)}</div>
      </div>
      <Field label="Default language" className="max-w-xs"><Select value={cur.defaultLanguage} onChange={(e) => setP({ ...cur, defaultLanguage: e.target.value as AppearancePolicy["defaultLanguage"] })}>{LANGUAGES.filter((l) => cur.languages.includes(l.code)).map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</Select></Field>
      <div className="flex gap-2"><Button variant="primary" disabled={!p} onClick={save}>Save policy</Button>{p && <Button onClick={() => setP(null)}>Discard</Button>}</div>
    </div>
  );
}

function Announcements() {
  const toast = useToast();
  const { data, mutate } = useApi<{ id: string; title: string; body: string; audience: string[]; createdAt: string }[]>("/console/announcements");
  const { data: perms } = useApi<{ tenants: Tenant[] }>("/console/permissions");
  const [f, setF] = useState({ title: "", body: "", tenantIds: [] as string[] });
  const [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); try { const r = await post<{ recipients: number }>("/console/announcements", f); setF({ title: "", body: "", tenantIds: [] }); mutate(); toast({ tone: "ok", text: `Sent to ${r.recipients} users` }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); } };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card space-y-4 p-5">
        <div className="flex items-center gap-2"><Megaphone className="size-5" /><h3 className="font-semibold">New system announcement</h3></div>
        <Field required label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field required label="Message"><Textarea rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        <div><div className="mb-1 text-sm">Audience</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setF({ ...f, tenantIds: [] })} className={cx("rounded-full border px-3 py-1 text-xs", !f.tenantIds.length ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--line)]")}>All clients</button>
            {perms?.tenants.map((t) => <button key={t.id} type="button" onClick={() => setF({ ...f, tenantIds: f.tenantIds.includes(t.id) ? f.tenantIds.filter((x) => x !== t.id) : [...f.tenantIds, t.id] })} className={cx("rounded-full border px-3 py-1 text-xs", f.tenantIds.includes(t.id) ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--line)]")}>{t.name}</button>)}
          </div>
        </div>
        <Button variant="primary" loading={busy} disabled={!f.title || !f.body} onClick={send}>Send announcement</Button>
      </div>
      <div className="card p-5"><h3 className="mb-3 font-semibold">Sent</h3>
        {data?.length === 0 && <p className="text-sm text-[var(--muted)]">No announcements yet.</p>}
        <ul className="space-y-3">{data?.map((a) => <li key={a.id} className="border-s-2 border-[var(--accent)] ps-3"><div className="font-medium">{a.title}</div><div className="text-sm text-[var(--muted)]">{a.body}</div><div className="mt-1 text-xs text-[var(--muted)]">{fmtDateTime(a.createdAt)} · {a.audience.join(", ")}</div></li>)}</ul>
      </div>
    </div>
  );
}
