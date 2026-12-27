"use client";
import { useEffect, useRef, useState } from "react";
import { addressesOf, type BidRecipientEntry, type BidRecipients, type RecipientLists } from "@sampbidx/core";
import { Skeleton, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import type { Client } from "../bids/ClientPick";
import { RecipientBoard } from "./RecipientBoard";

/** The recipients of a bid that exists already. Every change is saved at once. `onMain` tells the page when the main recipient is another person. */
export function BidRecipientsCard({ bidId, version, editable, onMain, onSaved }: { bidId: string; /** Changes when the bid was saved elsewhere on the page */ version?: number; editable: boolean; onMain?: (e: BidRecipientEntry) => void; onSaved?: () => unknown }) {
  const { data: me } = useMe(); const toast = useToast(); const { data: d, mutate } = useApi<BidRecipients>(`/bids/${bidId}/recipients`);
  const { data: c, mutate: again } = useApi<Client>(d && canUse(me, "clients") ? `/bid-form/clients/${d.client.id}` : null);
  const [now, setNow] = useState<RecipientLists | null>(null); const [state, setState] = useState<"" | "saving" | "saved">(""); const queue = useRef<Promise<unknown>>(Promise.resolve()), last = useRef(0);
  useEffect(() => { void mutate(); }, [version, mutate]);
  if (!d || !me) return <Skeleton className="h-72" />;
  const v = now ?? d;
  const change = (next: RecipientLists) => {
    const main = next.to[0]; if (main && main.email !== v.to[0]?.email) onMain?.(main);
    setNow(next); setState("saving"); const mine = ++last.current, person = main?.email !== v.to[0]?.email;
    // One after the other, so that the newest choice is always the one that stays.
    queue.current = queue.current.then(async () => {
      try { const saved = await put<BidRecipients>(`/bids/${bidId}/recipients`, { to: next.to, cc: next.cc, bcc: next.bcc }); if (mine === last.current) { await mutate(saved, { revalidate: false }); setNow(null); setState("saved"); } if (person) await onSaved?.(); }
      catch (e) { toast({ tone: "bad", text: errorText(e) }); if (mine === last.current) { await mutate(); setNow(null); setState(""); } }
    });
  };
  const n = addressesOf(d);
  return <RecipientBoard client={c ?? d.client} people={c?.contacts ?? []} value={{ to: v.to, cc: v.cc, bcc: v.bcc }} onChange={change} editable={editable && d.editable} mayAdd={canDo(me, "client_contacts", "create")} mayManage={canDo(me, "client_contacts", "manage")} warnings={d.warnings} hiddenBcc={d.hiddenBcc}
    note={state === "saving" ? <span>Saving…</span> : state === "saved" ? <span className="text-(--ok)">Saved with this bid</span> : !d.saved && n.to.length > 0 ? <span className="muted">Suggested from the contact directory. Change it when somebody else should get the e-mails.</span> : undefined}
    onCreate={async (b) => { const r = await post<{ contactId: string; client: Client }>(`/bid-form/clients/${d.client.id}/contacts`, b); await again(r.client, { revalidate: false }); return r.client.contacts.find((x) => x.id === r.contactId)!; }} />;
}
