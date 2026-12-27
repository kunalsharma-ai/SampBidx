"use client";
import "./subscription.css";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, FileText, LogOut, MessagesSquare, RefreshCw, Sparkles, UserRound, X } from "lucide-react";
import { errorText, useToast } from "@/components/ui";
import { useSignOut } from "@/components/shells/common";
import { useApi, useMe } from "@/lib/hooks";
import { LOCKED_EVENT, post } from "@/lib/api";
import { useRealtime } from "@/lib/realtime";
import { APP } from "@/lib/routing";
import { useConnect } from "@/lib/connect";
import { cx, fmtDay } from "@/lib/format";

type Ticket = { id: string; number: number } | null;
export interface Subscription {
  phase: "NONE" | "ACTIVE" | "EXPIRING" | "GRACE" | "LOCKED"; serverNow: string; endsAt: string | null; locksAt: string | null; daysLeft: number | null; graceDaysLeft: number; reminderDay: number | null;
  audience: "super" | "admin" | "member"; company: string; plan: string; trial: boolean; lockMode: "READ_ONLY" | "FULL"; firstReminder: number;
  text: { title: string; body: string } | null; renewed: { at: string; title: string; body: string } | null;
  supportChatUrl: string | null; supportEmail: string | null; helpDesk: boolean; renewal: Ticket; quotation: Ticket;
}

const DAY = 86400_000;
const SUPPORT = `${APP}/support`;
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string) => { try { localStorage.setItem(k, "1"); } catch { /* private mode: shown again next time */ } };
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
export const toneFor = (daysLeft: number) => (daysLeft > 7 ? "sub-calm" : daysLeft > 3 ? "sub-amber" : "sub-red");

/** The server's time, carried forward by the browser's stopwatch. Changing the device's clock changes nothing. */
function useServerNow(serverNow: string | undefined) {
  const base = useRef({ server: 0, tick: 0 });
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!serverNow) return;
    base.current = { server: new Date(serverNow).getTime(), tick: performance.now() };
    const f = () => setNow(base.current.server + performance.now() - base.current.tick);
    f();
    const i = setInterval(f, 30_000);
    return () => clearInterval(i);
  }, [serverNow]);
  return now || (serverNow ? new Date(serverNow).getTime() : 0);
}

export function CountdownRing({ msLeft, totalMs, size = 60 }: { msLeft: number; totalMs: number; size?: number }) {
  const left = Math.max(0, msLeft);
  const days = Math.ceil(left / DAY);
  const inHours = left < DAY;
  const n = inHours ? Math.ceil(left / 3600_000) : days;
  const share = Math.min(1, Math.max(0.03, left / Math.max(totalMs, 1)));
  return (
    <span className="sub-ring" style={{ width: size, height: size }} role="img" aria-label={plural(n, inHours ? "hour" : "day") + " left"}>
      <svg width={size} height={size} viewBox="0 0 60 60" aria-hidden>
        <circle cx="30" cy="30" r="26" fill="var(--surface-solid)" stroke="color-mix(in srgb, var(--tone) 20%, transparent)" strokeWidth="5" />
        <circle className="sub-arc" cx="30" cy="30" r="26" fill="none" stroke="var(--tone)" strokeWidth="5" strokeLinecap="round" pathLength={100} strokeDasharray="100" strokeDashoffset={100 - share * 100} />
      </svg>
      <span className="sub-num" aria-hidden><b className="text-lg tabular-nums">{n}</b><span className="text-[0.55rem] font-bold uppercase tracking-wide muted">{inHours ? (n === 1 ? "hour" : "hours") : n === 1 ? "day" : "days"}</span></span>
    </span>
  );
}

function Lock({ open, small }: { open?: boolean; small?: boolean }) {
  return (
    <svg viewBox="0 0 96 96" className={cx("mx-auto overflow-visible", small ? "size-[60px]" : "size-24", open ? "sub-open" : "sub-lock")} aria-hidden>
      <circle className="glow" cx="48" cy="48" r="44" fill="color-mix(in srgb, var(--tone) 14%, transparent)" />
      <path className="shackle" d="M34 46V33a14 14 0 0 1 28 0v13" fill="none" stroke="var(--tone)" strokeWidth="6.5" strokeLinecap="round" />
      <g className="body"><rect x="26" y="44" width="44" height="33" rx="9" fill="var(--tone)" /><g className="key" fill="#fff"><circle cx="48" cy="57.5" r="4.2" /><rect x="46.2" y="59" width="3.6" height="9.5" rx="1.8" /></g></g>
    </svg>
  );
}

