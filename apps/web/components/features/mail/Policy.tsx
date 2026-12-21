"use client";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Building2, Gauge, KeyRound, Lock, PauseCircle, Search, ShieldCheck, SlidersHorizontal, UserCog, Users } from "lucide-react";
import { Badge, Button, Field, Input, Select, Skeleton, Toggle, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { DEFAULT_EMAIL_FEATURES, EMAIL_FEATURE_KEYS, type EmailFeatureFlags, type EmailMode } from "@sampbidx/core";
import { QuotaBar, type Usage } from "./common";

interface Policy {
  managerMode: EmailMode; executiveMode: EmailMode; managerCanEdit: boolean; managerCanDelete: boolean; executiveCanEdit: boolean; executiveCanDelete: boolean; showOrgDetails: boolean;
  features: { manager?: Partial<EmailFeatureFlags>; executive?: Partial<EmailFeatureFlags> } | null;
  userOverrides: Record<string, { mode?: string; suspended?: boolean; dailyLimit?: number }> | null; workspaceOverrides: Record<string, { suspended?: boolean; dailyLimit?: number }> | null;
  dailyLimit: number; monthlyLimit: number; perUserDailyLimit: number; perWorkspaceDailyLimit: number; perMinuteLimit: number; maxRecipients: number; maxAttachmentMb: number; maxScheduled: number;
  suspended: boolean; suspendedUntil: string | null; suspendReason: string | null; loginAlerts: boolean;
}
interface Person { id: string; name: string; email: string; status: string; workspace: { id: string; name: string; type: string } | null; personalConnections: number }
interface PolicyResp { policy: Policy; personalEntitled: boolean; platform: { personalSmtpAllowed: boolean; maxAttachmentMb: number; maxDailyPerTenant: number }; people: Person[]; workspaces: { id: string; name: string; type: string; parentId: string | null }[]; usage: Usage }

const MODES: { key: EmailMode; title: string; text: string }[] = [
  { key: "ORG_ONLY", title: "Organisation SMTP only", text: "Everyone sends through your SMTP. They cannot see or change its settings." },
  { key: "PERSONAL", title: "Their own SMTP", text: "People connect their own mailbox. Your SMTP is the backup." },
  { key: "CHOOSE", title: "Let them choose", text: "People pick organisation or own SMTP for each email." },
];
const FEATURE_TEXT: Record<keyof EmailFeatureFlags, string> = { compose: "Send email from SampBidX", schedule: "Schedule emails", attachments: "Attach files", templates: "Create own templates", history: "See email history" };

/** Super Workspace: who may use which SMTP, which email features each level gets, sending limits, pauses and per-person or per-workspace exceptions. */
export function PolicyPanel() {
  const toast = useToast();
  const { data, mutate } = useApi<PolicyResp>("/smtp/policy");
  const [p, setP] = useState<Policy | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data && !p) setP(data.policy); }, [data, p]);
  if (!data || !p) return <div className="grid gap-4 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-56" />)}</div>;
  const feats = (lvl: "manager" | "executive") => ({ ...DEFAULT_EMAIL_FEATURES[lvl], ...(p.features?.[lvl] ?? {}) });
  const num = (k: keyof Policy) => (e: { target: { value: string } }) => setP({ ...p, [k]: Math.max(0, Number(e.target.value) || 0) });
  const save = async () => {
    setBusy(true);
    try {
      const { userOverrides: _u, workspaceOverrides: _w, ...rest } = p; // eslint-disable-line @typescript-eslint/no-unused-vars
      const saved = await put<Policy>("/smtp/policy", { ...rest, features: { manager: feats("manager"), executive: feats("executive") }, suspendedUntil: p.suspendedUntil ? new Date(p.suspendedUntil).toISOString() : null });
      setP(saved); mutate();
      toast({ tone: "ok", text: "Saved. The new rules apply to the next email each person sends." });
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  };
  const dirty = JSON.stringify(p) !== JSON.stringify(data.policy);

  return (
    <div className="space-y-6">
      {!data.personalEntitled && (
        <div className="flex items-center gap-3 rounded-(--radius) border border-dashed p-4 text-sm"><Lock className="size-5 shrink-0 text-(--accent)" /><span>Personal SMTP connections are not part of your plan{!data.platform.personalSmtpAllowed ? " (switched off by SampBidX)" : ""}. Everyone sends through the organisation&apos;s SMTP.</span></div>
      )}
      <div className="grid gap-6 xl:grid-cols-2">
        {(["manager", "executive"] as const).map((lvl) => {
          const modeKey = `${lvl}Mode` as const;
          return (
            <motion.section key={lvl} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="card p-5">
              <h3 className="mb-1 flex items-center gap-2 font-bold"><UserCog className="size-5 text-(--accent)" />{lvl === "manager" ? "Bid Manager workspaces" : "Bid Executive workspaces"}</h3>
              <p className="mb-4 text-xs muted">Which SMTP their email goes through.</p>
              <div className="grid gap-2">
                {MODES.map((m) => {
                  const locked = m.key !== "ORG_ONLY" && !data.personalEntitled;
                  return (
                    <button key={m.key} disabled={locked} onClick={() => setP({ ...p, [modeKey]: m.key })} className={cx("flex items-start gap-3 rounded-(--radius-sm) border p-3 text-start transition", p[modeKey] === m.key ? "border-(--accent) bg-(--surface-2) ring-2 ring-(--ring)" : "hover:border-(--accent)", locked && "cursor-not-allowed opacity-50")}>
                      <span className={cx("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2", p[modeKey] === m.key && "border-(--accent)")}>{p[modeKey] === m.key && <span className="size-2 rounded-full bg-(--accent)" />}</span>
                      <span><span className="block text-sm font-semibold">{m.title}{locked && <Lock className="ms-1.5 inline size-3" />}</span><span className="text-xs muted">{m.text}</span></span>
                    </button>
                  );
                })}
              </div>
              {p[modeKey] !== "ORG_ONLY" && (
                <div className="mt-4 space-y-2 rounded-(--radius-sm) bg-(--surface-2) p-3">
                  <Row label="May change their own SMTP settings" checked={p[`${lvl}CanEdit`]} onChange={(v) => setP({ ...p, [`${lvl}CanEdit`]: v })} />
                  <Row label="May remove their own SMTP connections" checked={p[`${lvl}CanDelete`]} onChange={(v) => setP({ ...p, [`${lvl}CanDelete`]: v })} />
                </div>
              )}
              <div className="mt-4 border-t pt-4">
                <div className="mb-2 text-xs font-bold uppercase tracking-wide muted">Email features</div>
                <div className="space-y-2">
                  {EMAIL_FEATURE_KEYS.map((k) => <Row key={k} label={FEATURE_TEXT[k]} checked={feats(lvl)[k]} onChange={(v) => setP({ ...p, features: { ...(p.features ?? {}), [lvl]: { ...feats(lvl), [k]: v } } })} />)}
                </div>
              </div>
            </motion.section>
          );
        })}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <section className="card p-5">
          <h3 className="mb-1 flex items-center gap-2 font-bold"><Gauge className="size-5 text-(--accent)" />Sending limits</h3>
          <p className="mb-4 text-xs muted">0 means no limit of your own. Provider limits set on each connection are always respected as well{data.platform.maxDailyPerTenant ? `, and SampBidX allows at most ${data.platform.maxDailyPerTenant.toLocaleString()} a day` : ""}. Sign-in and password emails are never blocked by these limits.</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Per day (organisation)"><Input type="number" min={0} value={p.dailyLimit} onChange={num("dailyLimit")} /></Field>
            <Field label="Per month (organisation)"><Input type="number" min={0} value={p.monthlyLimit} onChange={num("monthlyLimit")} /></Field>
            <Field label="Per person per day"><Input type="number" min={0} value={p.perUserDailyLimit} onChange={num("perUserDailyLimit")} /></Field>
            <Field label="Per workspace per day"><Input type="number" min={0} value={p.perWorkspaceDailyLimit} onChange={num("perWorkspaceDailyLimit")} /></Field>
            <Field label="Per minute (rate limit)"><Input type="number" min={0} value={p.perMinuteLimit} onChange={num("perMinuteLimit")} /></Field>
            <Field label="Recipients per email"><Input type="number" min={1} max={500} value={p.maxRecipients} onChange={num("maxRecipients")} /></Field>
            <Field label="Attachments (MB per email)" hint={`At most ${data.platform.maxAttachmentMb} MB`}><Input type="number" min={1} max={data.platform.maxAttachmentMb} value={p.maxAttachmentMb} onChange={num("maxAttachmentMb")} /></Field>
            <Field label="Scheduled emails waiting"><Input type="number" min={0} value={p.maxScheduled} onChange={num("maxScheduled")} /></Field>
          </div>
        </section>
        <section className="card space-y-4 p-5">
          <h3 className="flex items-center gap-2 font-bold"><Building2 className="size-5 text-(--accent)" />Usage now</h3>
          <QuotaBar label="Today" used={data.usage.orgToday} limit={p.dailyLimit} />
          <QuotaBar label="This month" used={data.usage.orgMonth} limit={p.monthlyLimit} />
          <QuotaBar label="Scheduled" used={data.usage.scheduled} limit={p.maxScheduled} />
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className={cx("card p-5", p.suspended && "ring-2 ring-(--warn)")}>
          <h3 className="mb-1 flex items-center gap-2 font-bold"><PauseCircle className="size-5 text-(--warn)" />Pause sending</h3>
          <p className="mb-4 text-xs muted">Stops composed and automatic emails for the whole organisation. Sign-in, verification and password emails still go out.</p>
          <Row label="Sending paused" checked={p.suspended} onChange={(v) => setP({ ...p, suspended: v })} />
          {p.suspended && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Until" hint="Empty: until you switch it back on"><Input type="datetime-local" value={p.suspendedUntil ? new Date(new Date(p.suspendedUntil).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""} onChange={(e) => setP({ ...p, suspendedUntil: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>
              <Field label="Reason shown to people"><Input value={p.suspendReason ?? ""} onChange={(e) => setP({ ...p, suspendReason: e.target.value })} placeholder="Mailbox migration" /></Field>
            </div>
          )}
        </section>
        <section className="card p-5">
          <h3 className="mb-1 flex items-center gap-2 font-bold"><ShieldCheck className="size-5 text-(--accent)" />Privacy and security</h3>
          <p className="mb-4 text-xs muted">Passwords are encrypted and never shown to anyone, including you.</p>
          <div className="space-y-2">
            <Row label="Show the organisation's SMTP server and username to Managers and Executives" checked={p.showOrgDetails} onChange={(v) => setP({ ...p, showOrgDetails: v })} />
            <Row label="Email people when they sign in from a new device" checked={p.loginAlerts} onChange={(v) => setP({ ...p, loginAlerts: v })} />
          </div>
        </section>
      </div>

      <AnimatePresence>
        {dirty && (
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} className="fixed bottom-6 end-6 z-30 flex items-center gap-3 rounded-full border bg-(--surface-solid) p-1.5 ps-4 shadow-2xl">
            <span className="text-sm font-semibold">Unsaved changes</span>
            <Button variant="ghost" size="sm" onClick={() => setP(data.policy)}>Undo</Button>
            <Button loading={busy} onClick={save}>Save policy</Button>
          </motion.div>
        )}
      </AnimatePresence>

      <PeopleOverrides data={data} reload={mutate} />
      <WorkspaceOverrides data={data} reload={mutate} />
    </div>
  );
}

