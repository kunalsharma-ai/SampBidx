"use client";
import { ClipboardEvent, KeyboardEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { Check, Lock, X } from "lucide-react";
import { passwordProblems } from "@sampbidx/core";
import { api, put, ApiError } from "@/lib/api";
import { homeFor, leaveFor, markSignedIn, takeReturn, takeTarget } from "@/lib/routing";
import { cx } from "@/lib/format";
import type { Me } from "@/lib/types";
import { AuthField, CapsNote, EyeButton, useCapsLock } from "./fields";
import { AUTH_PALETTES, DEFAULT_LOOK, readLook } from "./look";

export const PW_RULES = ["Use at least 12 characters", "Add an uppercase letter", "Add a lowercase letter", "Add a number", "Add a symbol"];

export function PasswordField({ label, value, onChange, autoComplete = "new-password", error, autoFocus, required }: { label: string; value: string; onChange: (v: string) => void; autoComplete?: string; error?: string; autoFocus?: boolean; required?: boolean }) {
  const [show, setShow] = useState(false); const caps = useCapsLock();
  return <AuthField label={label} required={required} icon={<Lock />} type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} error={error} note={<CapsNote on={caps.on} />} trailing={<EyeButton shown={show} onToggle={() => setShow((x) => !x)} />} {...caps.props} />;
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

/**
 * After the first factor succeeds: mark that a welcome greeting is due, carry the appearance
 * chosen on the sign-in page over to the account if the person has not set one, and open the application.
 */
/** What the browser says when the server accepted the details but the sign-in did not stay. */
const NOT_KEPT = "Your details are correct, but this browser did not keep the sign-in. Allow cookies for this site, open it with https, and try again.";

/**
 * After the server has accepted a sign-in. The next page is always loaded in full: whatever the page before still held in memory
 * ("not signed in", or data of another person) would otherwise send the person straight back to the sign-in form.
 */
export async function finishSignIn(stage: string, isConsole: boolean) {
  const portal = isConsole ? "console" : "app", q = isConsole ? "?console=1" : "";
  if (stage === "PASSWORD_CHANGE") return leaveFor(`/create-password${q}`);
  if (stage === "MFA") return leaveFor(`/verify${q}`);
  const me = await api<Me>("/auth/me", { timeout: 15_000 }).catch((e) => { throw e instanceof ApiError && e.status === 401 ? new ApiError(0, NOT_KEPT) : e; });
  if ((me.level === "console") !== isConsole) throw new ApiError(0, NOT_KEPT);
  try { sessionStorage.setItem(GREET_FLAG, String(Date.now())); } catch { /* private window */ }
  markSignedIn(portal, true);
  // Colours chosen on the sign-in page become the person's own the first time, unless the organisation decides them.
  const a = readLook(portal), theme = AUTH_PALETTES.find((x) => x.key === a?.palette)?.theme;
  if (a && theme && me.appearancePolicy?.canCustomise && me.preferences.theme === "signature" && me.preferences.colorMode === "system" && (a.palette !== DEFAULT_LOOK[portal].palette || a.colorMode !== "system"))
    await put("/auth/preferences", { ...me.preferences, theme: a.palette !== DEFAULT_LOOK[portal].palette ? theme : me.preferences.theme, colorMode: a.colorMode }).catch(() => undefined);
  leaveFor((me.level !== "console" && takeTarget()) || takeReturn(portal) || homeFor(me.level));
}

/** Shown over the form while the workspace loads. It never makes anybody wait: the next page is already on its way. */
export function Entering({ on, title, text }: { on: boolean; title: string; text: string }) {
  return on ? <div className="px-enter" role="status"><svg viewBox="0 0 80 80" aria-hidden><circle pathLength="1" cx="40" cy="40" r="34" /><path pathLength="1" d="M25 41 L36 52 L56 30" /></svg><b>{title}</b><span>{text}</span><i aria-hidden /></div> : null;
}
