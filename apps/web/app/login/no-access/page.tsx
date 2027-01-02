"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import type { SignInOptions } from "@/components/auth/LoginForm";
import { api } from "@/lib/api";

/** Somebody signed in with a Sampledge account that has no account in SampBidx. Nothing was created. */
export default function NoAccess() {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { api<{ sso: SignInOptions }>("/auth/options").then((o) => setUrl(o.sso.registerUrl)).catch(() => undefined); }, []);
  return (
    <AuthShell variant="app">
      <div className="space-y-5">
        <h1 className="text-2xl font-extrabold tracking-tight">You have no access to SampBidx yet</h1>
        <p className="text-sm muted">Your Sampledge account works, and SampBidx has no account for it. If your company uses SampBidx, ask your administrator to invite you.</p>
        {url && <a href={url} className="ab"><span className="ab-in"><span>Start a free trial</span></span></a>}
        <p><Link href="/login" className="px-link">Back to sign in</Link></p>
      </div>
    </AuthShell>
  );
}
