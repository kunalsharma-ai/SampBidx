"use client";
import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { LogIn } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { AuthButton } from "@/components/auth/fields";
import { Alert, finishSignIn, PasswordField } from "@/components/auth/forms";
import { api, post, ApiError } from "@/lib/api";
import { returnTo } from "@/lib/routing";

/** Somebody came with a Sampledge account, and the SampBidx account with that address never confirmed it. Its password shows that both are theirs. */
export default function Connect() {
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<{ email: string | null }>("/auth/sso/sampguard/pending").then((r) => setEmail(r.email)).catch(() => setEmail(null)); }, []);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const r = await post<{ stage: string; returnTo: string | null }>("/auth/sso/sampguard/confirm", { password: pw }); returnTo(r.returnTo); await finishSignIn(r.stage, false); }
    catch (x) { setErr(x instanceof ApiError ? x.message : "Something went wrong. Try again."); setBusy(false); }
  }
  return (
    <AuthShell variant="app">
      {email === null ? <div className="space-y-5">
        <h1 className="text-2xl font-extrabold tracking-tight">This took too long</h1>
        <p className="text-sm muted">Go back to the sign-in page and start again.</p>
        <Link href="/login" className="ab"><span className="ab-in"><span>Go to sign in</span></span></Link>
      </div> : email && <form onSubmit={submit} noValidate className="space-y-4">
        <div><h1 className="text-2xl font-extrabold tracking-tight">Connect your accounts</h1><p className="mt-1 text-sm muted">SampBidx has an account for this address already. Enter its password once. After that, your Sampledge account opens it.</p></div>
        <p className="break-all font-bold" data-no-translate>{email}</p>
        <PasswordField label="SampBidx password" value={pw} onChange={setPw} autoFocus />
        <Link href="/forgot-password" className="px-link">Forgot password?</Link>
        {err && <Alert>{err}</Alert>}
        <AuthButton type="submit" busy={busy} disabled={!pw} icon={<LogIn />}>Connect and sign in</AuthButton>
      </form>}
    </AuthShell>
  );
}
