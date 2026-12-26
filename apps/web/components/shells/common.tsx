"use client";
import { ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Command, Lock, LogOut, Search, UserCircle2 } from "lucide-react";
import { useMe } from "@/lib/hooks";
import { post } from "@/lib/api";
import { useRealtime } from "@/lib/realtime";
import { homeFor, loginFor } from "@/lib/routing";
import type { Level, Me } from "@/lib/types";
import { BrandLoader } from "@/components/brand/Logo";
import { useT } from "@/lib/i18n";
import { cx } from "@/lib/format";

export interface NavItem { href: string; label: string; memberLabel?: string; icon: ReactNode; feature?: string | string[]; section?: string; superOnly?: boolean; badge?: "onboarding"; /** Shown as a card with colours of its own and a line of text */ tone?: [string, string]; hint?: string; /** Other addresses that belong to this entry */ also?: string[]; /** Always in the quick menu of a phone */ quick?: boolean }

/** Loads the signed-in user and sends them to the right place if they do not belong here. */
export function useGuard(expected: Level | Level[]) {
  const router = useRouter();
  const { data: me, error, isLoading, mutate } = useMe();
  // Role, team or access changed: the menu and the buttons follow without a new sign-in.
  useRealtime("access", () => { mutate(); });
  const allowed = Array.isArray(expected) ? expected : [expected];
  useEffect(() => {
    if (isLoading) return;
    const status = (error as { status?: number } | undefined)?.status;
    const body = (error as { body?: { stage?: string } } | undefined)?.body;
    if (error) {
      if (body?.stage === "PASSWORD_CHANGE") router.replace("/create-password");
      else if (body?.stage === "MFA") router.replace("/verify");
      else if (status === 401 || status === 403) router.replace(loginFor(allowed[0]));
      return;
    }
    if (me && me.stage === "PASSWORD_CHANGE") router.replace(`/create-password${me.level === "console" ? "?console=1" : ""}`);
    else if (me && me.stage === "MFA") router.replace("/verify");
    else if (me && !allowed.includes(me.level)) router.replace(homeFor(me.level));
  }, [me, error, isLoading, router, allowed]);
  const ready = !!me && me.stage === "FULL" && allowed.includes(me.level);
  return { me, ready };
}

/** Applies feature access (any of several features unlocks an item) and translates labels ("nav.x" keys). */
export function useNav(me: Me | undefined, items: NavItem[]) {
  const t = useT();
  return useMemo(() => items
    .filter((i) => !i.superOnly || me?.level === "super")
    .map((i) => {
      const name = (me?.level === "member" && i.memberLabel) || i.label;
      const label = name.includes(".") ? t(name) : name;
      const hint = i.hint ? t(i.hint) : undefined;
      const section = i.section?.includes(".") ? t(i.section) : i.section;
      if (!i.feature || !me || me.level === "console") return { ...i, hint, label, section, state: "active" as const };
      const keys = Array.isArray(i.feature) ? i.feature : [i.feature];
      const states = keys.map((k) => me.access[k]).filter(Boolean);
      const rank = (a?: { state: string }) => (!a ? 0 : a.state === "active" ? 4 : a.state === "not_live" ? 3 : a.state === "locked" ? 2 : 1);
      const a = states.sort((x, y) => rank(y) - rank(x))[0];
      return { ...i, hint, label, section, state: !a || a.state === "hidden" ? ("hidden" as const) : a.state === "locked" ? ("locked" as const) : a.state === "not_live" ? ("not_live" as const) : ("active" as const), reason: a?.reason };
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

export const itemActive = (pathname: string, item: Pick<NavItem, "href" | "also">, root: string) => isActive(pathname, item.href, root) || !!item.also?.some((h) => isActive(pathname, h, root));

/** Fades the new page in. It does not wait for the old one to leave: a fast second click could lose that step and leave the page invisible. */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    // Entry animation only: waiting for an exit animation could leave the next page invisible when it loads its own data.
    <motion.div key={pathname} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: "easeOut" }}>
      {children}
    </motion.div>
  );
}

export function useSignOut() {
  const router = useRouter();
  return async (level?: Level) => {
    try { await post("/auth/logout"); } catch {}
    router.replace(loginFor(level));
  };
}

/** Ctrl/Cmd+K command palette for quick navigation. */
export function CommandPalette({ items }: { items: { href: string; label: string }[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const router = useRouter();
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const list = items.filter((i) => i.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <button onClick={() => setOpen(true)} className="flex h-9 items-center gap-2 rounded-(--radius-sm) border bg-(--surface) px-3 text-sm muted transition hover:text-(--text)">
        <Search className="size-4" /><span className="hidden lg:inline">{t("hdr.search")}</span><kbd className="ms-2 hidden items-center gap-0.5 rounded border px-1.5 text-[0.65rem] lg:inline-flex"><Command className="size-3" />K</kbd>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/40 p-4 pt-[12vh] backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)}>
            <motion.div initial={{ y: -10, scale: 0.98 }} animate={{ y: 0, scale: 1 }} className="card w-full max-w-lg overflow-hidden bg-(--surface-solid)!" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2 border-b px-4"><Search className="size-4 muted" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a page name…" className="h-12 flex-1 bg-transparent outline-none" aria-label="Search pages" /></div>
              <ul className="max-h-80 overflow-y-auto p-2">
                {list.map((i) => <li key={i.href}><button onClick={() => { setOpen(false); setQ(""); router.push(i.href); }} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-(--surface-2)">{i.label}</button></li>)}
                {!list.length && <li className="px-3 py-6 text-center text-sm muted">No matches</li>}
              </ul>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export function UserChip({ me, level, accountHref }: { me: Me; level: Level; accountHref: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const signOut = useSignOut();
  const initials = me.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="relative" data-tour="user">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-full border bg-(--surface) py-1 ps-1 pe-3 text-sm" aria-haspopup="menu" aria-expanded={open}>
        <span className="grid size-7 place-items-center rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-[0.7rem] font-bold text-(--accent-ink)">{initials}</span>
        <span className="hidden max-w-32 truncate font-semibold sm:inline">{me.name}</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="menu" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="card absolute end-0 top-11 z-50 w-60 bg-(--surface-solid)! p-2" onMouseLeave={() => setOpen(false)}>
            <div className="px-3 py-2"><div className="truncate font-bold">{me.name}</div><div className="truncate text-xs muted">{me.email}</div></div>
            <Link href={accountHref} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-(--surface-2)" onClick={() => setOpen(false)}><UserCircle2 className="size-4" />{t("hdr.account")}</Link>
            <button onClick={() => signOut(level)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-(--bad) hover:bg-(--surface-2)"><LogOut className="size-4" />{t("hdr.signOut")}</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Ready({ ready, children, label }: { ready: boolean; children: ReactNode; label?: string }) {
  return ready ? <>{children}</> : <BrandLoader label={label} />;
}
