"use client";
import { Fragment, useMemo, useState } from "react";
import { motion } from "motion/react";
import { Activity, AlertTriangle, CheckCircle2, ClipboardCopy, Download, FileText, Fingerprint, Globe2, Inbox, KeyRound, Link2, PlugZap, RefreshCcw, Search, ShieldCheck, UserPlus, XCircle } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { patch, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtDateTime, timeAgo } from "@/lib/format";

interface Cfg { issuer: string | null; clientId: string | null; hasClientSecret: boolean; scopes: string; ssoEnabled: boolean; hasWebhookSecret: boolean; outboundUrl: string | null; status: string; lastError: string | null; lastTestedAt: string | null; lastSsoAt: string | null; lastEventAt: string | null; lastOutboundAt: string | null; redirectUri: string; eventsUrl: string; eventTypes: string[]; endpoints: Record<string, string | undefined> | null }
interface Summary { connection: string; oidc: string; website: string; enquiries: number; registrations: number; pendingVerification: number; approved: number; rejected: number; failedEvents: number; pendingSignups: number; outboxPending: number; outboxFailed: number; lastSuccessAt: string | null }
interface Rec { id: string; eventId: string; type: string; kind: string; status: string; error: string | null; enquiryId: string | null; registrationId: string | null; email: string | null; name: string | null; company: string | null; country: string | null; category: string | null; product: string | null; reviewStatus: string; reviewNote: string | null; data: Record<string, unknown>; receivedAt: string; signupId: string | null }
interface Log { id: string; kind: string; action: string; status: string; message: string | null; ip: string | null; at: string }

const STATUS: Record<string, { tone: "ok" | "warn" | "bad" | "neutral" | "info"; text: string }> = {
  NOT_CONFIGURED: { tone: "neutral", text: "Not connected" }, CONFIGURED: { tone: "warn", text: "Saved, not tested" }, DISCOVERY_OK: { tone: "info", text: "Discovery verified, awaiting first sign-in" },
  CONNECTED: { tone: "ok", text: "Connected" }, ERROR: { tone: "bad", text: "Connection error" }, VERIFIED: { tone: "ok", text: "Verified by a real sign-in" }, SAVED: { tone: "warn", text: "Saved, not tested" },
  RECEIVING: { tone: "ok", text: "Receiving events" }, AWAITING_FIRST_EVENT: { tone: "info", text: "Secret set, awaiting first event" },
};
const st = (k: string) => STATUS[k] ?? { tone: "neutral" as const, text: k };

function Stat({ icon, label, value, tone, i }: { icon: React.ReactNode; label: string; value: React.ReactNode; tone?: string; i: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="card p-4">
      <div className="flex items-center gap-2 text-xs muted wrap-anywhere"><span style={{ color: tone ?? "var(--accent)" }}>{icon}</span>{label}</div>
      <div className="mt-1 text-2xl font-extrabold tabular-nums">{value}</div>
    </motion.div>
  );
}

