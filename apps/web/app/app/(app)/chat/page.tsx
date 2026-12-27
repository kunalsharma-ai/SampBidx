"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { openConnect } from "@/lib/connect";
import { canUse, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";

/** The old Team Chat address: all chat is in SampConnect now. */
export default function P() {
  const router = useRouter();
  const { data: me } = useMe();
  useEffect(() => {
    if (!me) return;
    openConnect();
    router.replace(canUse(me, "sampconnect") ? `${APP}/chat-directory` : APP);
  }, [me, router]);
  return null;
}
