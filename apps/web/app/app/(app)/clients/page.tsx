import { redirect } from "next/navigation";

/** The client list lives in the Client Dashboard. Old links and bookmarks still arrive, with their filters. ?open=<id> opens one client. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = new URLSearchParams(Object.entries(await searchParams).filter((x): x is [string, string] => typeof x[1] === "string"));
  const open = q.get("open"); if (q.get("kind") === "vendors") redirect(`/app/vendors${open ? `?open=${encodeURIComponent(open)}` : ""}`);
  if (open) redirect(`/app/clients/${encodeURIComponent(open)}`); q.set("tab", "clients"); redirect(`/app/dashboards/clients?${q}`);
}