function useActions(s: Subscription, reload: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const run = async (key: string, f: () => Promise<string>) => {
    setBusy(key);
    try { toast({ tone: "ok", text: await f() }); reload(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(null);
  };
  return {
    busy, asked,
    renew: () => run("renew", async () => { const r = await post<{ number: number }>("/subscription/request", { kind: "RENEWAL" }); return `Renewal request #${r.number} sent. Everything opens as soon as it is confirmed.`; }),
    quote: () => run("quote", async () => { const r = await post<{ number: number }>("/subscription/request", { kind: "QUOTATION" }); return `Quotation request #${r.number} sent.`; }),
    ask: () => run("ask", async () => { await post("/subscription/ask"); setAsked(true); return "Your Super Admin has been told."; }),
    s,
  };
}
type Actions = ReturnType<typeof useActions>;

function MainAction({ a }: { a: Actions }) {
  const { s } = a;
  if (s.audience !== "super") return <button className="sub-btn sub-btn-main" disabled={!!a.busy || a.asked} onClick={a.ask}>{a.asked ? <Check className="size-4" /> : <UserRound className="size-4" />}{a.asked ? "Super Admin told" : "Ask your Super Admin"}</button>;
  return <button className="sub-btn sub-btn-main" disabled={!!a.busy || !!s.renewal} onClick={a.renew}>{s.renewal ? <Check className="size-4" /> : <RefreshCw className={cx("size-4", a.busy === "renew" && "animate-spin")} />}{s.renewal ? "Renewal requested" : "Renew"}</button>;
}

/** The SampConnect chat with the SampBidx team; without SampConnect the address or e-mail the Console Admin gave. */
function SupportAction({ s, chatLabel, onUse }: { s: Subscription; chatLabel: string; onUse?: () => void }) {
  const inner = (label: string) => <><MessagesSquare className="size-4" />{label}</>;
  const { on } = useConnect();
  if (on && s.helpDesk) return <Link className="sub-btn sub-btn-soft" href={`${SUPPORT}?open=1`} onClick={onUse}>{inner(chatLabel)}</Link>;
  if (s.supportChatUrl) return <a className="sub-btn sub-btn-soft" href={s.supportChatUrl} target="_blank" rel="noopener noreferrer">{inner(chatLabel)}</a>;
  if (s.supportEmail) return <a className="sub-btn sub-btn-soft" href={`mailto:${s.supportEmail}`}>{inner("Contact Support")}</a>;
  return null;
}

function Banner({ s, now, a, onClose }: { s: Subscription; now: number; a: Actions; onClose?: () => void }) {
  const expiring = s.phase === "EXPIRING", locked = s.phase === "LOCKED";
  const end = new Date(s.endsAt as string).getTime(), locks = new Date(s.locksAt as string).getTime();
  const left = (expiring ? end : locks) - now;
  const tone = expiring ? toneFor(Math.ceil(left / DAY)) : "sub-red";
  return (
    <section className={cx("sub-banner mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 p-4", tone)} role="status" aria-label="Subscription">
      {locked ? <span className="flex-none"><Lock small /></span> : <CountdownRing msLeft={left} totalMs={expiring ? s.firstReminder * DAY : locks - end} />}
      <div className="min-w-0 flex-1 basis-52">
        <div className={cx("font-extrabold leading-snug", onClose && "max-sm:pe-6")}>{expiring ? s.text?.title : locked ? "Read-only until you renew" : "Grace period"}</div>
        <p className="mt-0.5 text-sm muted">{expiring ? s.text?.body : locked ? "You can look at everything. Nothing can be changed until the subscription is renewed." : `Your subscription ended on ${fmtDay(s.endsAt)}. The workspaces lock on ${fmtDay(s.locksAt)}.`}</p>
      </div>
      <div className="flex flex-1 flex-wrap items-center gap-2 *:flex-1 sm:flex-none sm:*:flex-none"><MainAction a={a} /><SupportAction s={s} chatLabel="Contact Support" /></div>
      {onClose && <button className="grid size-9 flex-none place-items-center rounded-full muted hover:bg-(--surface-2) max-sm:absolute max-sm:end-1 max-sm:top-1" onClick={onClose} aria-label="Hide this reminder"><X className="size-4" /></button>}
    </section>
  );
}

/** Keeps the keyboard inside the full-screen card. */
function useFocusTrap(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on) return;
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !ref.current) return;
      const f = [...ref.current.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)")];
      if (!f.length) return;
      const at = document.activeElement;
      if (e.shiftKey ? at === f[0] || at === ref.current : at === f[f.length - 1]) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    };
    document.addEventListener("keydown", k);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = overflow; before?.focus?.({ preventScroll: true }); };
  }, [on]);
  return ref;
}

