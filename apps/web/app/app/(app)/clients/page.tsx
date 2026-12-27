import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ClientsHub } from "@/components/features/clients/ClientsHub";

/** Every client in one list. Old addresses still arrive: ?open=<id> opens one client, ?kind=vendors leads to the vendors. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { open, kind } = await searchParams; const id = typeof open === "string" ? open : "";
  if (kind === "vendors") redirect(`/app/vendors${id ? `?open=${encodeURIComponent(id)}` : ""}`);
  if (id) redirect(`/app/clients/${encodeURIComponent(id)}`);
  return <Suspense><ClientsHub /></Suspense>;
}
