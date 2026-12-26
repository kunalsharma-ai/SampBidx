"use client";
import { AppMark } from "@/components/brand/AppBrand";
import { useState } from "react";
import { ExternalLink, MessagesSquare, RefreshCw, Users } from "lucide-react";
import { Badge, Button, Empty, Field, Select, Skeleton, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { timeAgo } from "@/lib/format";

export type ChatRecord = "bid" | "rfq" | "client";

/**
 * Opens a SAMPCONNECT chat in a new tab, already signed in. The address works once and for a minute, so it is
 * asked for at the click and never shown. The tab is opened first because browsers block one that opens after a wait.
 */
export function useChatTab() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  /** @param key marks which button is busy */
  const go = async (key: string, path: string, body: object, after?: () => void) => {
    const tab = window.open("", "_blank");
    if (!tab) return toast({ tone: "bad", text: "Your browser blocked the new tab. Allow pop-ups for SampBidX and try again." });
    tab.document.title = "SAMPCONNECT";
    setBusy(key);
    try {
      const { url } = await post<{ url: string }>(path, body);
      tab.opener = null;
      tab.location.replace(url);
    } catch (e) {
      tab.close();
      toast({ tone: "bad", text: errorText(e) });
    } finally { setBusy(null); after?.(); }
  };
  return { go, busy };
}

function useOpenChat() {
  const { go, busy } = useChatTab();
  return { open: (type: ChatRecord, id: string) => go(id, "/integrations/sampconnect/open", { type, id }), busy: !!busy };
}

/** Shown on a bid, RFQ or client only while the chat can really be opened. */
export function SampConnectButton({ type, id }: { type: ChatRecord; id: string }) {
  const { data: me } = useMe();
  const { data: i } = useApi<{ chatReady?: boolean }>(canUse(me, "sampconnect", "edit") ? "/integrations/sampconnect" : null, { shouldRetryOnError: false });
  const { open, busy } = useOpenChat();
  if (!i?.chatReady) return null;
  return <Button variant="ghost" icon={<AppMark app="sampconnect" size={20} />} loading={busy} onClick={() => void open(type, id)}>SampConnect chat</Button>;
}

type Person = { id: string; name: string; email: string; workspace: string | null; status: "LINKED" | "NO_ACCOUNT" | "NOT_CHECKED"; checkedAt: string | null };
const PERSON: Record<Person["status"], { label: string; tone: "ok" | "warn" | "neutral" }> = {
  LINKED: { label: "Linked", tone: "ok" }, NO_ACCOUNT: { label: "No account", tone: "warn" }, NOT_CHECKED: { label: "Not checked", tone: "neutral" },
};

/** SAMPTREK & integrations > SAMPCONNECT > Sync and actions. */
export function SampConnectActions({ chatReady, canSync, reload }: { chatReady: boolean; canSync: boolean; reload: () => void }) {
  const { data: me } = useMe();
  const kinds = ([["bid", "Bid", "bids"], ["rfq", "New request", "rfqs"], ["client", "Client", "clients"]] as const).filter(([, , f]) => canUse(me, f));
  const [picked, setType] = useState<ChatRecord | null>(null);
  const type = picked ?? kinds[0]?.[0] ?? "bid";
  const [id, setId] = useState("");
  const { open, busy } = useOpenChat();
  const { data: rows } = useApi<{ id: string; ref?: string; code?: string; title?: string; name?: string }[]>(!chatReady || !kinds.length ? null : type === "client" ? "/companies?kind=clients" : `/${type}s`, { keepPreviousData: false });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card space-y-4 p-5">
        <h3 className="flex items-center gap-2 font-semibold"><MessagesSquare className="size-4" />Open the chat of a record</h3>
        <p className="text-sm text-[var(--muted)]">Every bid and client has one chat in SAMPCONNECT. The people who work on the record are added when it is opened, and it opens with you signed in. The same button is on the bid and client pages.</p>
        {!chatReady ? <p className="rounded-lg border border-dashed border-[var(--line)] p-3 text-sm">Chats are off until a Super Admin confirms, under Configuration, that new record channels are private in SAMPCONNECT.</p> : <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Type"><Select value={type} onChange={(e) => { setType(e.target.value as ChatRecord); setId(""); }}>{kinds.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</Select></Field>
            <Field required label="Record" className="sm:col-span-2"><Select value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose…</option>{rows?.map((r) => <option key={r.id} value={r.id} data-no-translate>{`${r.ref ?? r.code} ${r.title ?? r.name}`}</option>)}</Select></Field>
          </div>
          <Button icon={<ExternalLink className="size-4" />} disabled={!id} loading={busy} onClick={() => void open(type, id)}>Open chat</Button>
        </>}
      </div>
      {canSync && <People reload={reload} />}
    </div>
  );
}

function People({ reload }: { reload: () => void }) {
  const toast = useToast();
  const { data, mutate } = useApi<Person[]>("/integrations/sampconnect/people");
  const [busy, setBusy] = useState(false);
  const sync = async () => {
    setBusy(true);
    try {
      const r = await post<{ linked: number; noAccount: number; remaining: number }>("/integrations/sampconnect/sync-users");
      toast({ tone: r.remaining ? "info" : "ok", text: `${r.linked} linked, ${r.noAccount} without an account${r.remaining ? `. ${r.remaining} not checked yet: run it again` : ""}` });
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    await mutate(); reload(); setBusy(false);
  };
  const order = { NO_ACCOUNT: 0, NOT_CHECKED: 1, LINKED: 2 };
  const rows = data && [...data].sort((a, b) => order[a.status] - order[b.status]);
  return (
    <div className="card space-y-4 p-5">
      <h3 className="flex items-center gap-2 font-semibold"><Users className="size-4" />People</h3>
      <p className="text-sm text-[var(--muted)]">Links each active SampBidX user to the SAMPCONNECT account with the same email. Accounts are not created: invite the people without one in SAMPCONNECT, then sync again.</p>
      <Button icon={<RefreshCw className="size-4" />} loading={busy} onClick={sync}>Sync users now</Button>
      {!rows ? <Skeleton className="h-32" /> : !rows.length ? <Empty title="No active users" /> : (
        <ul className="max-h-80 divide-y divide-[var(--line)] overflow-auto rounded-lg border border-[var(--line)]">
          {rows.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1"><div className="truncate font-medium" data-no-translate>{p.name}</div><div className="truncate text-xs text-[var(--muted)]" data-no-translate>{[p.email, p.workspace].filter(Boolean).join(" · ")}</div></div>
              {p.checkedAt && <span className="whitespace-nowrap text-xs text-[var(--muted)]">{timeAgo(p.checkedAt)}</span>}
              <Badge tone={PERSON[p.status].tone}>{PERSON[p.status].label}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
