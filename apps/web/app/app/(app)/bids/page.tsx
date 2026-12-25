"use client";
import { Suspense } from "react";
import { BidList } from "@/components/features/Bids";
import { RfqTable } from "@/components/features/ops/RfqTable";
import { canUse, useMe } from "@/lib/hooks";

const TEXT = {
  super: ["Bids", "Every bid in your organisation, from the client's request to the result."],
  admin: ["Bids", "Every bid you look after, with its owner, stage and deadline."],
  member: ["My bids", "Your bids, the ones shared with you, and unassigned ones you can take."],
};
export default function P() {
  const { data: me } = useMe();
  if (!me || me.level === "console") return null;
  const [title, subtitle] = TEXT[me.level];
  // The full list needs the request part of a bid; people without it see the quotations only.
  return <Suspense>{canUse(me, "rfqs") ? <RfqTable base="/app" title={title} subtitle={subtitle} /> : <BidList base="/app" title={title} />}</Suspense>;
}
