"use client";
import { FormEvent, Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShieldCheck, Smartphone } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { AuthButton, AuthField } from "@/components/auth/fields";
import { Alert, finishSignIn } from "@/components/auth/forms";
import { post, ApiError } from "@/lib/api";

function Verify() {
  const isConsole = useSearchParams().get("console") === "1";
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await post("/auth/mfa/verify", { code });
      await finishSignIn("FULL", isConsole);
    } catch (e) {
      setErr((e as ApiError).message);
      setBusy(false);
    }
  }
  return (
    <AuthShell variant={isConsole ? "console" : "app"}>
      <form onSubmit={submit} className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="px-badge"><Smartphone className="size-5" /></div>
          <div><h1 className="text-xl font-extrabold">Two-step verification</h1><p className="text-sm muted">Enter the 6-digit code from your authenticator app</p></div>
        </div>
        <AuthField label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus className="[\&_input]:text-center [\&_input]:text-2xl [\&_input]:tracking-[0.4em]" />
        {err && <Alert>{err}</Alert>}
        <AuthButton type="submit" busy={busy} disabled={code.length < 6} icon={<ShieldCheck />}>Verify</AuthButton>
      </form>
    </AuthShell>
  );
}
export default function Page() {
  return <Suspense><Verify /></Suspense>;
}
