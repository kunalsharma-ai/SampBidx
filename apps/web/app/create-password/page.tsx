"use client";
import { FormEvent, Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { Check, KeyRound, X } from "lucide-react";
import { passwordProblems } from "@sampbidx/core";
import { AuthShell } from "@/components/auth/AuthShell";
import { useRememberedWorkspace } from "@/components/auth/forms";
import { Button, Field, Input } from "@/components/ui";
import { api, post, ApiError } from "@/lib/api";
import { homeFor } from "@/lib/routing";
import type { Me } from "@/lib/types";

const RULES = ["Use at least 12 characters", "Add an uppercase letter", "Add a lowercase letter", "Add a number", "Add a symbol"];

function CreatePassword() {
  const router = useRouter();
  const isConsole = useSearchParams().get("console") === "1";
  const ws = useRememberedWorkspace();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const problems = useMemo(() => passwordProblems(next), [next]);
  const strength = next ? (RULES.length - problems.filter((p) => RULES.includes(p)).length) / RULES.length : 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) return setErr("The two new passwords do not match");
    setBusy(true);
    setErr(null);
    try {
      const r = await post<{ stage: string }>("/auth/change-password", { currentPassword: current, newPassword: next });
      if (r.stage === "MFA") return router.push(`/verify${isConsole ? "?console=1" : ""}`);
      if (r.stage === "MFA_SETUP") return router.push("/console/setup");
      const me = await api<Me>("/auth/me");
      router.push(homeFor(me.level));
    } catch (e) {
      const ae = e as ApiError;
      setErr(ae.fields?.length ? ae.fields.map((f) => f.message).join(". ") : ae.message);
      setBusy(false);
    }
  }

  return (
    <AuthShell variant={isConsole ? "console" : ws}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-2xl bg-[linear-gradient(135deg,#f97316,#e11d48)] text-white"><KeyRound className="size-5" /></div>
          <div><h1 className="text-xl font-extrabold">Create your password</h1><p className="text-sm muted">Required before you continue</p></div>
        </div>
        <p className="text-sm muted">Your temporary password worked once. Now choose a strong password that only you know. Nobody at SampBidX can see it.</p>
        <Field label="Temporary password"><Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></Field>
        <Field label="New password"><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required /></Field>
        <div className="h-1.5 overflow-hidden rounded-full bg-(--border)">
          <motion.div className="h-full rounded-full" animate={{ width: `${strength * 100}%`, background: strength < 0.6 ? "#fb7185" : strength < 1 ? "#fbbf24" : "#34d399" }} />
        </div>
        <ul className="grid grid-cols-2 gap-1.5 text-xs">
          {RULES.map((r) => {
            const ok = !!next && !problems.includes(r);
            return <li key={r} className={`flex items-center gap-1.5 ${ok ? "text-(--ok)" : "muted"}`}>{ok ? <Check className="size-3.5" /> : <X className="size-3.5" />}{r.replace(/^Use |^Add /, "")}</li>;
          })}
        </ul>
        <Field label="Confirm new password"><Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required invalid={!!confirm && confirm !== next} /></Field>
        {err && <div role="alert" className="rounded-(--radius-sm) border border-(--bad)/40 bg-(--bad)/10 px-3 py-2 text-sm text-(--bad)">{err}</div>}
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={problems.length > 0 || !confirm}>Save and continue</Button>
      </form>
    </AuthShell>
  );
}
export default function Page() {
  return <Suspense><CreatePassword /></Suspense>;
}