function ExpiredCard({ s, a, still, onContinue }: { s: Subscription; a: Actions; still: boolean; onContinue?: () => void }) {
  const signOut = useSignOut();
  const ref = useFocusTrap(true);
  const grace = s.phase === "GRACE";
  const fact = (k: string, v: ReactNode) => <div className="flex items-baseline justify-between gap-4 py-2"><dt className="text-sm muted">{k}</dt><dd className="text-end text-sm font-bold">{v}</dd></div>;
  return (
    <div className={cx("sub-screen sub-red", still && "sub-still")} role="alertdialog" aria-modal="true" aria-labelledby="sub-title" aria-describedby="sub-text">
      <div className="sub-card p-6 text-center outline-none sm:p-8" ref={ref} tabIndex={-1}>
        <Lock />
        <h1 id="sub-title" className="mt-4 text-balance text-2xl font-black leading-tight sm:text-[1.75rem]">{s.text?.title}</h1>
        <p id="sub-text" className="mx-auto mt-2 max-w-sm text-pretty text-[0.95rem] muted">{s.text?.body}</p>
        <dl className="mt-5 divide-y rounded-2xl bg-(--surface-2) px-4 py-1 text-start">
          {fact("Plan", <span data-no-translate>{s.plan}{s.trial ? " (trial)" : ""}</span>)}
          {fact("Ended on", fmtDay(s.endsAt))}
          {fact("Workspaces", grace ? `Lock on ${fmtDay(s.locksAt)}` : s.lockMode === "READ_ONLY" ? "Read-only" : "Locked")}
          {fact("Your data", "Safe")}
          {fact("Grace period", grace ? <span style={{ color: "var(--tone)" }}>{plural(s.graceDaysLeft, "day")} left</span> : "Ended")}
        </dl>
        <div className="mt-5 grid gap-2.5">
          <MainAction a={a} />
          {s.audience === "super" && <button className="sub-btn sub-btn-soft" disabled={!!a.busy || !!s.quotation} onClick={a.quote}>{s.quotation ? <Check className="size-4" /> : <FileText className="size-4" />}{s.quotation ? "Quotation requested" : "Request quotation"}</button>}
          <SupportAction s={s} chatLabel="Chat with Support on SampConnect" onUse={onContinue} />
        </div>
        <div className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-1 text-sm font-semibold muted">
          {onContinue && <button className="min-h-10 underline-offset-4 hover:underline" onClick={onContinue}>{grace ? "Continue working" : "View my data"}</button>}
          <button className="inline-flex min-h-10 items-center gap-1.5 underline-offset-4 hover:underline" onClick={() => void signOut()}><LogOut className="size-4" />Sign out</button>
        </div>
      </div>
    </div>
  );
}

function WelcomeBack({ r, onClose }: { r: NonNullable<Subscription["renewed"]>; onClose: () => void }) {
  const ref = useFocusTrap(true);
  const bits = useMemo(() => Array.from({ length: 28 }, (_, i) => ({ left: `${(i * 37 + 5) % 100}%`, background: ["#fbbf24", "#f97316", "#e11d48", "#10b981", "#38bdf8"][i % 5], animationDelay: `${0.35 + (i % 8) * 0.09}s`, animationDuration: `${2.1 + (i % 5) * 0.3}s`, ["--dx" as string]: `${((i % 9) - 4) * 16}px` })), []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="sub-screen sub-calm" role="dialog" aria-modal="true" aria-labelledby="sub-back">
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>{bits.map((b, i) => <span key={i} className="sub-confetti" style={b} />)}</div>
      <div className="sub-card relative p-8 text-center outline-none" ref={ref} tabIndex={-1}>
        <Lock open />
        <h1 id="sub-back" className="mt-4 text-3xl font-black">{r.title}</h1>
        <p className="mx-auto mt-2 max-w-sm text-pretty muted">{r.body}</p>
        <button className="sub-btn sub-btn-main mt-6 w-full" onClick={onClose}><Sparkles className="size-4" />Back to work</button>
      </div>
    </div>
  );
}

