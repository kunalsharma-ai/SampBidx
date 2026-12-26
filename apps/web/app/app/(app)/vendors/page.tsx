"use client";
import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { VendorPages } from "@/components/features/desk/VendorDesk";
import { canUse, useMe } from "@/lib/hooks";

/** ?open=<id> opens one vendor: on its own page, or in the plain directory for people without the Vendor Dashboard. */
function Page() {
  const open = useSearchParams().get("open"); const router = useRouter(); const { data: me } = useMe();
  const own = !!open && canUse(me, "vendor_dashboard") && canUse(me, "vendors");
  useEffect(() => { if (own) router.replace(`/app/dashboards/vendors/${encodeURIComponent(open)}`); }, [own, open, router]);
  return own ? null : <VendorPages base="/app" view="directory" />;
}
export default function P() { return <Suspense><Page /></Suspense>; }