/** Console: SampGuard OIDC connection and the Sampledge records that arrive through it. */
export function SampGuardCenter() {
  const toast = useToast();
  const cfg = useApi<Cfg>("/console/sampguard");
  const sum = useApi<Summary>("/console/sampguard/summary", { refreshInterval: 30_000 });
  const [tab, setTab] = useState<"records" | "api" | "auth" | "errors" | "setup">("records");
  const [busy, setBusy] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const go = async (k: string, f: () => Promise<void>) => { setBusy(k); try { await f(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); };
  const s = sum.data;
  const c = cfg.data;
  return (
    <div className="space-y-5">
      <PageHeader title="SampGuard identity" subtitle="Single sign-on through SampGuard (OpenID Connect) and the Sampledge website enquiries and registrations it forwards."
        actions={<Button variant="ghost" icon={<RefreshCcw className="size-4" />} onClick={() => { cfg.mutate(); sum.mutate(); }}>Refresh</Button>} />
      {s && c && (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            {[
              { icon: <PlugZap className="size-4" />, label: "Integration connection", v: st(s.connection) },
              { icon: <Fingerprint className="size-4" />, label: "OIDC configuration", v: st(s.oidc) },
              { icon: <Globe2 className="size-4" />, label: "Sampledge connection", v: st(s.website) },
            ].map((x, i) => (
              <motion.div key={x.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="card flex items-center gap-3 p-4">
                <span className="grid size-10 place-items-center rounded-xl" style={{ background: "color-mix(in srgb, var(--accent) 16%, transparent)", color: "var(--accent)" }}>{x.icon}</span>
                <div><div className="text-xs muted">{x.label}</div><Badge tone={x.v.tone}>{x.v.text}</Badge></div>
              </motion.div>
            ))}
          </div>
          {c.lastError && c.status === "ERROR" && <div className="card flex items-start gap-2 border-(--bad)/40 p-3 text-sm text-(--bad)"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{c.lastError}</div>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-8">
            <Stat i={0} icon={<Inbox className="size-4" />} label="Website enquiries" value={s.enquiries} />
            <Stat i={1} icon={<UserPlus className="size-4" />} label="New registrations" value={s.registrations} />
            <Stat i={2} icon={<ShieldCheck className="size-4" />} label="Pending verification" value={s.pendingVerification} tone="var(--warn)" />
            <Stat i={3} icon={<CheckCircle2 className="size-4" />} label="Approved" value={s.approved} tone="var(--ok)" />
            <Stat i={4} icon={<XCircle className="size-4" />} label="Rejected" value={s.rejected} tone="var(--bad)" />
            <Stat i={5} icon={<AlertTriangle className="size-4" />} label="Failed events (7 days)" value={s.failedEvents} tone="var(--bad)" />
            <Stat i={6} icon={<UserPlus className="size-4" />} label="Requests for new organisations" value={s.pendingSignups} />
            <Stat i={7} icon={<Activity className="size-4" />} label="Last successful sync" value={<span className="text-base">{s.lastSuccessAt ? timeAgo(s.lastSuccessAt) : "Never"}</span>} />
          </div>
        </>
      )}
      <Tabs value={tab} onChange={setTab} tabs={[{ key: "records", label: "Incoming records" }, { key: "api", label: "API request log" }, { key: "auth", label: "Authentication log" }, { key: "errors", label: "Error log" }, { key: "setup", label: "Connection settings" }]} />
      {tab === "records" && <Records onChange={() => sum.mutate()} />}
      {tab === "api" && <Logs kind="API" />}
      {tab === "auth" && <Logs kind="AUTH" />}
      {tab === "errors" && <Logs kind="ERROR" />}
      {tab === "setup" && c && <Setup c={c} busy={busy} go={go} onSaved={() => { cfg.mutate(); sum.mutate(); }} onSecret={setSecret} />}
      <Modal open={!!secret} onClose={() => setSecret(null)} title="Event signing secret">
        {secret && <div className="space-y-3 text-sm"><p>Give this to the SampGuard team through a secure channel. It is stored encrypted and is shown only now. Creating a new one stops the old one immediately.</p><div className="flex items-center gap-2 rounded-lg border p-3"><code className="flex-1 break-all text-xs">{secret}</code><Button size="sm" variant="ghost" icon={<ClipboardCopy className="size-3.5" />} onClick={() => navigator.clipboard?.writeText(secret)}>Copy</Button></div></div>}
      </Modal>
    </div>
  );
}

function Setup({ c, busy, go, onSaved, onSecret }: { c: Cfg; busy: string | null; go: (k: string, f: () => Promise<void>) => Promise<void>; onSaved: () => void; onSecret: (s: string) => void }) {
  const toast = useToast();
  const [f, setF] = useState({ issuer: c.issuer ?? "", clientId: c.clientId ?? "", clientSecret: "", scopes: c.scopes, ssoEnabled: c.ssoEnabled, outboundUrl: c.outboundUrl ?? "" });
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => toast({ tone: "ok", text: "Copied" }));
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="card space-y-3 p-5">
        <div className="flex items-center gap-2 font-bold"><Fingerprint className="size-4 text-(--accent)" />OpenID Connect client</div>
        <Field label="Issuer URL" hint="SampGuard's issuer. SampBidX reads /.well-known/openid-configuration from it."><Input value={f.issuer} placeholder="https://sampguard.example.com" onChange={(e) => setF({ ...f, issuer: e.target.value })} /></Field>
        <Field label="Client ID"><Input value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} /></Field>
        <Field label="Client secret" hint={c.hasClientSecret ? "Stored encrypted. Leave empty to keep it." : "Issued by SampGuard when it registers SampBidX."}><Input type="password" autoComplete="off" value={f.clientSecret} placeholder={c.hasClientSecret ? "••••••••••••" : ""} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} /></Field>
        <Field label="Scopes"><Input value={f.scopes} onChange={(e) => setF({ ...f, scopes: e.target.value })} /></Field>
        <div className="flex items-center gap-2 text-sm"><Toggle checked={f.ssoEnabled} onChange={(v) => setF({ ...f, ssoEnabled: v })} label="Show Continue with SampGuard" />Show “Continue with SampGuard” on the sign-in page</div>
        <Field label="SampBidX events URL at SampGuard (optional)" hint="Where SampBidX sends account created, sign-in and sign-out events."><Input value={f.outboundUrl} onChange={(e) => setF({ ...f, outboundUrl: e.target.value })} /></Field>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button loading={busy === "save"} onClick={() => go("save", async () => { await put("/console/sampguard", { ...f, clientSecret: f.clientSecret || undefined }); setF({ ...f, clientSecret: "" }); onSaved(); toast({ tone: "ok", text: "Saved. Run the connection test next." }); })}>Save</Button>
          <Button variant="ghost" icon={<PlugZap className="size-4" />} loading={busy === "test"} onClick={() => go("test", async () => { const r = await post<{ ok: boolean; error?: string }>("/console/sampguard/test"); onSaved(); toast(r.ok ? { tone: "ok", text: "Discovery document and signing keys loaded" } : { tone: "bad", text: r.error ?? "Test failed" }); })}>Test connection</Button>
        </div>
        <p className="text-xs muted">The status becomes Connected only after a real person completes a SampGuard sign-in and the ID token passes every check.</p>
      </div>
      <div className="space-y-5">
        <div className="card space-y-3 p-5">
          <div className="flex items-center gap-2 font-bold"><Link2 className="size-4 text-(--accent)" />Give these to SampGuard</div>
          {[["Redirect URI", c.redirectUri], ["Events URL (SampGuard → SampBidX)", c.eventsUrl]].map(([l, v]) => (
            <div key={l}><div className="text-xs muted">{l}</div><div className="flex items-center gap-2"><code className="flex-1 break-all rounded-lg border px-2 py-1.5 text-xs">{v}</code><Button size="sm" variant="ghost" icon={<ClipboardCopy className="size-3.5" />} onClick={() => copy(v)}>Copy</Button></div></div>
          ))}
          <div><div className="text-xs muted">Event types accepted</div><div className="mt-1 flex flex-wrap gap-1">{c.eventTypes.map((t) => <code key={t} className="rounded border px-1.5 py-0.5 text-[11px]">{t}</code>)}</div></div>
          <div className="flex items-center justify-between gap-3 border-t pt-3">
            <div className="text-sm"><div className="font-bold">Event signing secret</div><div className="text-xs muted">{c.hasWebhookSecret ? "Set. Events must carry a valid X-Samp-Signature." : "Not set. Events are refused until you create one."}</div></div>
            <Button size="sm" variant="ghost" icon={<KeyRound className="size-3.5" />} loading={busy === "secret"} onClick={() => go("secret", async () => { const r = await post<{ secret: string }>("/console/sampguard/webhook-secret"); onSecret(r.secret); onSaved(); })}>{c.hasWebhookSecret ? "Replace" : "Create"}</Button>
          </div>
        </div>
        {c.endpoints && (
          <div className="card space-y-1 p-5 text-xs">
            <div className="mb-2 font-bold text-sm">Discovered endpoints</div>
            {Object.entries(c.endpoints).filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex gap-2"><span className="w-44 shrink-0 muted">{k.replace(/_/g, " ")}</span><code className="break-all">{v}</code></div>)}
            <div className="pt-2 muted">Last tested {c.lastTestedAt ? timeAgo(c.lastTestedAt) : "never"} · last sign-in {c.lastSsoAt ? timeAgo(c.lastSsoAt) : "never"} · last event {c.lastEventAt ? timeAgo(c.lastEventAt) : "never"}</div>
          </div>
        )}
        <div className="card p-5 text-sm">
          <div className="mb-1 flex items-center gap-2 font-bold"><FileText className="size-4 text-(--accent)" />Integration documents</div>
          <p className="text-xs muted">Two specifications describe both sides: SampGuard ↔ SampBidX, and Sampledge website ↔ SampGuard. They are in the repository under docs/integrations.</p>
        </div>
      </div>
    </div>
  );
}

