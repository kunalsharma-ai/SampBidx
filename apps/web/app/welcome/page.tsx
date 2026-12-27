"use client";
import { useEffect } from "react";
import { BrandLoader } from "@/components/brand/Logo";
import { finishSignIn } from "@/components/auth/forms";
import { leaveFor } from "@/lib/routing";

/** Landing page after SampGuard single sign-on: the session cookie is already set. */
export default function Welcome() {
  useEffect(() => { finishSignIn("FULL", false).catch(() => leaveFor("/login?sso=failed")); }, []);
  return <BrandLoader label="Signing you in" />;
}
