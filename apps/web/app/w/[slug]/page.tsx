"use client";
import { use } from "react";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { LoginForm } from "@/components/auth/LoginForm";
import { WorkspaceSide } from "@/components/auth/Sides";
import { useApi } from "@/lib/hooks";

export default function BrandedLogin({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { data } = useApi<{ name?: string; logoUrl?: string; notFound?: boolean }>(`/meta/workspace-brand?slug=${encodeURIComponent(slug)}`);
  return (
    <AuthFrame side={<WorkspaceSide org={data?.name} />}>
      {data?.logoUrl && (/* eslint-disable-next-line @next/next/no-img-element */ <img src={data.logoUrl} alt="" className="mb-4 h-10 w-auto" />)}
      <LoginForm heading={data?.name ? `${data.name}` : "Sign in"} sub={data?.notFound ? "This workspace link is not recognised. You can still sign in with your email." : "Sign in to your organisation's SampBidX workspace."} />
    </AuthFrame>
  );
}