function Records({ onChange }: { onChange: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState({ kind: "", review: "", status: "", q: "", from: "", to: "", page: 1 });
  const qs = useMemo(() => new URLSearchParams(Object.entries(q).filter(([, v]) => v !== "" && v !== 0).map(([k, v]) => [k, String(v)])).toString(), [q]);
  const { data, mutate } = useApi<{ items: Rec[]; total: number; page: number; pageSize: number }>(`/console/sampguard/records?${qs}`);
  const [open, setOpen] = useState<Rec | null>(null);
  const [note, setNote] = useState("");
  const review = async (r: Rec, reviewStatus: string) => { try { await patch(`/console/sampguard/records/${r.id}`, { reviewStatus, note: note || undefined }); setOpen(null); mutate(); onChange(); toast({ tone: "ok", text: "Saved" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const KIND: Record<string, string> = { ENQUIRY: "Enquiry", REGISTRATION: "Registration", REGISTRATION_UPDATE: "Registration update", ACCOUNT_STATUS: "Account status" };
  return (
    <div className="card p-5">
      <div className="mb-4 grid gap-2 md:grid-cols-[1.4fr_repeat(5,1fr)_auto]">
        <div className="relative"><Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input className="ps-9" placeholder="Name, email, company or ID" value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value, page: 1 })} /></div>
        <Select value={q.kind} onChange={(e) => setQ({ ...q, kind: e.target.value, page: 1 })} aria-label="Type"><option value="">All types</option><option value="ENQUIRY">Enquiries</option><option value="REGISTRATION">Registrations</option><option value="ACCOUNT_STATUS">Account status</option></Select>
        <Select value={q.review} onChange={(e) => setQ({ ...q, review: e.target.value, page: 1 })} aria-label="Review"><option value="">Any review</option>{["NEW", "IN_REVIEW", "APPROVED", "REJECTED", "CLOSED"].map((s) => <option key={s} value={s}>{s.replace("_", " ").toLowerCase()}</option>)}</Select>
        <Select value={q.status} onChange={(e) => setQ({ ...q, status: e.target.value, page: 1 })} aria-label="Processing"><option value="">Any processing</option><option value="PROCESSED">Processed</option><option value="FAILED">Failed</option></Select>
        <Input type="date" aria-label="From" value={q.from} onChange={(e) => setQ({ ...q, from: e.target.value, page: 1 })} />
        <Input type="date" aria-label="To" value={q.to} onChange={(e) => setQ({ ...q, to: e.target.value, page: 1 })} />
        <a href={`/api/console/sampguard/records.csv?${qs}`}><Button variant="ghost" icon={<Download className="size-4" />}>CSV</Button></a>
      </div>
      {!data ? null : data.items.length === 0 ? <Empty icon={<Inbox className="size-6" />} title="No records yet" text="Enquiries and registrations from the Sampledge website appear here once SampGuard starts sending events." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs muted"><tr><th className="pb-2 text-start">Received</th><th className="pb-2 text-start">Type</th><th className="pb-2 text-start">ID</th><th className="pb-2 text-start">Person</th><th className="pb-2 text-start">Company</th><th className="pb-2 text-start">Country</th><th className="pb-2 text-start">Status</th><th className="pb-2 text-start">Review</th></tr></thead>
            <tbody>{data.items.map((r) => (
              <tr key={r.id} className="cursor-pointer border-t hover:bg-(--surface-2)" onClick={() => { setOpen(r); setNote(r.reviewNote ?? ""); }}>
                <td className="py-2">{fmtDateTime(r.receivedAt)}</td>
                <td className="py-2"><Badge tone={r.kind === "ENQUIRY" ? "info" : "accent"}>{KIND[r.kind] ?? r.kind}</Badge></td>
                <td className="py-2 font-mono text-xs">{r.enquiryId ?? r.registrationId ?? "-"}</td>
                <td className="py-2"><div className="font-semibold">{r.name ?? "-"}</div><div className="text-xs muted">{r.email}</div></td>
                <td className="py-2">{r.company ?? "-"}</td>
                <td className="py-2">{r.country ?? "-"}</td>
                <td className="py-2">{r.status === "FAILED" ? <Badge tone="bad">Failed</Badge> : r.kind === "REGISTRATION" ? <span className="text-xs">{String(r.data.registration_status ?? "-")} · {String(r.data.verification_status ?? "-")}</span> : <Badge tone="ok">Received</Badge>}</td>
                <td className="py-2"><Badge tone={r.reviewStatus === "APPROVED" ? "ok" : r.reviewStatus === "REJECTED" ? "bad" : r.reviewStatus === "NEW" ? "warn" : "neutral"}>{r.reviewStatus.replace("_", " ").toLowerCase()}</Badge></td>
              </tr>
            ))}</tbody>
          </table>
          <div className="mt-3 flex items-center justify-between text-xs muted"><span>{data.total} records</span><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={q.page <= 1} onClick={() => setQ({ ...q, page: q.page - 1 })}>Previous</Button><Button size="sm" variant="ghost" disabled={q.page * data.pageSize >= data.total} onClick={() => setQ({ ...q, page: q.page + 1 })}>Next</Button></div></div>
        </div>
      )}
      <Modal wide open={!!open} onClose={() => setOpen(null)} title={open ? `${KIND[open.kind] ?? open.kind} ${open.enquiryId ?? open.registrationId ?? ""}` : ""}
        footer={open && (open.kind === "ENQUIRY" || open.kind === "REGISTRATION") ? <>
          {open.kind === "REGISTRATION" && !open.signupId && <Button variant="ghost" icon={<UserPlus className="size-4" />} onClick={async () => { try { const r = await post<{ ref: string }>(`/console/sampguard/records/${open.id}/signup-request`); toast({ tone: "ok", text: `Request ${r.ref} created. Approve it under New organisations.` }); setOpen(null); mutate(); onChange(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Create organisation request</Button>}
          <Button variant="ghost" onClick={() => review(open, "IN_REVIEW")}>In review</Button>
          <Button variant="danger" onClick={() => review(open, "REJECTED")}>Reject</Button>
          <Button onClick={() => review(open, open.kind === "ENQUIRY" ? "CLOSED" : "APPROVED")}>{open.kind === "ENQUIRY" ? "Mark handled" : "Approve"}</Button>
        </> : undefined}>
        {open && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1.5">
              {Object.entries(open.data).filter(([k]) => k !== "consents").map(([k, v]) => <Fragment key={k}><dt className="muted">{k.replace(/_/g, " ")}</dt><dd className="break-all">{v == null || v === "" ? "-" : String(v)}</dd></Fragment>)}
              <dt className="muted">consents</dt><dd>{open.data.consents ? Object.entries(open.data.consents as Record<string, unknown>).map(([k, v]) => `${k}: ${String(v)}`).join(" · ") : "-"}</dd>
              <dt className="muted">event</dt><dd className="font-mono text-xs">{open.type} · {open.eventId}</dd>
              {open.error && <><dt className="muted">problem</dt><dd className="text-(--bad)">{open.error}</dd></>}
            </dl>
            {(open.kind === "ENQUIRY" || open.kind === "REGISTRATION") && <Field label="Review note"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
            <p className="text-xs muted">No SampBidX account is created from a website record. A registration can become a request for a new organisation that you then approve.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Logs({ kind }: { kind: "API" | "AUTH" | "ERROR" }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const { data } = useApi<{ items: Log[]; total: number; pageSize: number }>(`/console/sampguard/logs?kind=${kind}&page=${page}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
  return (
    <div className="card p-5">
      <div className="mb-3 flex gap-2"><div className="relative flex-1"><Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input className="ps-9" placeholder="Search action or message" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div></div>
      {!data ? null : data.items.length === 0 ? <Empty icon={<Activity className="size-6" />} title="Nothing logged yet" /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs muted"><tr><th className="pb-2 text-start">When</th><th className="pb-2 text-start">Action</th><th className="pb-2 text-start">Result</th><th className="pb-2 text-start">Detail</th><th className="pb-2 text-start">From</th></tr></thead>
            <tbody>{data.items.map((l) => (
              <tr key={l.id} className="border-t align-top">
                <td className="py-2 whitespace-nowrap">{fmtDateTime(l.at)}</td>
                <td className="py-2 font-mono text-xs">{l.action}</td>
                <td className="py-2"><Badge tone={l.status === "SUCCESS" ? "ok" : l.status === "DUPLICATE" ? "neutral" : l.status === "REJECTED" ? "warn" : "bad"}>{l.status.toLowerCase()}</Badge></td>
                <td className="py-2 max-w-md">{l.message}</td>
                <td className="py-2 font-mono text-xs muted">{l.ip ?? ""}</td>
              </tr>
            ))}</tbody>
          </table>
          <div className="mt-3 flex items-center justify-between text-xs muted"><span>{data.total} entries</span><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" variant="ghost" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Next</Button></div></div>
        </div>
      )}
    </div>
  );
}
