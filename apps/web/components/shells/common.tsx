"use client";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { useSWRConfig } from "swr";
import { AnimatePresence, motion, type TargetAndTransition, type Transition } from "motion/react";
import { Command, KeyRound, Lock, LogOut, Search, Smile, UserCircle2 } from "lucide-react";
import { useMe } from "@/lib/hooks";
import { featureOn } from "@/lib/controls";
import { ENDED_EVENT, post } from "@/lib/api";
import { useRealtime } from "@/lib/realtime";
import { useHeartbeat, useMyPresence, usePresenceSync } from "@/lib/presence";
import { Avatar } from "@/components/ui/Avatar";
import { MoodLine, StatusChoices, StatusDialog, StatusPill, useSetStatus } from "@/components/features/people/Status";
import { homeFor, leaveFor, loginFor, markSignedIn, signInAgain } from "@/lib/routing";
import type { Level, Me } from "@/lib/types";
import { CalcCommand } from "@/components/features/calculator/CalcCommand";
import { NotesCommand } from "@/components/features/notes/NotesCommand";
import { CaptureCommand } from "@/components/features/capture/CaptureCommand";
import { BrandLoader } from "@/components/brand/Logo";
import { useT } from "@/lib/i18n";
import { Layer, useDialog } from "@/components/ui/layer";
import { cx } from "@/lib/format";

export interface NavItem { href: string; label: string; icon: ReactNode; feature?: string | string[]; section?: string; superOnly?: boolean }

/** Loads the signed-in user and sends them to the right place if they do not belong here. */
export function useGuard(expected: Level | Level[]) {
  const router = useRouter(); const leaving = useRef(false);
  const { data: me, error, isLoading, mutate } = useMe();
  // Role, team or access changed: the menu and the buttons follow without a new sign-in.
  // Figures of the dashboards are dropped and asked for again, so nothing the person may no longer see stays on the screen.
  const { mutate: all } = useSWRConfig();
  useRealtime("access", () => { mutate(); void all((k) => typeof k === "string" && /^\/(dashboard|ops\/(dashboard|tasks|approval-center|rfqs))/.test(k), undefined, { revalidate: true }); });
  useEffect(() => { const f = () => { mutate(); }; window.addEventListener(ENDED_EVENT, f); return () => window.removeEventListener(ENDED_EVENT, f); }, [mutate]);
  const allowed = Array.isArray(expected) ? expected : [expected];
  useEffect(() => {
    if (isLoading) return;
    const portal = allowed[0] === "console" ? "console" : "app"; const console = portal === "console" ? "?console=1" : "";
    const status = (error as { status?: number } | undefined)?.status;
    const body = (error as { body?: { stage?: string } } | undefined)?.body;
    if (error) {
      if (body?.stage === "PASSWORD_CHANGE") router.replace(`/create-password${console}`);
      else if (body?.stage === "MFA") router.replace(`/verify${console}`);
      else if ((status === 401 || status === 403) && !leaving.current) { leaving.current = true; router.replace(signInAgain(portal)); }
      return;
    }
    if (me?.stage === "FULL" && allowed.includes(me.level)) markSignedIn(portal, true);
    if (me && me.stage === "PASSWORD_CHANGE") router.replace(`/create-password${me.level === "console" ? "?console=1" : ""}`);
    else if (me && me.stage === "MFA") router.replace(`/verify${console}`);
    else if (me && !allowed.includes(me.level)) router.replace(homeFor(me.level));
  }, [me, error, isLoading, router, allowed]);
  const ready = !!me && me.stage === "FULL" && allowed.includes(me.level);
  // Every open page of the application is a sign of life, and hears about the others.
  useHeartbeat(me);
  usePresenceSync(ready);
  return { me, ready };
}