function Row({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <div className="flex items-center justify-between gap-3 text-sm"><span>{label}</span><Toggle checked={checked} onChange={onChange} label={label} /></div>;
}

function PeopleOverrides({ data, reload }: { data: PolicyResp; reload: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [edits, setEdits] = useState<Record<string, { mode: string; suspended: boolean; dailyLimit: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const ov = data.policy.userOverrides ?? {};
  const people = useMemo(() => data.people.filter((x) => !q || `${x.name} ${x.email} ${x.workspace?.name ?? ""}`.toLowerCase().includes(q.toLowerCase())), [data.people, q]);
  const row = (id: string) => edits[id] ?? { mode: ov[id]?.mode ?? "INHERIT", suspended: !!ov[id]?.suspended, dailyLimit: ov[id]?.dailyLimit !== undefined ? String(ov[id]?.dailyLimit) : "" };
  const save = async (id: string) => {
    const r = row(id);
    setBusy(id);
    try { await put(`/smtp/policy/users/${id}`, { mode: r.mode, suspended: r.suspended, dailyLimit: r.dailyLimit === "" ? null : Number(r.dailyLimit) }); setEdits(({ [id]: _, ...rest }) => rest); reload(); toast({ tone: "ok", text: "Saved. It applies to their next email." }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); }
  };
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b p-5">
        <div className="flex-1"><h3 className="flex items-center gap-2 font-bold"><Users className="size-5 text-(--accent)" />Per-person rules</h3><p className="text-xs muted">Allow or restrict one person&apos;s own SMTP, pause their sending, or give them their own daily limit. Takes effect immediately.</p></div>
        <div className="relative w-full sm:w-64"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person" /></div>
      </div>
      <div className="overflow-x-auto">
        <table className="tbl text-sm">
          <thead><tr><th>Person</th><th>Workspace</th><th>Own SMTP</th><th>SMTP rule</th><th>Paused</th><th>Daily limit</th><th /></tr></thead>
          <tbody>
            {people.map((x) => {
              const r = row(x.id);
              const changed = !!edits[x.id];
              return (
                <tr key={x.id}>
                  <td><div className="font-semibold" data-no-translate>{x.name}</div><div className="text-xs muted" data-no-translate>{x.email}</div></td>
                  <td className="whitespace-nowrap text-xs" data-no-translate>{x.workspace?.name ?? "—"}<div className="muted">{x.workspace?.type === "EXECUTIVE" ? "Executive" : "Manager"}</div></td>
                  <td>{x.personalConnections ? <Badge tone="info"><KeyRound className="size-3" />{x.personalConnections}</Badge> : <span className="text-xs muted">None</span>}</td>
                  <td><Select className="min-w-44" value={r.mode} onChange={(e) => setEdits({ ...edits, [x.id]: { ...r, mode: e.target.value } })}>
                    <option value="INHERIT">Workspace rule</option><option value="ORG_ONLY">Organisation only (restricted)</option>
                    <option value="PERSONAL" disabled={!data.personalEntitled}>Own SMTP allowed</option><option value="CHOOSE" disabled={!data.personalEntitled}>May choose</option>
                  </Select></td>
                  <td><Toggle checked={r.suspended} onChange={(v) => setEdits({ ...edits, [x.id]: { ...r, suspended: v } })} label="Paused" /></td>
                  <td><Input type="number" min={0} className="w-24" value={r.dailyLimit} placeholder="Default" onChange={(e) => setEdits({ ...edits, [x.id]: { ...r, dailyLimit: e.target.value } })} /></td>
                  <td><Button size="sm" variant={changed ? "primary" : "ghost"} disabled={!changed} loading={busy === x.id} onClick={() => save(x.id)}>Save</Button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!people.length && <p className="p-8 text-center text-sm muted">No people in Manager or Executive workspaces yet</p>}
      </div>
    </section>
  );
}

function WorkspaceOverrides({ data, reload }: { data: PolicyResp; reload: () => void }) {
  const toast = useToast();
  const [edits, setEdits] = useState<Record<string, { suspended: boolean; dailyLimit: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const ov = data.policy.workspaceOverrides ?? {};
  const row = (id: string) => edits[id] ?? { suspended: !!ov[id]?.suspended, dailyLimit: ov[id]?.dailyLimit !== undefined ? String(ov[id]?.dailyLimit) : "" };
  const save = async (id: string) => {
    const r = row(id);
    setBusy(id);
    try { await put(`/smtp/policy/workspaces/${id}`, { suspended: r.suspended, dailyLimit: r.dailyLimit === "" ? null : Number(r.dailyLimit) }); setEdits(({ [id]: _, ...rest }) => rest); reload(); toast({ tone: "ok", text: "Saved" }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); }
  };
  if (!data.workspaces.length) return null;
  return (
    <section className="card overflow-hidden">
      <div className="border-b p-5"><h3 className="flex items-center gap-2 font-bold"><SlidersHorizontal className="size-5 text-(--accent)" />Per-workspace rules</h3><p className="text-xs muted">Pause one workspace&apos;s sending or give it its own daily limit.</p></div>
      <div className="overflow-x-auto">
        <table className="tbl text-sm">
          <thead><tr><th>Workspace</th><th>Type</th><th>Paused</th><th>Daily limit</th><th /></tr></thead>
          <tbody>
            {data.workspaces.map((w) => {
              const r = row(w.id);
              return (
                <tr key={w.id}>
                  <td className="font-semibold" data-no-translate>{w.name}</td>
                  <td className="text-xs muted">{w.type === "EXECUTIVE" ? "Executive" : "Manager"}</td>
                  <td><Toggle checked={r.suspended} onChange={(v) => setEdits({ ...edits, [w.id]: { ...r, suspended: v } })} label="Paused" /></td>
                  <td><Input type="number" min={0} className="w-24" value={r.dailyLimit} placeholder="Default" onChange={(e) => setEdits({ ...edits, [w.id]: { ...r, dailyLimit: e.target.value } })} /></td>
                  <td><Button size="sm" variant={edits[w.id] ? "primary" : "ghost"} disabled={!edits[w.id]} loading={busy === w.id} onClick={() => save(w.id)}>Save</Button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
