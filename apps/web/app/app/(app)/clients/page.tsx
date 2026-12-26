"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CompaniesPanel } from "@/components/features/Companies";
import { ClientsHub } from "@/components/features/clients/ClientsHub";
import { canUse, useMe } from "@/lib/hooks";
/** Vendors keep their list under ?kind=vendors. */
function Page() { const vendors = useSearchParams().get("kind") === "vendors"; const { data: me } = useMe(); if (!me) return null; return vendors || !canUse(me, "clients") ? <CompaniesPanel base="/app" /> : <ClientsHub />; }
export default function P() { return <Suspense><Page /></Suspense>; }