/**
 * Wraps the pages of the three client workspaces. The server decides what is locked; this shows it.
 * Reminder banner, then the expiry card, then a one-time welcome back once the subscription is renewed.
 */
export function SubscriptionGate({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  const pathname = usePathname();
  const { data: s, mutate } = useApi<Subscription>("/subscription", { refreshInterval: 5 * 60_000, revalidateOnFocus: true, dedupingInterval: 1000 });
  const reload = useCallback(() => { void mutate(); }, [mutate]);
  useRealtime("subscription", reload);
  useEffect(() => { window.addEventListener(LOCKED_EVENT, reload); return () => window.removeEventListener(LOCKED_EVENT, reload); }, [reload]);
  const now = useServerNow(s?.serverNow);

  // Ask the server again at the moment the stage changes (end date, then lock date).
  useEffect(() => {
    if (!s?.serverNow) return;
    const from = new Date(s.serverNow).getTime();
    const next = [s.endsAt, s.locksAt].map((d) => (d ? new Date(d).getTime() - from : 0)).filter((ms) => ms > 0);
    if (!next.length) return;
    const t = setTimeout(reload, Math.min(...next, DAY) + 500);
    return () => clearTimeout(t);
  }, [s?.serverNow, s?.endsAt, s?.locksAt, reload]);

  // The sign-in greeting goes first, so the animation is not hidden behind it.
  const [clear, setClear] = useState(false);
  useEffect(() => { const i = setInterval(() => { if (!document.querySelector(".greet-root")) { setClear(true); clearInterval(i); } }, 400); return () => clearInterval(i); }, []);

  const who = me?.id ?? "";
  const stage = s ? `${s.endsAt}:${s.phase === "EXPIRING" ? s.reminderDay : `${s.phase}:${s.locksAt}`}` : "";
  const key = (kind: string, v = stage) => `sbx-sub:${kind}:${who}:${v}`;
  const [, redraw] = useState(0);
  const mark = (k: string) => { write(k); redraw((n) => n + 1); };
  // Decided once per stage, before it is marked as played: a reload shows the card without repeating the animation.
  const over = s?.phase === "GRACE" || s?.phase === "LOCKED";
  const still = useMemo(() => over && read(key("played")) === "1", [over, stage, who]); // eslint-disable-line react-hooks/exhaustive-deps
  const seen = !!who && read(key("seen")) === "1";
  const helpPage = pathname === SUPPORT || pathname.startsWith(`${SUPPORT}/`);
  const mustLock = s?.phase === "LOCKED" && s.lockMode === "FULL";
  const showCard = !!s && !!who && over && !helpPage && (mustLock || !seen);
  useEffect(() => { if (showCard && clear) write(key("played")); }, [showCard, clear]); // eslint-disable-line react-hooks/exhaustive-deps

  const actions = useActions(s ?? ({} as Subscription), reload);
  if (!s) return <>{children}</>;
  const host = typeof document === "undefined" ? null : document.querySelector(".ws");
  const renewed = s.renewed && who && read(key("renewed", s.renewed.at)) !== "1" ? s.renewed : null;
  const banner = (s.phase === "EXPIRING" && !seen) || (over && !showCard && !(mustLock && helpPage));
  return (
    <>
      {banner && <div className="relative"><Banner s={s} now={now} a={actions} onClose={s.phase === "EXPIRING" ? () => mark(key("seen")) : undefined} /></div>}
      {mustLock && !helpPage ? null : children}
      {host && clear && showCard && createPortal(<ExpiredCard key={stage} s={s} a={actions} still={still} onContinue={mustLock ? undefined : () => mark(key("seen"))} />, host)}
      {host && clear && renewed && !showCard && createPortal(<WelcomeBack r={renewed} onClose={() => mark(key("renewed", renewed.at))} />, host)}
    </>
  );
}
