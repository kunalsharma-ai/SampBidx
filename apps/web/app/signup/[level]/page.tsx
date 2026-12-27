"use client";
import { Suspense, use, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { SignupForm } from "@/components/auth/SignupForm";

/** Joining an organisation with an invitation code. Older addresses for new organisations lead to the free account. */
function Join({ level }: { level: string }) {
  const code = useSearchParams().get("code") ?? ""; const router = useRouter();
  const own = !code && ["organisation", "super"].includes(level);
  useEffect(() => { if (own) router.replace("/signup"); }, [own, router]);
  return <AuthShell variant="app" wide title="Join your team" lead="Your invitation decides your role and team. Confirm your email and you are in.">{!own && <SignupForm invited code={code} />}</AuthShell>;
}
export default function Page({ params }: { params: Promise<{ level: string }> }) {
  const { level } = use(params);
  return <Suspense><Join level={level} /></Suspense>;
}
