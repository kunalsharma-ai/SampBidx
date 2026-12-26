"use client";
import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ClientsHub } from "@/components/features/clients/ClientsHub";

/** Vendors have their own section; old links with ?kind=vendors lead there. */
function Page() {
  const q = useSearchParams(); const router = useRouter(); const vendors = q.get("kind") === "vendors"; const open = q.get("open");
  useEffect(() => { if (vendors) router.replace(`/app/vendors${open ? `?open=${encodeURIComponent(open)}` : ""}`); }, [vendors, open, router]);
  return vendors ? null : <ClientsHub />;
}
export default function P() { return <Suspense><Page /></Suspense>; }
