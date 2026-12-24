"use client";
import { BidList } from "@/components/features/Bids";
import { useMe } from "@/lib/hooks";
export default function P() { const { data: me } = useMe(); return <BidList base="/app" title={me?.level === "member" ? "My bids" : undefined} />; }
