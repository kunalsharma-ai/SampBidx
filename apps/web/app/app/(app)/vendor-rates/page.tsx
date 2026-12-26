import { redirect } from "next/navigation";
/** Rate history is a part of the Vendor Dashboard now. Old links and bookmarks still arrive with their filters. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = new URLSearchParams({ tab: "rates" });
  for (const [k, v] of Object.entries(await searchParams)) if (["country", "vendor", "compare"].includes(k) && typeof v === "string") q.set(k, v);
  redirect(`/app/dashboards/vendors?${q}`);
}