/** Applies feature access (any of several features unlocks an item) and translates labels ("nav.x" keys). */
export function useNav(me: Me | undefined, items: NavItem[]) {
  const t = useT();
  return useMemo(() => items
    .filter((i) => !i.superOnly || me?.level === "super")
    .map((i) => {
      const label = i.label.includes(".") ? t(i.label) : i.label;
      const section = i.section?.includes(".") ? t(i.section) : i.section;
      if (!i.feature || !me || me.level === "console") return { ...i, label, section, state: "active" as const };
      const keys = Array.isArray(i.feature) ? i.feature : [i.feature];
      const states = keys.map((k) => me.access[k]).filter(Boolean);
      const rank = (a?: { state: string }) => (!a ? 0 : a.state === "active" ? 4 : a.state === "not_live" ? 3 : a.state === "locked" ? 2 : 1);
      const a = states.sort((x, y) => rank(y) - rank(x))[0];
      return { ...i, label, section, state: !a || a.state === "hidden" ? ("hidden" as const) : a.state === "locked" ? ("locked" as const) : a.state === "not_live" ? ("not_live" as const) : ("active" as const), reason: a?.reason };
    })
    .filter((i) => i.state !== "hidden"), [me, items, t.lang]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function NavLink({ item, active, className, activeClass, pillId, children }: { item: ReturnType<typeof useNav>[number]; active: boolean; className: string; activeClass: string; pillId: string; children?: ReactNode }) {
  if (item.state !== "active") {
    return (
      <span className={cx(className, "cursor-not-allowed opacity-45")} title={item.state === "locked" ? item.reason ?? "Locked" : "Coming in a later release"}>
        {item.icon}<span className="flex-1 truncate">{item.label}</span>{item.state === "locked" ? <Lock className="size-3.5" /> : <span className="rounded-full border px-1.5 text-[0.6rem] font-bold uppercase">Soon</span>}
      </span>
    );
  }
  return (
    <Link href={item.href} className={cx(className, "relative", active && activeClass)} aria-current={active ? "page" : undefined}>
      {active && <motion.span layoutId={pillId} className="absolute inset-0 -z-0 rounded-[inherit]" style={{ background: "var(--nav-active, transparent)" }} transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
      <span className="relative flex w-full items-center gap-3">{item.icon}<span className="flex-1 truncate">{item.label}</span>{children}</span>
    </Link>
  );
}

export function isActive(pathname: string, href: string, root: string) {
  return href === root ? pathname === root : pathname === href || pathname.startsWith(href + "/");
}

/** How a page arrives, one way per role: the Console zooms in, a Super Admin's page rises, an Admin's slides along, a Member's springs up. */
const ARRIVE: Record<Level, { from: TargetAndTransition; move: Transition }> = {
  console: { from: { opacity: 0, scale: 0.988 }, move: { duration: 0.26, ease: [0.2, 0.8, 0.2, 1] } },
  super: { from: { opacity: 0, y: 14 }, move: { duration: 0.34, ease: [0.2, 0.8, 0.2, 1] } },
  admin: { from: { opacity: 0, x: 20 }, move: { duration: 0.22, ease: "easeOut" } },
  member: { from: { opacity: 0, y: 18, scale: 0.99 }, move: { type: "spring", stiffness: 240, damping: 24 } },
};
/** Brings the new page in. It does not wait for the old one to leave: a fast second click could lose that step and leave the page invisible. */
export function PageTransition({ children, still, role = "super" }: { children: ReactNode; still?: boolean; role?: Level }) {
  const pathname = usePathname(); const a = ARRIVE[role];
  return (
    // Entry animation only: waiting for an exit animation could leave the next page invisible when it loads its own data.
    <motion.div key={pathname} initial={still ? false : a.from} animate={{ opacity: 1, x: 0, y: 0, scale: 1 }} transition={a.move}>
      {children}
    </motion.div>
  );
}

export function useSignOut() {
  return async (level?: Level) => {
    let next: string | null = null;
    try { next = (await post<{ next?: string | null }>("/auth/logout")).next ?? null; } catch {}
    markSignedIn(level === "console" ? "console" : "app", false);
    // A full page load, so nothing of this person stays in memory for the next one.
    // Who came with a Sampledge account signs out there as well, and comes back to the sign-in page.
    leaveFor(next ?? loginFor(level));
  };
}

/** Ctrl/Cmd+K command palette for quick navigation. */
export function CommandPalette({ items }: { items: { href: string; label: string; hint?: string }[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(""); const { data: me } = useMe();
  const router = useRouter(); const box = useDialog(open, () => setOpen(false));
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const list = items.filter((i) => `${i.label} ${i.hint ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={t("hdr.search")} className="flex h-9 shrink-0 items-center gap-2 rounded-(--radius-sm) border bg-(--surface) px-3 text-sm muted transition hover:text-(--text)">
        <Search className="size-4" /><span className="hidden min-[1400px]:inline">{t("hdr.search")}</span><kbd className="ms-2 hidden items-center gap-0.5 rounded border px-1.5 text-[0.65rem] min-[1400px]:inline-flex"><Command className="size-3" />K</kbd>
      </button>
      <Layer open={open}><AnimatePresence>
        {open && (
          <motion.div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/40 p-4 pt-[12dvh] backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)}>
            <motion.div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("hdr.search")} initial={{ y: -10, scale: 0.98 }} animate={{ y: 0, scale: 1 }} className="card bare flex max-h-[80dvh] w-full max-w-lg flex-col overflow-hidden bg-(--surface-solid)! text-(--text)" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2 border-b px-4"><Search className="size-4 muted" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a page name…" className="h-12 min-w-0 flex-1 bg-transparent outline-none" aria-label="Search pages" /></div>
              {!!me && featureOn(me, "capture") && <CaptureCommand q={q} onPick={() => { setOpen(false); setQ(""); }} />}
              {featureOn(me, "quick_calc") && <CalcCommand q={q} onPick={() => { setOpen(false); setQ(""); }} />}
              {featureOn(me, "quick_notes") && <NotesCommand q={q} onPick={() => { setOpen(false); setQ(""); }} />}
              <ul className="max-h-80 min-h-0 overflow-y-auto p-2">
                {list.map((i) => <li key={i.href}><button onClick={() => { setOpen(false); setQ(""); router.push(i.href); }} className="w-full rounded-lg px-3 py-2 text-start text-sm hover:bg-(--surface-2)">{i.label}{i.hint && <span className="block text-xs muted">{i.hint}</span>}</button></li>)}
                {!list.length && <li className="px-3 py-6 text-center text-sm muted">No matches</li>}
              </ul>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence></Layer>
    </>
  );
}

export function UserChip({ me, level, accountHref, profileHref }: { me: Me; level: Level; accountHref: string; profileHref: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const signOut = useSignOut();
  const { data: live } = useMyPresence();
  const setStatus = useSetStatus();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[aria-modal=true]")) setOpen(false); };
    document.addEventListener("mousedown", out); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  const entry = "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-(--surface-2)";
  return (
    <div className="relative" data-tour="user" ref={box}>
      <button onClick={() => setOpen((o) => !o)} aria-label={me.name} className="flex items-center gap-2 rounded-full border bg-(--surface) p-1 text-sm sm:pe-3" aria-haspopup="dialog" aria-expanded={open}>
        <Avatar name={me.name} photo={me.photo ?? null} status={live?.status} hideStatus={!live} size={28} />
        <span className="hidden max-w-32 truncate font-semibold sm:inline" data-no-translate>{me.name}</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="dialog" aria-label={t("hdr.myProfile")} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="card scroll-thin absolute end-0 top-11 z-50 max-h-[calc(100dvh-4.5rem-var(--below))] w-80 max-sm:fixed max-sm:inset-x-2 max-sm:top-16 max-sm:w-auto overflow-y-auto bg-(--surface-solid)! p-2 text-(--text)">
            <div className="flex items-center gap-3 px-2 py-2"><Avatar name={me.name} photo={me.photo ?? null} size={44} hideStatus /><div className="min-w-0"><div className="truncate font-bold" data-no-translate>{me.name}</div><div className="truncate text-xs muted" data-no-translate>{me.email}</div>{live && <StatusPill status={live.status} className="mt-1" />}</div></div>
            {live && (live.mood || live.message) && <div className="mx-2 mb-2 rounded-xl bg-(--surface-2) px-3 py-2 text-xs"><MoodLine mood={live.mood} message={live.message} /></div>}
            {live && <div className="border-y px-1 py-2"><StatusChoices small value={live.manual} onPick={(status) => void setStatus({ status, minutes: null })} /><button className={cx(entry, "mt-1")} onClick={() => { setDialog(true); setOpen(false); }}><Smile className="size-4" /><span>Mood, message and time limit</span></button></div>}
            <Link href={profileHref} className={cx(entry, "mt-1")} onClick={() => setOpen(false)}><UserCircle2 className="size-4" /><span className="flex-1">{t("hdr.myProfile")}</span>{(me.profileCompletion ?? 0) < 100 && <span className="text-xs tabular-nums muted">{me.profileCompletion ?? 0}%</span>}</Link>
            <Link href={accountHref} className={entry} onClick={() => setOpen(false)}><KeyRound className="size-4" />{t("hdr.account")}</Link>
            <button onClick={() => signOut(level)} className={cx(entry, "text-(--bad)")}><LogOut className="size-4" />{t("hdr.signOut")}</button>
          </motion.div>
        )}
      </AnimatePresence>
      {/* The blurred header would otherwise become the frame of the dialog. */}
      {dialog && createPortal(<StatusDialog open onClose={() => setDialog(false)} />, box.current?.closest(".ws") ?? document.body)}
    </div>
  );
}

export function Ready({ ready, children, label }: { ready: boolean; children: ReactNode; label?: string }) {
  return ready ? <>{children}</> : <BrandLoader label={label} />;
}
