"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { BrandLoader } from "@/components/brand/Logo";
import { api } from "@/lib/api";
import { homeFor } from "@/lib/routing";
import type { Me } from "@/lib/types";

/** The public address goes straight to the common workspace sign-in. The Console is not linked from here. */
export default function Home() {
  const router = useRouter();
  useEffect(() => {
    api<Me>("/auth/me").then((me) => router.replace(me.stage === "FULL" && me.level !== "console" ? homeFor(me.level) : "/login")).catch(() => router.replace("/login"));
  }, [router]);
  return <BrandLoader label="SampBidX" />;
}
