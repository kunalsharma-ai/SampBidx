"use client";
import { useState } from "react";
import { contactWithMail, entryOf, mailKey, placeRecipient, RECIPIENT_LINES, suggestRecipients, type BidRecipientEntry, type RecipientLists } from "@sampbidx/core";
import { api, post } from "@/lib/api";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { fromContact, type Client, type ClientValue } from "../bids/ClientPick";
import { isMail, type PersonBody } from "./ContactDialog";

/** What a draft keeps: the lists without the main recipient, who is the contact person of the bid. `main` holds details the form has no field for. */
export type KeptRecipients = RecipientLists & { clientId: string; main?: BidRecipientEntry };

/** The recipients of a bid that is being written. The main recipient and the contact person of the form are always the same person. */
export function useBidRecipients(client: ClientValue, setClient: (v: ClientValue) => void) {
  const { data: me } = useMe();
  const [own, setKept] = useState<KeptRecipients | null>(null); const kept = own?.clientId === client.clientId ? own : null;
  const { data: c, mutate } = useApi<Client>(client.clientId ? `/bid-form/clients/${client.clientId}` : null, { keepPreviousData: false });
  const people = c?.contacts ?? [], email = isMail(client.contactEmail) ? mailKey(client.contactEmail) : "";
  const known = email ? contactWithMail(people, [email]) : undefined;
  const main: BidRecipientEntry | null = !email ? null : known ? entryOf(known, email) : { designation: null, department: null, notes: null, category: null, ...(kept?.main?.email === email ? kept.main : {}), email, name: client.contactName || null, phone: client.contactPhone || null, source: client.contactName ? "BID_ONLY" : "TYPED", contactId: null };
  const rest: RecipientLists = kept ?? { ...suggestRecipients(people, main), to: [] };
  const value: RecipientLists = main ? placeRecipient({ to: rest.to, cc: rest.cc, bcc: rest.bcc }, main, "to", true) : { to: rest.to, cc: rest.cc, bcc: rest.bcc };
  // The same rule as RecipientsService.check on the server, so that the form says it beside the field and not after the last step.
  const mayType = !me || canDo(me, "client_contacts", "create") || canUse(me, "mailer", "full");
  const refused = !c || mayType ? [] : RECIPIENT_LINES.flatMap((l) => value[l].map((x) => x.email)).filter((x) => !contactWithMail(people, [x]));
  const change = (v: RecipientLists) => {
    // Without a contact person the first of the other recipients takes the place.
    const first = v.to[0]; setKept({ clientId: client.clientId, to: v.to.slice(1), cc: v.cc, bcc: v.bcc, main: first });
    if (first?.email === main?.email) return;
    const p = first && contactWithMail(people, [first.email]);
    setClient({ clientId: client.clientId, ...(first ? { ...fromContact(p), contactName: first.name ?? "", contactEmail: first.email, contactPhone: first.phone ?? "" } : fromContact()) });
  };
  const create = async (b: PersonBody) => { const r = await post<{ contactId: string; client: Client }>(`/bid-form/clients/${client.clientId}/contacts`, b); await mutate(r.client, { revalidate: false }); return r.client.contacts.find((x) => x.id === r.contactId)!; };
  /** Reads the contacts again, for example after the client was changed in its own form. */
  const reload = async () => { await mutate(await api<Client>(`/bid-form/clients/${client.clientId}`), { revalidate: false }); };
  return { client: c, people, value, refused, mainRefused: !!main && refused.includes(main.email), change, create, reload, kept: own, restore: setKept, chosen: !!kept };
}
