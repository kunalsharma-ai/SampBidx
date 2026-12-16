"use client";
import { useState } from "react";
import { AlarmClock, DatabaseBackup, Play, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Toggle, errorText, useToast } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtDateTime, timeAgo } from "@/lib/format";

type Rule = { id: string; name: string; trigger: string; afterHours: number; notify: string; userIds: string[]; priority: string; enabled: boolean; fired: number };
type EscResp = { rules: Rule[]; recent: { id: string; rule: string; entityId: string; notified: number; at: string }[]; triggers: Record<string, { label: string; text: string }>; audiences: Record<string, string> };

/** Super Workspace: escalation rules (spec 68). */
export function EscalationRules() {
  const toast = useToast();
  const { data, mutate } = useApi<EscResp>("/escalations");
  const [edit, setEdit] = useState<Partial<Rule> | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const save = async () => {
    setBusy(true);
    try {
      const body = { name: edit!.name, trigger: edit!.trigger, afterHours: Number(edit!.afterHours), notify: edit!.notify, userIds: edit!.userIds ?? [], priority: edit!.priority ?? "high", enabled: edit!.enabled ?? true };
      if (edit!.id) await put(`/escalations/${edit!.id}`, body); else await post("/escalations", body);
      setEdit(null); mutate(); toast({ tone: "ok", text: "Rule saved" });
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  const runNow = async () => { try { const r = await post<{ fired: number }>("/escalations/run"); mutate(); toast({ tone: "ok", text: r.fired ? `${r.fired} escalation(s) sent` : "Nothing needs escalating right now" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const toggle = async (r: Rule, enabled: boolean) => { await put(`/escalations/${r.id}`, { ...r, enabled }); mutate(); };
  return (
    <div className="space-y-5">
      <PageHeader title="Escalation rules" subtitle="When something waits too long, SampBidX tells more people. Rules are checked every 15 minutes and fire once per record." actions={<><Button variant="ghost" icon={<Play className="size-4" />} onClick={runNow}>Check now</Button><Button icon={<Plus className="size-4" />} onClick={() => setEdit({ trigger: "APPROVAL_WAITING", afterHours: 24, notify: "MANAGERS", priority: "high", enabled: true, name: "" })}>New rule</Button></>} />
      {data.rules.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {data.rules.map((r) => (
            <div key={r.id} className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div><div className="flex items-center gap-2 font-bold"><AlarmClock className="size-4 text-(--accent)" />{r.name}</div><div className="mt-1 text-sm muted">{data.triggers[r.trigger]?.text} {r.afterHours} h</div></div>
                <Toggle checked={r.enabled} onChange={(v) => toggle(r, v)} label="Enabled" />
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs"><Badge>{data.audiences[r.notify]}</Badge><Badge tone={r.priority === "urgent" ? "bad" : "warn"}>{r.priority === "urgent" ? "Urgent" : "High priority"}</Badge><Badge tone="info">Fired {r.fired} times</Badge></div>
              <div className="mt-3 flex gap-2"><Button size="sm" variant="ghost" onClick={() => setEdit(r)}>Edit</Button><Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={async () => { await del(`/escalations/${r.id}`); mutate(); }}>Delete</Button></div>
            </div>
          ))}
        </div>
      ) : <Empty icon={<AlarmClock className="size-6" />} title="No escalation rules yet" text="Add a rule, for example: tell Bid Managers when a bid has waited 24 hours for approval." />}
      <div className="card p-5">
        <div className="mb-3 font-bold">Recent escalations</div>
        {data.recent.length ? <ul className="space-y-2 text-sm">{data.recent.map((e) => <li key={e.id} className="flex justify-between gap-3 border-b pb-2"><span>{e.rule}</span><span className="muted">{e.notified} people · {timeAgo(e.at)}</span></li>)}</ul> : <p className="text-sm muted">None yet.</p>}
      </div>
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? "Edit rule" : "New escalation rule"} footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button loading={busy} onClick={save}>Save rule</Button></>}>
          <div className="space-y-3">
            <Field label="Name"><Input value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Slow approvals" /></Field>
            <Field label="When"><Select value={edit.trigger} onChange={(e) => setEdit({ ...edit, trigger: e.target.value })}>{Object.entries(data.triggers).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></Field>
            <Field label="Hours" hint={data.triggers[edit.trigger ?? ""]?.text}><Input type="number" min={1} value={edit.afterHours ?? 24} onChange={(e) => setEdit({ ...edit, afterHours: Number(e.target.value) })} /></Field>
            <Field label="Tell"><Select value={edit.notify} onChange={(e) => setEdit({ ...edit, notify: e.target.value })}>{Object.entries(data.audiences).filter(([k]) => k !== "USERS").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Priority"><Select value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value })}><option value="high">High</option><option value="urgent">Urgent (comes through quiet hours)</option></Select></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

type Run = { id: string; kind: string; status: string; fileName: string | null; sizeBytes: number | null; sha256: string | null; tables: number | null; rows: number | null; error: string | null; verifiedAt: string | null; verifyOk: boolean | null; verifyNote: string | null; startedAt: string; finishedAt: string | null; deletedAt: string | null };
type BackupResp = { settings: { enabled: boolean; hourUtc: number; retentionDays: number; keepAtLeast: number }; runs: Run[]; keySource: string; folderConfigured: boolean; rpoHours: number | null; lastGoodAt: string | null };
const mb = (n: number | null) => (n === null ? "—" : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Console Admin: encrypted platform backups (spec 72). */
export function BackupCenter() {
  const toast = useToast();
  const { data, mutate } = useApi<BackupResp>("/console/backups");
  const [s, setS] = useState<BackupResp["settings"] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!data) return null;
  const cur = s ?? data.settings;
  const go = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); try { await fn(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); };
  return (
    <div className="space-y-5">
      <PageHeader title="Backups and recovery" subtitle="Encrypted copies of the whole platform database, checked after they are written." actions={<Button icon={<DatabaseBackup className="size-4" />} loading={busy === "run"} onClick={() => go("run", async () => { const r = await post<Run>("/console/backups/run"); mutate(); toast(r.status === "OK" ? { tone: "ok", text: `Backup written (${mb(r.sizeBytes)})` } : { tone: "bad", text: r.error ?? "Backup failed" }); })}>Back up now</Button>} />
      <div className="grid gap-4 md:grid-cols-4">
        <div className="card p-4"><div className="text-xs muted">Last good backup</div><div className="text-lg font-extrabold">{data.lastGoodAt ? timeAgo(data.lastGoodAt) : "None yet"}</div></div>
        <div className="card p-4"><div className="text-xs muted">Recovery point objective</div><div className="text-lg font-extrabold">{data.rpoHours ? `${data.rpoHours} hours` : "Schedule off"}</div></div>
        <div className="card p-4"><div className="text-xs muted">Encryption</div><div className="text-lg font-extrabold">AES-256-GCM</div><div className="text-xs muted">Key {data.keySource}</div></div>
        <div className="card p-4"><div className="text-xs muted">Backup folder</div><div className="text-lg font-extrabold">{data.folderConfigured ? "Configured" : "Default folder"}</div><div className="text-xs muted">Set BACKUP_DIR on the server</div></div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="card overflow-x-auto p-5">
          <div className="mb-3 font-bold">Backup history</div>
          {data.runs.length ? (
            <table className="w-full text-sm">
              <thead className="text-xs muted"><tr><th className="pb-2 text-start">Started</th><th className="pb-2 text-start">Type</th><th className="pb-2 text-start">Result</th><th className="pb-2 text-end">Size</th><th className="pb-2 text-start ps-3">Integrity</th><th /></tr></thead>
              <tbody>{data.runs.map((r) => <tr key={r.id} className="border-t align-top">
                <td className="py-2">{fmtDateTime(r.startedAt)}</td>
                <td className="py-2">{r.kind === "MANUAL" ? "By hand" : "Scheduled"}</td>
                <td className="py-2">{r.deletedAt ? <Badge>Removed by retention</Badge> : r.status === "OK" ? <Badge tone="ok">Written</Badge> : r.status === "FAILED" ? <span><Badge tone="bad">Failed</Badge><div className="mt-1 max-w-56 text-xs muted">{r.error}</div></span> : <Badge tone="warn">Running</Badge>}</td>
                <td className="py-2 text-end">{mb(r.sizeBytes)}</td>
                <td className="py-2 ps-3">{r.verifyOk === null ? <span className="text-xs muted">Not checked</span> : <span><Badge tone={r.verifyOk ? "ok" : "bad"}>{r.verifyOk ? "Verified" : "Problem found"}</Badge><div className="mt-1 max-w-64 text-xs muted">{r.verifyNote}</div></span>}</td>
                <td className="py-2 text-end">{r.status === "OK" && !r.deletedAt && <Button size="sm" variant="ghost" icon={<ShieldCheck className="size-3.5" />} loading={busy === r.id} onClick={() => go(r.id, async () => { const v = await post<{ ok: boolean; note: string }>(`/console/backups/${r.id}/verify`); mutate(); toast({ tone: v.ok ? "ok" : "bad", text: v.note }); })}>Verify</Button>}</td>
              </tr>)}</tbody>
            </table>
          ) : <Empty icon={<DatabaseBackup className="size-6" />} title="No backups yet" text="Run the first backup now, or turn on the daily schedule." />}
        </div>
        <div className="space-y-5">
          <div className="card space-y-3 p-5">
            <div className="font-bold">Schedule and retention</div>
            <div className="flex items-center gap-3 text-sm"><Toggle checked={cur.enabled} onChange={(v) => setS({ ...cur, enabled: v })} label="Daily backup" /><span>Daily backup</span></div>
            <Field label="Time (UTC hour)"><Input type="number" min={0} max={23} value={cur.hourUtc} onChange={(e) => setS({ ...cur, hourUtc: Number(e.target.value) })} /></Field>
            <Field label="Keep backups for (days)"><Input type="number" min={1} value={cur.retentionDays} onChange={(e) => setS({ ...cur, retentionDays: Number(e.target.value) })} /></Field>
            <Field label="Always keep at least"><Input type="number" min={1} value={cur.keepAtLeast} onChange={(e) => setS({ ...cur, keepAtLeast: Number(e.target.value) })} /></Field>
            <Button loading={busy === "save"} onClick={() => go("save", async () => { await put("/console/backups/settings", cur); setS(null); mutate(); toast({ tone: "ok", text: "Saved" }); })}>Save schedule</Button>
          </div>
          <div className="card p-5 text-sm muted">
            <b className="text-(--text)">Restoring</b><br />Restores are run on the server so nobody can overwrite live data from a browser. Restore into a new database with <code className="text-xs">pnpm --filter @sampbidx/api backup restore &lt;file&gt; &lt;database-url&gt;</code>, check it, then point the platform at it. Full steps, recovery time and recovery point targets are in docs/DISASTER-RECOVERY.md.
          </div>
        </div>
      </div>
    </div>
  );
}
