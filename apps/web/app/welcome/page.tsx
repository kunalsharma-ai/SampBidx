"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { BrandLoader } from "@/components/brand/Logo";
import { finishSignIn } from "@/components/auth/forms";

/** Landing page after SampGuard single sign-on: the session cookie is already set. */
export default function Welcome() {
  const router = useRouter();
  useEffect(() => { finishSignIn("FULL", false, router.replace).catch(() => router.replace("/login?sso=failed")); }, [router]);
  return <BrandLoader label="Signing you in" />;
}
