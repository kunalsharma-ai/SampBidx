"use client";
import { AppMark } from "@/components/brand/AppBrand";
import { noteApp } from "@/lib/apps";
import { Avatar } from "@/components/ui/Avatar";
import { Tour } from "@/components/features/Tour";
import { QuickCalc } from "@/components/features/calculator/QuickCalc";
import { QuickNotes } from "@/components/features/notes/QuickNotes";
import { Capture } from "@/components/features/capture/Capture";
import { ReactNode, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Bell, Check, CheckCheck, Globe, Laptop, Moon, Palette, RotateCcw, Sun, Volume2, VolumeX } from "lucide-react";
import { CUSTOM_COLOR_KEYS, LANGUAGES, PALETTES, contrastRatio } from "@sampbidx/core";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { featureOn } from "@/lib/controls";
import { post, put } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { startPreview, type AppearanceInput } from "@/lib/appearance";
import { playChime, useRealtime } from "@/lib/realtime";
import { homeFor, routeFor } from "@/lib/routing";
import { timeAgo, cx } from "@/lib/format";
import type { Level, Me } from "@/lib/types";
import { useToast } from "@/components/ui";

function Popover({ button, children, width = "w-80", label }: { button: (open: boolean) => ReactNode; children: (close: () => void) => ReactNode; width?: string; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[aria-modal=true]")) setOpen(false); };
    document.addEventListener("mousedown", f);
    document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", f); document.removeEventListener("keydown", k); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={label} aria-haspopup="dialog" aria-expanded={open}
        className="relative grid size-9 place-items-center rounded-full border bg-(--surface) text-(--text) transition hover:border-(--accent) hover:text-(--accent)">
        {button(open)}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="dialog" aria-label={label} initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.15 }}
            className={cx("card absolute end-0 top-11 z-50 max-h-[calc(100dvh-4.5rem-var(--below))] overflow-y-auto bg-(--surface-solid)! p-3 text-(--text) scroll-thin max-sm:fixed max-sm:inset-x-2 max-sm:top-16 max-sm:w-auto", width)}>
            {children(() => setOpen(false))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Light / dark / system, palettes and custom colours with live preview. */
export function ThemeMenu() {
  const { data: me, mutate } = useMe();
  const t = useT();
  const toast = useToast();
  const [draft, setDraft] = useState<AppearanceInput | null>(null);
  const pol = me?.appearancePolicy;
  const prefs = me?.preferences;
  if (!me || !prefs) return null;
  const cur: AppearanceInput = draft ?? { theme: prefs.theme, colorMode: prefs.colorMode, custom: prefs.custom ?? {} };
  const setD = (d: AppearanceInput) => { setDraft(d); startPreview(d); };
  const cancel = () => { setDraft(null); startPreview(null); };
  const apply = async (d: AppearanceInput | null = draft) => {
    if (!d) return;
    try {
      await put("/auth/preferences", { ...prefs, theme: d.theme, colorMode: d.colorMode, custom: d.custom });
      await mutate();
      setDraft(null); startPreview(null);
      toast({ tone: "ok", text: t("msg.saved") });
    } catch (e) { toast({ tone: "bad", text: (e as Error).message }); }
  };
  const palettes = PALETTES.filter((p) => pol?.palettes.includes(p.key) && (p.key !== "custom" || pol.allowCustomTheme));
  const modes: { k: string; icon: ReactNode; label: string }[] = [{ k: "light", icon: <Sun className="size-4" />, label: t("theme.light") }, { k: "dark", icon: <Moon className="size-4" />, label: t("theme.dark") }, { k: "system", icon: <Laptop className="size-4" />, label: t("theme.system") }];
  const custom = cur.custom ?? {};
  const textC = custom.text ?? (cur.colorMode === "dark" ? "#eef2ff" : "#13132b");
  const bgC = custom.background ?? (cur.colorMode === "dark" ? "#0d1426" : "#ffffff");
  const lowContrast = cur.theme === "custom" && (custom.text || custom.background) ? contrastRatio(textC, bgC) < 4.5 : false;
  return (
    <Popover label={t("theme.title")} width="w-[340px]" button={() => <Palette className="size-4" />}>
      {() => (
        <div className="space-y-4 text-sm">
          <div className="flex items-center justify-between"><b>{t("theme.title")}</b>{draft && <span className="rounded-full bg-(--surface-2) px-2 py-0.5 text-[0.7rem] font-bold text-(--accent)">{t("theme.preview")}</span>}</div>
          <div>
            <div className="mb-1.5 text-xs font-semibold muted">{t("theme.mode")}</div>
            <div className="grid grid-cols-3 gap-1 rounded-(--radius-sm) border p-1">
              {modes.map((m) => (
                <button key={m.k} onClick={() => setD({ ...cur, colorMode: m.k })} className={cx("flex items-center justify-center gap-1.5 rounded-[calc(var(--radius-sm)-4px)] py-1.5 text-xs font-semibold transition", cur.colorMode === m.k ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)" : "hover:bg-(--surface-2)")}>{m.icon}{m.label}</button>
              ))}
            </div>
          </div>
          {me.level !== "console" && (me.look?.theme || canUse(me, "design_studio")) && (
            <div className="flex items-center gap-3 rounded-(--radius-sm) border p-2.5">
              <span className="flex shrink-0 -space-x-1.5">{["--accent", "--accent-2", "--accent-3"].map((c) => <span key={c} className="size-5 rounded-full border-2 border-(--surface-solid)" style={{ background: `var(${c})` }} />)}</span>
              <span className="min-w-0 flex-1 text-xs"><b className="block truncate text-sm" data-no-translate>{me.look?.theme?.name ?? "SampBidX"}</b>{me.look?.theme && !me.look.mayChoose ? "Set by your organisation" : canUse(me, "design_studio") ? <Link href="/app/studio/themes" className="font-semibold text-(--accent) hover:underline">Open the theme gallery</Link> : "Theme"}</span>
              {me.look?.theme && me.look.themeSource === "PERSONAL" && <button type="button" className="text-xs font-semibold muted hover:text-(--text)" onClick={async () => { await post("/design/themes/reset"); await mutate(); }}>{t("theme.reset")}</button>}
            </div>
          )}
          {me.look?.theme ? null : pol?.canCustomise ? (
            <div>
              <div className="mb-1.5 text-xs font-semibold muted">{t("theme.palette")}</div>
              <div className="grid grid-cols-2 gap-1.5">
                {palettes.map((p) => (
                  <button key={p.key} onClick={() => setD({ ...cur, theme: p.key, ...(p.suggestedMode && cur.colorMode === "light" ? { colorMode: p.suggestedMode } : {}) })}
                    className={cx("flex items-center gap-2 rounded-(--radius-sm) border px-2 py-1.5 text-start text-xs transition hover:border-(--accent)", cur.theme === p.key && "border-(--accent) ring-2 ring-(--ring)")}>
                    <span className="flex -space-x-1">
                      {p.key === "signature" ? <span className="size-4 rounded-full bg-[conic-gradient(var(--accent),var(--accent-2),var(--accent-3),var(--accent))]" />
                        : p.key === "custom" ? <span className="size-4 rounded-full bg-[conic-gradient(#ef4444,#f59e0b,#10b981,#3b82f6,#8b5cf6,#ef4444)]" />
                        : [p.accent, p.accent2, p.accent3].map((c) => <span key={c} className="size-4 rounded-full border border-white/60" style={{ background: c }} />)}
                    </span>
                    <span className="flex-1 truncate font-semibold">{p.name}</span>
                    {cur.theme === p.key && <Check className="size-3.5 text-(--accent)" />}
                  </button>
                ))}
              </div>
            </div>
          ) : <p className="text-xs muted">{t("theme.locked")}</p>}
          {cur.theme === "custom" && pol?.allowCustomTheme && (
            <div>
              <div className="mb-1.5 text-xs font-semibold muted">{t("theme.custom")}</div>
              <div className="grid grid-cols-3 gap-2">
                {CUSTOM_COLOR_KEYS.map((k) => (
                  <label key={k} className="flex flex-col items-center gap-1 text-[0.7rem]">
                    <input type="color" value={custom[k] ?? "#888888"} onChange={(e) => setD({ ...cur, custom: { ...custom, [k]: e.target.value } })} className="h-8 w-full cursor-pointer rounded border bg-transparent" aria-label={t(`c.${k}`)} />
                    {t(`c.${k}`)}
                  </label>
                ))}
              </div>
              {lowContrast && <p className="mt-2 rounded bg-(--surface-2) px-2 py-1 text-xs text-(--bad)">{t("theme.lowContrast")} ({contrastRatio(textC, bgC).toFixed(1)}:1)</p>}
            </div>
          )}
          <div className="flex items-center gap-2 border-t pt-3">
            <button onClick={() => apply({ theme: "signature", colorMode: "system", custom: {} })} className="flex items-center gap-1 text-xs font-semibold muted hover:text-(--text)"><RotateCcw className="size-3.5" />{t("theme.reset")}</button>
            <div className="ms-auto flex gap-2">
              {draft && <button onClick={cancel} className="rounded-(--radius-sm) px-3 py-1.5 text-xs font-semibold hover:bg-(--surface-2)">{t("theme.cancel")}</button>}
              <button disabled={!draft || lowContrast} onClick={() => apply()} className="rounded-(--radius-sm) bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] px-3 py-1.5 text-xs font-bold text-(--accent-ink) disabled:opacity-40">{t("theme.apply")}</button>
            </div>
          </div>
        </div>
      )}
    </Popover>
  );
}

export function LanguageMenu() {
  const { data: me, mutate } = useMe();
  const t = useT();
  if (!me?.appearancePolicy?.canChooseLanguage) return null;
  const langs = LANGUAGES.filter((l) => me.appearancePolicy.languages.includes(l.code));
  if (langs.length < 2) return null;
  const set = async (code: string) => { await put("/auth/preferences", { ...me.preferences, language: code }); await mutate(); };
  return (
    <Popover label={t("lang.title")} width="w-52" button={() => <span className="flex items-center"><Globe className="size-4" /><span className="absolute -bottom-1 -end-1 rounded-full bg-(--accent) px-1 text-[0.55rem] font-black uppercase text-(--accent-ink)">{me.preferences.language}</span></span>}>
      {(close) => (
        <ul className="text-sm">
          {langs.map((l) => (
            <li key={l.code}><button onClick={() => { set(l.code); close(); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start hover:bg-(--surface-2)" dir={l.dir}>
              <span className="flex-1"><b>{l.native}</b> <span className="text-xs muted">{l.name}</span></span>{me.preferences.language === l.code && <Check className="size-4 text-(--accent)" />}
            </button></li>
          ))}
        </ul>
      )}
    </Popover>
  );
}

export interface Note { id: string; category: string; type: string; params: Record<string, unknown>; link: string | null; readAt: string | null; createdAt: string }

/** Notification bell: unread badge, dropdown, real-time updates and a chime. */
export function NotificationBell({ level }: { level: Level }) {
  const { data: me } = useMe();
  const t = useT();
  const router = useRouter();
  const enabled = !!me && (me.level === "console" || me.appearancePolicy?.notificationsEnabled);
  const { data, mutate } = useApi<{ items: Note[]; unread: number }>(enabled ? "/notifications?take=12" : null, { refreshInterval: 30_000 });
  const [ring, setRing] = useState(0);
  const toast = useToast();
  useRealtime("notification", (n) => {
    mutate();
    setRing((r) => r + 1);
    const note = n as Note & { sound?: boolean };
    if (note?.sound !== false && me?.preferences?.notifications?.sound !== false) playChime();
    toast({ tone: "info", text: t(`n.${note.type}`, note.params) });
  });
  if (!enabled) return null;
  const base = homeFor(level);
  const open = async (n: Note, close: () => void) => {
    if (!n.readAt) { await post(`/notifications/${n.id}/read`); mutate(); }
    const href = routeFor(level, n.link);
    close();
    if (href) router.push(href);
  };
  return (
    <Popover label={t("ntf.title")} width="w-[360px]" button={() => (
      <>
        <motion.span key={ring} animate={ring ? { rotate: [0, -18, 14, -8, 4, 0] } : {}} transition={{ duration: 0.7 }}><Bell className="size-4" /></motion.span>
        {!!data?.unread && <span className="absolute -end-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-(--bad) px-1 text-[0.62rem] font-black text-white shadow">{data.unread > 99 ? "99+" : data.unread}</span>}
      </>
    )}>
      {(close) => (
        <div className="text-sm">
          <div className="mb-2 flex items-center justify-between px-1">
            <b>{t("ntf.title")}</b>
            <div className="flex items-center gap-2">
              {me?.preferences?.notifications?.sound === false ? <VolumeX className="size-4 muted" aria-label="Sound off" /> : <Volume2 className="size-4 muted" aria-label="Sound on" />}
              <button disabled={!data?.unread} onClick={async () => { await post("/notifications/read", { all: true }); mutate(); }} className="flex items-center gap-1 text-xs font-semibold text-(--accent) disabled:opacity-40"><CheckCheck className="size-3.5" />{t("ntf.markAll")}</button>
            </div>
          </div>
          <ul className="space-y-1">
            {data?.items.map((n) => (
              <li key={n.id}>
                <button onClick={() => open(n, close)} className={cx("flex w-full gap-3 rounded-lg px-2 py-2 text-start transition hover:bg-(--surface-2)", !n.readAt && "bg-(--surface-2)/60")}>
                  <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-(--accent)")} />{typeof n.params.from === "string" && <Avatar find name={n.params.from} size={32} className="mt-0.5" />}{noteApp(n) && <AppMark app={noteApp(n)!} size={32} className="mt-0.5" />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.7rem] font-bold uppercase tracking-wide muted">{t(`cat.${n.category}`)}</span>
                    <span className={cx("block leading-snug", !n.readAt && "font-semibold")}>{t(`n.${n.type}`, n.params)}</span>
                    {(n.type === "announcement" || n.type === "subscription.notice") && typeof n.params.body === "string" && <span className="mt-0.5 block text-xs muted">{n.params.body}</span>}
                    <span className="text-[0.7rem] muted">{timeAgo(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
            {!data?.items.length && <li className="py-8 text-center muted">{t("ntf.empty")}</li>}
          </ul>
          <Link href={`${base}/notifications`} onClick={close} className="mt-2 block rounded-lg border py-2 text-center text-xs font-bold hover:border-(--accent) hover:text-(--accent)">{t("ntf.viewAll")}</Link>
        </div>
      )}
    </Popover>
  );
}

export function HeaderTools({ level }: { level: Level }) {
  const { data: me } = useMe();
  return (
    <div className="flex items-center gap-2" data-tour="tools">
      {featureOn(me, "capture") && <Capture />}
      {featureOn(me, "quick_calc") && <QuickCalc />}
      {featureOn(me, "quick_notes") && <QuickNotes />}
      <Tour level={level} />
      <ThemeMenu />
      <LanguageMenu />
      <NotificationBell level={level} />
    </div>
  );
}

export type { Me };
