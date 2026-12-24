"use client";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Hourglass, MailCheck, Send, TimerOff } from "lucide-react";
import { Badge, Button, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";

export interface InvitationState {
  state: "waiting" | "expired" | "withdrawn" | "none"; sentAt: string | null; expiresAt: string | null; resends: number;
  delivery: "pending" | "accepted" | "delivered" | "failed" | "bounced" | null; error: string | null; attempts: number; nextAttemptAt: string | null;
}

/** Where an invitation stands. "Sent" means that the mail server took it; "Delivered" only when the provider confirmed it. */
export function invitationLabel(i: InvitationState | null | undefined): { label: string; tone: "ok" | "warn" | "bad" | "info" | "neutral" } {
  if (!i || i.state === "none") return { label: "Not invited yet", tone: "neutral" };
  if (i.state === "withdrawn") return { label: "Invitation withdrawn", tone: "neutral" };
  if (i.state === "expired") return { label: "Invitation expired", tone: "bad" };
  if (i.delivery === "failed") return { label: "Invitation not sent", tone: "bad" };
  if (i.delivery === "bounced") return { label: "Invitation bounced", tone: "bad" };
  if (i.delivery === "pending") return { label: "Invitation waiting to be sent", tone: "warn" };
  return { label: i.delivery === "delivered" ? "Invitation delivered" : "Invitation sent", tone: "info" };
}
export function InvitationBadge({ i }: { i: InvitationState | null | undefined }) {
  const x = invitationLabel(i);
  return <Badge tone={x.tone}>{x.label}</Badge>;
}

/** What became of the e-mail right after someone was invited or a password was reset. */
export function MailOutcome({ i, email, kind = "invitation" }: { i: InvitationState; email: string; kind?: "invitation" | "password" }) {
  const bad = i.delivery === "failed" || i.delivery === "bounced";
  const wait = i.delivery === "pending";
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <span className={`grid size-11 shrink-0 place-items-center rounded-full ${bad ? "bg-(--bad)/15 text-(--bad)" : wait ? "bg-(--warn)/15 text-(--warn)" : "bg-(--ok)/15 text-(--ok)"}`}>{bad ? <AlertTriangle className="size-5" /> : wait ? <Hourglass className="size-5" /> : <MailCheck className="size-5" />}</span>
        <div className="min-w-0">
          <div className="font-bold">{bad ? "The e-mail could not be sent" : wait ? "The e-mail is waiting to be sent" : kind === "password" ? "Password link sent" : "Invitation sent"}</div>
          <div className="break-all text-sm muted" data-no-translate>{email}</div>
        </div>
      </div>
      {(bad || wait) && i.error && <p className="rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm" data-no-translate>{i.error}</p>}
      <p className="text-sm muted">{bad ? "The account exists. Correct the mail connection or the address, then send the e-mail again." : wait ? "SampBidX tries again by itself for several hours. You can also send it again later." : kind === "password" ? "The old password no longer works. The person opens the link in the e-mail and chooses a new one." : "The person opens the link in the e-mail, chooses a password and can then sign in. Nobody else sees the link or the password."}</p>
      {i.expiresAt && !bad && <p className="flex items-center gap-2 text-sm"><Clock className="size-4 muted" /><span className="muted">Link valid until</span> <b>{fmtDateTime(i.expiresAt)}</b></p>}
    </div>
  );
}

/** Status of an open invitation with the actions an administrator has. */
export function InvitationPanel({ i, email, resendUrl, revokeUrl, onChanged }: { i: InvitationState | null | undefined; email: string; resendUrl: string; revokeUrl?: string; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); try { await fn(); onChanged(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(null); };
  const x = invitationLabel(i);
  const Icon = x.tone === "bad" ? (i?.state === "expired" ? TimerOff : AlertTriangle) : x.tone === "warn" ? Hourglass : CheckCircle2;
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-xl border bg-(--surface-2) p-4 text-sm">
      <Icon className={`mt-0.5 size-5 shrink-0 ${x.tone === "bad" ? "text-(--bad)" : x.tone === "warn" ? "text-(--warn)" : "text-(--accent)"}`} />
      <div className="min-w-0 flex-1">
        <div className="font-bold">{x.label}</div>
        <p className="muted">This account is not active yet: the person has to open the link in the e-mail and choose a password.</p>
        {i?.sentAt && <p className="mt-1 text-xs muted"><span>Last e-mail</span> {fmtDateTime(i.sentAt)}{i.expiresAt && <> · <span>Link valid until</span> {fmtDateTime(i.expiresAt)}</>}</p>}
        {i?.error && i.delivery !== "accepted" && i.delivery !== "delivered" && <p className="mt-1 break-words text-xs text-(--bad)" data-no-translate>{i.error}</p>}
      </div>
      <div className="flex gap-2">
        <Button size="sm" icon={<Send className="size-3.5" />} loading={busy === "send"} onClick={() => run("send", async () => { const r = await post<InvitationState>(resendUrl); toast(r.delivery === "failed" ? { tone: "bad", text: r.error ?? "The e-mail could not be sent" } : { tone: "ok", text: r.delivery === "pending" ? "The e-mail is waiting to be sent" : `Sent to ${email}` }); })}>Send again</Button>
        {revokeUrl && i?.state !== "withdrawn" && <Button size="sm" variant="ghost" loading={busy === "stop"} onClick={() => run("stop", async () => { await post(revokeUrl); toast({ tone: "ok", text: "Invitation withdrawn. The place is free again." }); })}>Withdraw</Button>}
      </div>
    </div>
  );
}
