"use client";
import { Suspense } from "react";
import { RfqTable } from "@/components/features/ops/RfqTable";
import { useMe } from "@/lib/hooks";

const TEXT = {
  super: ["RFQs", "Every RFQ in your organisation, across all teams."],
  admin: ["RFQ Inbox", "Every RFQ you look after, with its owner, stage and deadline."],
  member: ["My RFQs", "Your RFQs, the ones shared with you, and unassigned ones you can take."],
};
export default function P() {
  const { data: me } = useMe();
  if (!me || me.level === "console") return null;
  const [title, subtitle] = TEXT[me.level];
  return <Suspense><RfqTable base="/app" title={title} subtitle={subtitle} /></Suspense>;
}
