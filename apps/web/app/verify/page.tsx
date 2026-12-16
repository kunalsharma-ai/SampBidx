"use client";
import { FormEvent, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Smartphone } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { useRememberedWorkspace } from "@/components/auth/forms";
import { Button, Field, Input } from "@/components/ui";
import { api, post, ApiError } from "@/lib/api";
import { homeFor } from "@/lib/routing";
import type { Me } from "@/lib/types";

function Verify() {
  const router = useRouter();
  const isConsole = useSearchParams().get("console") === "1";
  const ws = useRememberedWorkspace();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await post("/auth/mfa/verify", { code });
      const me = await api<Me>("/auth/me");
      router.push(homeFor(me.level));
    } catch (e) {
      setErr((e as ApiError).message);
      setBusy(false);
    }
  }
  return (
    <AuthShell variant={isConsole ? "console" : ws}>
      <form onSubmit={submit} className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-2xl bg-[linear-gradient(135deg,#22d3ee,#6366f1)] text-white"><Smartphone className="size-5" /></div>
          <div><h1 className="text-xl font-extrabold">Two-step verification</h1><p className="text-sm muted">Enter the 6-digit code from your authenticator app</p></div>
        </div>
        <Field label="Code"><Input inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus className="text-center text-2xl tracking-[0.5em]" /></Field>
        {err && <div role="alert" className="text-sm text-(--bad)">{err}</div>}
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={code.length < 6}>Verify</Button>
      </form>
    </AuthShell>
  );
}
export default function Page() {
  return <Suspense><Verify /></Suspense>;
}
