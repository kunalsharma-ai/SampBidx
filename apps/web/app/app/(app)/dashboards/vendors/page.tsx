import { redirect } from "next/navigation";
import { Suspense } from "react";
import { VendorDesk } from "@/components/features/desk/VendorDesk";

/** Lists that used to be tabs of this dashboard are pages of Vendor Management now. Old links and bookmarks still arrive, with their filters. */
const MOVED: Record<string, string> = { vendors: "", requests: "/requests", compare: "/compare", orders: "/orders", rates: "/rates", ranking: "/ranking" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab, ...rest } = await searchParams;
  if (typeof tab === "string" && tab in MOVED) {
    const q = new URLSearchParams(Object.entries(rest).filter((x): x is [string, string] => typeof x[1] === "string"));
    redirect(`/app/vendors${MOVED[tab]}${q.size ? `?${q}` : ""}`);
  }
  return <Suspense><VendorDesk base="/app" /></Suspense>;
}
