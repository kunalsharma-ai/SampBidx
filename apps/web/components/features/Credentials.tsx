"use client";
import { useState } from "react";
import { motion } from "motion/react";
import { Check, Copy, KeyRound } from "lucide-react";

export function CredentialsCard({ username, temporaryPassword, loginUrl, expiresInHours }: { username: string; temporaryPassword: string; loginUrl?: string; expiresInHours?: number }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (k: string, v: string) => { await navigator.clipboard.writeText(v); setCopied(k); setTimeout(() => setCopied(null), 1500); };
  const all = `Login: ${loginUrl ?? ""}\nUsername: ${username}\nTemporary password: ${temporaryPassword}`;
  const Row = ({ k, label, v, mono }: { k: string; label: string; v: string; mono?: boolean }) => (
    <div className="flex items-center gap-3 rounded-xl border bg-(--surface-2) px-3 py-2.5">
      <div className="min-w-0 flex-1"><div className="text-[0.68rem] font-semibold uppercase tracking-wider muted">{label}</div><div className={`truncate ${mono ? "font-mono text-base tracking-wide" : "text-sm font-semibold"}`}>{v}</div></div>
      <button onClick={() => copy(k, v)} aria-label={`Copy ${label}`} className="rounded-lg p-2 hover:bg-(--surface)">{copied === k ? <Check className="size-4 text-(--ok)" /> : <Copy className="size-4" />}</button>
    </div>
  );
  return (
    <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="space-y-3">
      <div className="flex items-center gap-3">
        <motion.div initial={{ rotate: -30, scale: 0 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: "spring", delay: 0.1 }} className="grid size-12 place-items-center rounded-2xl bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)"><KeyRound className="size-6" /></motion.div>
        <div><div className="font-bold">Sign-in details ready</div><div className="text-xs muted">Shown only once. Share them securely. The person creates their own password on first sign-in{expiresInHours ? `; this one expires in ${expiresInHours} hours` : ""}.</div></div>
      </div>
      {loginUrl && <Row k="url" label="Login link" v={loginUrl} />}
      <Row k="user" label="Username" v={username} />
      <Row k="pw" label="Temporary password" v={temporaryPassword} mono />
      <button onClick={() => copy("all", all)} className="w-full rounded-xl border border-dashed py-2 text-sm font-semibold hover:bg-(--surface-2)">{copied === "all" ? "Copied" : "Copy all details"}</button>
    </motion.div>
  );
}
