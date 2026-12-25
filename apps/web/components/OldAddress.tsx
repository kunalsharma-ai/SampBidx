"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** An address from before requests and bids became one. Filters in the address are kept. */
export function OldAddress({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => { router.replace(`${to}${window.location.search}`); }, [router, to]);
  return null;
}
