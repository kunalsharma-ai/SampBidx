"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { mutate as mutateAll } from "swr";
import { Bell, FileText, FolderKanban, Home, Inbox, LogOut, Menu, MessagesSquare, Plus, Trophy, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { EXT_SIDE_LABEL, type ExtSide } from "@sampbidx/core";
import { Logo } from "@/components/brand/Logo";
import { PublicLanguagePicker } from "@/components/PageTranslator";
import { Button, Empty, Modal, errorText } from "@/components/ui";
import { Initials } from "@/components/ui/Avatar";
import { EXT_ENDED_EVENT, post } from "@/lib/api";
import { cx, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { LEAVE_EVENT, PortalProvider, usePortal, type Notice, type Portal as Ctx, type PortalMe } from "./context";
import { Loading, Login, Mark, PasswordLink, Root, Stage } from "./Gate";

const NAV: Record<ExtSide, [string, string, LucideIcon, string?][]> = {
  CLIENT: [["", "Overview", Home], ["/requests", "RFQs", FileText, "rfq.view"], ["/quotations", "Quotations", Inbox, "quote.view"], ["/projects", "Projects", FolderKanban, "project.view"], ["/messages", "Messages", MessagesSquare, "message.send"], ["/team", "Team", UsersRound, "team.manage"]],
  VENDOR: [["", "Overview", Home], ["/requests", "RFQs", Inbox, "rfq.view"], ["/quotations", "Quotations", FileText, "quote.view"], ["/awards", "Awards", Trophy, "award.view"], ["/messages", "Messages", MessagesSquare, "message.send"], ["/team", "Team", UsersRound, "team.manage"]],
};

/** A whole workspace: signing in, the steps in between, and the pages. Everything it shows comes from /ext/<address>, which knows no other company. */
export function WorkspacePortal({ side, slug, children }: { side: ExtSide; slug: string; children: ReactNode }) {
  const path = usePathname() ?? "", home = `/${side === "CLIENT" ? "client" : "vendor"}-workspace/${slug}`, api = `/ext/${slug}`, { data, error, mutate, isLoading } = useApi<PortalMe>(`${api}/me`, { shouldRetryOnError: (e: { status?: number }) => ![401, 403, 404].includes(e?.status ?? 0), refreshInterval: 60_000 });
  const [out, setOut] = useState(false);
  // Nothing of one person stays in the memory of the page for the next one.
  const forget = useCallback(() => mutateAll((k) => typeof k === "string" && k.startsWith(`${api}/`) && k !== `${api}/me` && !k.includes("/brand"), undefined, { revalidate: false }), [api]);
  const enter = useCallback(async () => { await forget(); setOut(false); await mutate(); }, [forget, mutate]);
  const leave = useCallback(async () => { await post(`${api}/logout`).catch(() => undefined); setOut(true); await forget(); }, [api, forget]);
  useEffect(() => { const f = () => void mutate(); window.addEventListener(EXT_ENDED_EVENT, f); return () => window.removeEventListener(EXT_ENDED_EVENT, f); }, [mutate]);
  useEffect(() => { if (error?.status === 401) void forget(); }, [error, forget]);
  const me = data, value = useMemo<Ctx | null>(() => (me?.stage === "FULL" ? { side, slug, path: home, api, me, can: (p) => me.permissions.includes(p), refresh: () => mutate() } : null), [me, side, slug, home, api, mutate]);
  if (path.endsWith("/password")) return <PasswordLink side={side} slug={slug} onIn={enter} />;
  if (out || error?.status === 401 || (me && me.side !== side)) return <Login side={side} slug={slug} onIn={enter} />;
  if (!me) return isLoading || !error ? <Loading side={side} /> : <Root side={side}><div className="grid min-h-dvh place-items-center p-4"><div className="xp-panel p-6"><Empty title="The workspace could not be loaded" text={errorText(error)} action={<Button onClick={() => void mutate()}>Try again</Button>} /></div></div></Root>;
  if (!value) return <Stage key={me.stage} side={side} slug={slug} me={me} onIn={enter} onOut={leave} />;
  return <PortalProvider value={value}><Frame leave={leave}>{children}</Frame></PortalProvider>;
}

function Frame({ children, leave }: { children: ReactNode; leave: () => Promise<unknown> }) {
  const { side, path: home, me, can } = usePortal(), path = usePathname() ?? "", [sheet, setSheet] = useState<"menu" | "news" | null>(null), client = side === "CLIENT", nav = NAV[side].filter(([, , , p]) => !p || can(p)), item = NAV[side].find(([p]) => p && path.startsWith(home + p)), closed = (item?.[3] && !can(item[3])) || (path === `${home}/requests/new` && !can("rfq.submit")), here = (p: string) => (p ? path === home + p || path.startsWith(`${home}${p}/`) : path === home);
  useEffect(() => { setSheet(null); }, [path]); useEffect(() => { const f = () => void leave(); window.addEventListener(LEAVE_EVENT, f); return () => window.removeEventListener(LEAVE_EVENT, f); }, [leave]);
  const links = nav.map(([p, l, I]) => <Link key={p} href={home + p} aria-current={here(p) ? "page" : undefined}><I aria-hidden className="size-[1.1rem] shrink-0" /><span className="min-w-0 flex-1">{l}</span>{p === "/messages" && me.unread.messages > 0 && <span className="xp-count">{me.unread.messages}</span>}</Link>);
  const brand = <div className="flex min-w-0 items-center gap-3"><Mark name={me.company.name} logo={me.company.logoUrl} /><div className="min-w-0"><p className="line-clamp-2 break-words text-sm font-extrabold leading-tight" data-no-translate>{me.company.name}</p><p className={cx("text-xs", client ? "text-white/80" : "max-lg:text-(--muted) lg:text-white/80")}>{EXT_SIDE_LABEL[side]}</p></div></div>;
  const bell = <button type="button" className="xp-round" aria-label={me.unread.notices ? `${me.unread.notices} new notifications` : "Notifications"} onClick={() => setSheet("news")}><Bell aria-hidden className="size-5" />{me.unread.notices > 0 && <span className="xp-count">{me.unread.notices > 99 ? "99+" : me.unread.notices}</span>}</button>;
  const person = <Link href={`${home}/account`} aria-label="My account" title="My account" className="xp-round overflow-hidden"><Initials name={me.name} className="!size-full !rounded-none !text-xs" /></Link>, exit = <button type="button" className="xp-round max-sm:!hidden" aria-label="Sign out" title="Sign out" onClick={() => void leave()}><LogOut aria-hidden className="size-5" /></button>;
  const lang = <PublicLanguagePicker className={cx("hidden h-[2.6rem] rounded-[14px] border bg-transparent px-2 text-sm font-semibold outline-none sm:block [&_option]:text-black", client ? "border-white/25 text-white" : "border-(--border)")} />;
  const foot = <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-1 pt-10 text-xs muted"><span className="flex flex-wrap items-center gap-x-1.5"><span>Provided by</span> <b className="text-(--text)" data-no-translate>{me.host.name}</b></span><span className="flex items-center gap-2"><span>Powered by</span><Logo height={18} /></span></footer>;
  const main = <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 pb-28 pt-6 sm:px-6 lg:pb-10">{closed ? <div className="xp-panel p-6"><Empty title="Not part of your account" text="Ask the person who manages the team in your company if you need this page." action={<Link href={home}><Button variant="outline">Back to the overview</Button></Link>} /></div> : children}{foot}</main>;
  const first = nav.slice(0, nav.length > 5 ? 4 : 5), rest = nav.slice(first.length);
  return (
    <Root side={side}>
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Go to the content</a>
      {client ? <div className="flex min-h-dvh flex-col"><header className="xp-top"><div className="mx-auto max-w-7xl px-4 sm:px-6"><div className="flex items-center gap-3 py-3.5"><span className="xp-logo max-sm:!hidden"><Logo height={26} /></span><span aria-hidden className="h-8 w-px bg-white/25 max-sm:hidden" />{brand}<span className="flex-1" />{lang}{bell}{person}{exit}</div><nav aria-label="Workspace" className="xp-nav hidden flex-wrap gap-1 pb-3 lg:flex">{links}<span className="flex-1" />{can("rfq.submit") && <Link href={`${home}/requests/new`} className="!bg-white/15 !font-extrabold !text-white uppercase hover:!bg-white/25"><Plus aria-hidden className="size-4" />Submit new RFQ</Link>}</nav></div></header><div id="content" className="flex flex-1 flex-col">{main}</div></div>
        : <div className="flex min-h-dvh"><aside className="xp-rail p-4"><span className="xp-logo self-start"><Logo height={26} /></span><div className="my-6 rounded-2xl bg-white/10 p-3">{brand}</div><nav aria-label="Workspace" className="xp-nav flex-1">{links}</nav>{me.manager && <div className="mt-6 rounded-2xl bg-white/10 p-3 text-sm"><p className="text-xs text-white/80">Your contact</p><p className="mt-0.5 break-words font-bold" data-no-translate>{me.manager.name}</p><a className="break-all text-xs underline underline-offset-2" href={`mailto:${me.manager.email}`} data-no-translate>{me.manager.email}</a></div>}</aside>
          <div className="flex min-w-0 flex-1 flex-col"><header className="xp-bar sticky top-0 z-30"><div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6"><div className="min-w-0 lg:hidden">{brand}</div><p className="hidden min-w-0 text-sm muted lg:block"><span data-no-translate>{me.workspace.code}</span></p><span className="flex-1" />{lang}{bell}{person}{exit}</div></header><div id="content" className="flex flex-1 flex-col">{main}</div></div></div>}
      <nav aria-label="Quick menu" className="xp-dock">{first.map(([p, l, I]) => <Link key={p} href={home + p} aria-current={here(p) ? "page" : undefined}><I aria-hidden /><span>{l}</span>{p === "/messages" && me.unread.messages > 0 && <b className="xp-count">{me.unread.messages}</b>}</Link>)}{rest.length > 0 && <button type="button" aria-haspopup="dialog" onClick={() => setSheet("menu")}><Menu aria-hidden /><span>More</span>{rest.some(([p]) => p === "/messages") && me.unread.messages > 0 && <b className="xp-count">{me.unread.messages}</b>}</button>}</nav>
      <Modal open={sheet === "menu"} onClose={() => setSheet(null)} title="More" icon={Menu}><ul className="space-y-1">{[...rest, ["/account", "My account", UserRound] as const].map(([p, l, I]) => <li key={p}><Link href={home + p} className="flex items-center gap-3 rounded-xl px-3 py-3 font-bold hover:bg-(--surface-2)"><I aria-hidden className="size-5 text-(--accent)" />{l}</Link></li>)}</ul><div className="mt-4 border-t pt-4"><PublicLanguagePicker className="w-full rounded-xl border bg-transparent px-3 py-2.5 text-sm font-semibold" /></div></Modal>
      <Modal open={sheet === "news"} onClose={() => setSheet(null)} title="Notifications" icon={Bell}><News onGo={() => setSheet(null)} /></Modal>
    </Root>
  );
}

function News({ onGo }: { onGo: () => void }) {
  const { api, path, refresh } = usePortal(), { data, error, mutate } = useApi<Notice[]>(`${api}/notices`, { revalidateOnMount: true }), router = useRouter();
  useEffect(() => { if (data?.some((n) => !n.readAt)) void post(`${api}/notices/read`).then(refresh); }, [data, api]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return error ? <Empty title="The notifications could not be loaded" text={errorText(error)} action={<Button onClick={() => void mutate()}>Try again</Button>} /> : <p className="py-8 text-center text-sm muted" role="status">Loading</p>;
  return data.length ? <ul className="divide-y">{data.map((n) => <li key={n.id}><button type="button" className="flex w-full items-start gap-3 rounded-xl px-2 py-3 text-start text-sm hover:bg-(--surface-2)" onClick={() => { onGo(); if (n.path) router.push(path + n.path); }}><span aria-hidden className={cx("mt-1.5 size-2.5 shrink-0 rounded-full", n.readAt ? "bg-(--border)" : "bg-(--accent)")} /><span className="min-w-0 flex-1"><span className="block break-words">{n.text}</span><span className="text-xs muted">{timeAgo(n.createdAt)}</span></span></button></li>)}</ul> : <Empty title="No notifications yet" text="News about your work appears here." />;
}
