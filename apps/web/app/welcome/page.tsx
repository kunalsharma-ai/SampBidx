"use client";
import { useEffect } from "react";
import { BrandLoader } from "@/components/brand/Logo";
import { finishSignIn } from "@/components/auth/forms";
import { leaveFor, returnTo } from "@/lib/routing";

/** Landing page after signing in with a Sampledge account: the session cookie is already set. */
export default function Welcome() {
  useEffect(() => { const q = new URLSearchParams(window.location.search); returnTo(q.get("to")); finishSignIn(q.get("stage") ?? "FULL", false).catch(() => leaveFor("/login?sso=failed")); }, []);
  return <BrandLoader label="Signing you in" />;
}
