"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { BrandLoader } from "@/components/brand/Logo";
import { api } from "@/lib/api";
import { canUse } from "@/lib/hooks";
import { homeFor, rememberTarget } from "@/lib/routing";
import type { Me } from "@/lib/types";

/** Links that connected applications hold, such as /bids/<id>, are opened inside the application after the reader has signed in. */
export function RecordLink({ kind, id }: { kind: "bids" | "rfqs" | "clients"; id: string }) {
  const router = useRouter();
  useEffect(() => {
    const path = `/${kind}/${encodeURIComponent(id)}`;
    const signIn = () => { rememberTarget(path); router.replace("/login"); };
    api<Me>("/auth/me").then((me) => {
      if (me.stage !== "FULL") return signIn();
      if (me.level === "console") return router.replace(homeFor(me.level));
      // The history page is its own feature; without it the client opens in the directory.
      router.replace(`${homeFor(me.level)}${kind === "clients" && !canUse(me, "client_history") ? `/clients?open=${encodeURIComponent(id)}` : path}`);
    }).catch(signIn);
  }, [router, kind, id]);
  return <BrandLoader label="SampBidX" />;
}
