"use client";
import { Suspense, use } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";
import { useRememberedWorkspace } from "@/components/auth/forms";
import { useApi } from "@/lib/hooks";

/** Organisation-branded entry to the same common sign-in. */
export default function BrandedLogin({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const ws = useRememberedWorkspace();
  const { data } = useApi<{ name?: string; logoUrl?: string; notFound?: boolean }>(`/meta/workspace-brand?slug=${encodeURIComponent(slug)}`);
  return (
    <AuthShell variant={ws}>
      {data?.logoUrl && (/* eslint-disable-next-line @next/next/no-img-element */ <img src={data.logoUrl} alt="" className="mb-4 h-10 w-auto" />)}
      <Suspense><LoginForm variant={ws} heading={data?.name ? `${data.name}` : "Sign in"} sub={data?.notFound ? "This workspace link is not recognised. You can still sign in with your email." : "Sign in to your organisation's SampBidX workspace."} /></Suspense>
    </AuthShell>
  );
}
