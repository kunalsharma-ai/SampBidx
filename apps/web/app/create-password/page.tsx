"use client";
import { FormEvent, Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { KeyRound } from "lucide-react";
import { passwordProblems } from "@sampbidx/core";
import { AuthShell } from "@/components/auth/AuthShell";
import { AuthButton } from "@/components/auth/fields";
import { Alert, PasswordField, StrengthMeter, finishSignIn } from "@/components/auth/forms";
import { post, ApiError } from "@/lib/api";

function CreatePassword() {
  const isConsole = useSearchParams().get("console") === "1";
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const problems = useMemo(() => passwordProblems(next), [next]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) return setErr("The two new passwords do not match");
    setBusy(true);
    setErr(null);
    try {
      const r = await post<{ stage: string }>("/auth/change-password", { currentPassword: current, newPassword: next });
      await finishSignIn(r.stage, isConsole);
    } catch (e) {
      const ae = e as ApiError;
      setErr(ae.fields?.length ? ae.fields.map((f) => f.message).join(". ") : ae.message);
      setBusy(false);
    }
  }

  return (
    <AuthShell variant={isConsole ? "console" : "app"}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="flex items-center gap-3">
          <div className="px-badge"><KeyRound className="size-5" /></div>
          <div><h1 className="text-xl font-extrabold">Create your password</h1><p className="text-sm muted">Required before you continue</p></div>
        </div>
        <p className="text-sm muted">Your temporary password worked once. Now choose a strong password that only you know. Nobody at SampBidX can see it.</p>
        <PasswordField label="Temporary password" autoComplete="current-password" value={current} onChange={setCurrent} />
        <PasswordField label="New password" value={next} onChange={setNext} />
        <StrengthMeter password={next} />
        <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} error={confirm && confirm !== next ? "The passwords do not match" : undefined} />
        {err && <Alert>{err}</Alert>}
        <AuthButton type="submit" busy={busy} disabled={problems.length > 0 || !confirm} icon={<KeyRound />}>Save and continue</AuthButton>
      </form>
    </AuthShell>
  );
}
export default function Page() {
  return <Suspense><CreatePassword /></Suspense>;
}
