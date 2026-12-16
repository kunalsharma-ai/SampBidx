"use client";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, Mail, ShieldCheck } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { api, post, ApiError } from "@/lib/api";
import { homeFor } from "@/lib/routing";
import type { Me } from "@/lib/types";

export function LoginForm({ console: isConsole, fixedEmail, heading, sub }: { console?: boolean; fixedEmail?: string; heading: string; sub: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(fixedEmail ?? "");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [forgot, setForgot] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await post<{ stage: string }>(isConsole ? "/auth/console/login" : "/auth/login", { email, password });
      if (r.stage === "PASSWORD_CHANGE") return router.push(`/create-password${isConsole ? "?console=1" : ""}`);
      if (r.stage === "MFA") return router.push(`/verify${isConsole ? "?console=1" : ""}`);
      const me = await api<Me>("/auth/me");
      router.push(homeFor(me.level));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not sign in");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">{heading}</h1>
        <p className="mt-1 text-sm muted">{sub}</p>
      </div>
      <Field label={isConsole ? "Console username" : "Email"}>
        <div className="relative">
          <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 muted" />
          <Input type="email" autoComplete="username" required value={email} readOnly={!!fixedEmail} onChange={(e) => setEmail(e.target.value)} className="pl-9" />
        </div>
      </Field>
      <Field label="Password">
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 muted" />
          <Input type={show ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="pl-9 pr-10" autoFocus />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 muted hover:text-(--text)">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
        </div>
      </Field>
      {err && <div role="alert" className="rounded-(--radius-sm) border border-(--bad)/40 bg-(--bad)/10 px-3 py-2 text-sm text-(--bad)">{err}</div>}
      <Button type="submit" size="lg" className="w-full" loading={busy} icon={<ShieldCheck className="size-4" />}>Sign in securely</Button>
      {!isConsole && (
        <button type="button" className="w-full text-center text-xs muted underline-offset-4 hover:underline" onClick={async () => setForgot((await post<{ message: string }>("/auth/forgot-password", { email })).message)}>Forgot password?</button>
      )}
      {forgot && <p className="text-xs muted">{forgot}</p>}
      {isConsole && <p className="text-center text-xs muted">First time? Use the temporary password from your server setup. You will create your own password next.</p>}
    </form>
  );
}
