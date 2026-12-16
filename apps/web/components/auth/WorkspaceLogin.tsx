"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AuthShell } from "./AuthShell";
import { LoginForm } from "./LoginForm";
import { rememberWorkspace, rememberedWorkspace } from "./forms";
import type { AuthVariant } from "./Scenes";

const LOOKS: { key: AuthVariant; label: string; heading: string; sub: string }[] = [
  { key: "super", label: "Super Workspace", heading: "Welcome back", sub: "Sign in to run your organisation's bidding." },
  { key: "manager", label: "Bid Manager", heading: "Sign in to operations", sub: "Your team's RFQs, pricing reviews and deadlines." },
  { key: "executive", label: "Bid Executive", heading: "Ready for today?", sub: "Sign in to your tasks and quotations." },
];

export function WorkspaceLogin() {
  const q = useSearchParams().get("ws");
  const [look, setLook] = useState<AuthVariant>("super");
  useEffect(() => { setLook(q === "manager" || q === "executive" || q === "super" ? q : rememberedWorkspace()); }, [q]);
  const cur = LOOKS.find((l) => l.key === look) ?? LOOKS[0];
  return (
    <AuthShell variant={look}>
      <div className="mb-5">
        <div className="mb-2 text-[11px] font-bold uppercase tracking-widest muted">Workspace style</div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Workspace style">
          {LOOKS.map((l) => <button key={l.key} type="button" className="auth-chip" aria-pressed={look === l.key} onClick={() => { setLook(l.key); rememberWorkspace(l.key); }}>{l.label}</button>)}
        </div>
        <p className="mt-2 text-[11px] muted">One sign-in for every workspace. You will land in the workspace your account belongs to.</p>
      </div>
      <LoginForm variant={look} heading={cur.heading} sub={cur.sub} />
    </AuthShell>
  );
}
