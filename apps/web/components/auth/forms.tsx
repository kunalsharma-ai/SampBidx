"use client";
import { ClipboardEvent, KeyboardEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { Check, Eye, EyeOff, Lock, X } from "lucide-react";
import { passwordProblems } from "@sampbidx/core";
import { api, put } from "@/lib/api";
import { homeFor } from "@/lib/routing";
import { cx } from "@/lib/format";
import type { Me } from "@/lib/types";
import { readAuthAppearance, type AuthVariant } from "./AuthShell";

export const PW_RULES = ["Use at least 12 characters", "Add an uppercase letter", "Add a lowercase letter", "Add a number", "Add a symbol"];

export function PasswordInput({ value, onChange, autoComplete = "current-password", id, invalid, autoFocus, placeholder }: { value: string; onChange: (v: string) => void; autoComplete?: string; id?: string; invalid?: boolean; autoFocus?: boolean; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Lock className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" />
      <input id={id} type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} placeholder={placeholder}
        aria-invalid={invalid || undefined} className={cx("inp w-full ps-9 pe-10", invalid && "border-(--bad)!")} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 muted hover:text-(--text)">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
    </div>
  );
}

export function StrengthMeter({ password, context = [] }: { password: string; context?: string[] }) {
  const problems = useMemo(() => passwordProblems(password, undefined, context), [password, context]);
  const met = password ? PW_RULES.filter((r) => !problems.includes(r)).length : 0;
  const colour = met <= 2 ? "var(--bad)" : met < 5 ? "var(--warn)" : "var(--ok)";
  const extra = problems.filter((p) => !PW_RULES.includes(p));
  return (
    <div className="space-y-2" aria-live="polite">
      <div className="strength flex gap-1.5">{PW_RULES.map((_, i) => <i key={i} style={i < met ? { background: colour } : undefined} />)}</div>
      <ul className="grid grid-cols-2 gap-1 text-xs">
        {PW_RULES.map((r) => { const ok = !!password && !problems.includes(r); return <li key={r} className={cx("flex items-center gap-1.5", ok ? "text-(--ok)" : "muted")}>{ok ? <Check className="size-3.5" /> : <X className="size-3.5" />}{r.replace(/^Use |^Add /, "")}</li>; })}
      </ul>
      {password && extra.length > 0 && <p className="text-xs text-(--bad)">{extra.join(". ")}</p>}
    </div>
  );
}

/** Six boxes for a one-time code. Accepts paste and the phone's one-time-code autofill. */
export function OtpInput({ value, onChange, autoFocus = true, invalid }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; invalid?: boolean }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  useEffect(() => { if (autoFocus) refs.current[0]?.focus(); }, [autoFocus]);
  const set = (i: number, d: string) => {
    const arr = value.padEnd(6, " ").split("");
    arr[i] = d || " ";
    onChange(arr.join("").replace(/\s+$/, "").replace(/ /g, ""));
  };
  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !value[i] && i > 0) refs.current[i - 1]?.focus();
    if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
    if (e.key === "ArrowRight" && i < 5) refs.current[i + 1]?.focus();
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (digits) { e.preventDefault(); onChange(digits); refs.current[Math.min(digits.length, 5)]?.focus(); }
  };
  return (
    <div className="flex justify-center gap-2" role="group" aria-label="6-digit code">
      {Array.from({ length: 6 }).map((_, i) => (
        <motion.input key={i} ref={(el) => { refs.current[i] = el; }} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
          className={cx("otp-box", invalid && "border-(--bad)!")} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={6} aria-label={`Digit ${i + 1}`}
          value={value[i] ?? ""} onPaste={onPaste} onKeyDown={(e) => onKey(i, e)}
          onChange={(e) => {
            const d = e.target.value.replace(/\D/g, "");
            if (d.length > 1) { onChange(d.slice(0, 6)); refs.current[Math.min(d.length, 5)]?.focus(); return; }
            set(i, d);
            if (d && i < 5) refs.current[i + 1]?.focus();
          }} />
      ))}
    </div>
  );
}

export function useCountdown(seconds: number, key: unknown) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    setLeft(seconds);
    if (!seconds) return;
    const t = setInterval(() => setLeft((l) => (l <= 1 ? (clearInterval(t), 0) : l - 1)), 1000);
    return () => clearInterval(t);
  }, [seconds, key]);
  return left;
}

export function Alert({ tone = "bad", children }: { tone?: "bad" | "ok" | "info"; children: ReactNode }) {
  const c = tone === "bad" ? "var(--bad)" : tone === "ok" ? "var(--ok)" : "var(--accent)";
  return <motion.div role={tone === "bad" ? "alert" : "status"} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="rounded-(--radius-sm) border px-3 py-2 text-sm" style={{ borderColor: `color-mix(in srgb, ${c} 45%, transparent)`, background: `color-mix(in srgb, ${c} 10%, transparent)`, color: c }}>{children}</motion.div>;
}

export const GREET_FLAG = "sbx-greet";
const WS_KEY = "sbx-auth-ws";
export const rememberedWorkspace = (): AuthVariant => { try { const v = localStorage.getItem(WS_KEY); return v === "manager" || v === "executive" ? v : "super"; } catch { return "super"; } };
export const rememberWorkspace = (v: AuthVariant) => { try { if (v !== "console") localStorage.setItem(WS_KEY, v); } catch { /* ignore */ } };

/**
 * After the first factor succeeds: mark that a welcome greeting is due, carry the appearance
 * chosen on the sign-in page over to the account if the person has not set one, and open the workspace.
 */
export async function finishSignIn(stage: string, isConsole: boolean, push: (href: string) => void) {
  sessionStorage.setItem(GREET_FLAG, String(Date.now()));
  if (stage === "PASSWORD_CHANGE") return push(`/create-password${isConsole ? "?console=1" : ""}`);
  if (stage === "MFA") return push(`/verify${isConsole ? "?console=1" : ""}`);
  if (stage === "MFA_SETUP") return push("/console/setup");
  const me = await api<Me>("/auth/me");
  const a = readAuthAppearance();
  if (a && me.appearancePolicy?.canCustomise && me.preferences.theme === "signature" && me.preferences.colorMode === "system" && (a.theme !== "signature" || a.colorMode !== "system")) {
    await put("/auth/preferences", { ...me.preferences, theme: a.theme, colorMode: a.colorMode }).catch(() => undefined);
  }
  if (me.level !== "console") rememberWorkspace(me.level);
  push(homeFor(me.level));
}

/** Remembered workspace style, read after hydration so server and browser render the same first frame. */
export function useRememberedWorkspace(): AuthVariant {
  const [v, setV] = useState<AuthVariant>("super");
  useEffect(() => setV(rememberedWorkspace()), []);
  return v;
}
