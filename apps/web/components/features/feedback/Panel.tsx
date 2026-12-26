"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { MessageCircleHeart, X } from "lucide-react";
import { useMe } from "@/lib/hooks";
import { featureOn } from "@/lib/controls";
import { cx } from "@/lib/format";
import { Skeleton } from "@/components/ui";
import { FeedbackForm } from "./Form";
import { RecordingBar } from "./record";
import { FeedbackSign, TAB_EVENT, openFeedback, setTabHidden, tabHidden, useFeedbackOpen, useSetup, type FormStart } from "./shared";

/** The form beside the page, opened from anywhere with `openFeedback()`. What was typed stays when it is closed. */
export function FeedbackPanel() {
  const { data: me } = useMe(); const on = !!me && featureOn(me, "feedback"); const [open, setOpen] = useState(false), [start, setStart] = useState<{ n: number; from?: FormStart }>({ n: 0 }); const { data: setup, error } = useSetup(on && open); const panel = useRef<HTMLDivElement>(null), back = useRef<HTMLElement | null>(null);
  useFeedbackOpen((from) => { if (!on) return; back.current = document.activeElement as HTMLElement; setStart((s) => ({ n: s.n + 1, from })); setOpen(true); }); const close = () => { setOpen(false); back.current?.focus?.({ preventScroll: true }); };
  useEffect(() => {
    if (!open) return; panel.current?.focus({ preventScroll: true }); const old = document.body.style.overflow; document.body.style.overflow = "hidden";
    // A list opened inside the form closes first
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) close(); if (e.key !== "Tab" || !panel.current) return; const l = [...panel.current.querySelectorAll<HTMLElement>("a[href],button:not(:disabled),input:not(:disabled),textarea:not(:disabled)")].filter((x) => x.offsetParent !== null); if (!l.length) return; if (e.shiftKey && (document.activeElement === l[0] || document.activeElement === panel.current)) { e.preventDefault(); l[l.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === l[l.length - 1]) { e.preventDefault(); l[0].focus(); } };
    window.addEventListener("keydown", k); return () => { window.removeEventListener("keydown", k); document.body.style.overflow = old; };
  }, [open]);
  return (
    <><RecordingBar /><AnimatePresence>{open && <motion.div className="fixed inset-0 z-50 flex justify-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
      <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={close} />
      <motion.div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Share Your Feedback" className="fb fb-panel bare" initial={{ y: 28, opacity: 0.4 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 28, opacity: 0 }} transition={{ type: "spring", stiffness: 340, damping: 34 }}>
        <div className="fb-panel-head"><FeedbackSign size={46} /><div className="min-w-0 flex-1"><h2 className="text-lg font-extrabold leading-tight">Share Your Feedback</h2><p className="text-xs opacity-90">{setup?.texts.motto ?? "Every suggestion matters. Every improvement starts with your feedback."}</p></div><button type="button" onClick={close} aria-label="Close" className="grid size-9 shrink-0 place-items-center rounded-full bg-white/15 transition hover:bg-white/30"><X className="size-5" /></button></div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">{setup ? <FeedbackForm key={start.n} setup={setup} start={start.from} onDone={close} onLeave={() => setOpen(false)} /> : error ? <p role="alert" className="text-sm text-(--bad)">{(error as Error).message}</p> : <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-10" /><Skeleton className="h-40" /></div>}</div>
      </motion.div>
    </motion.div>}</AnimatePresence></>
  );
}

/**
 * The small shortcut on every page. On a computer it is a narrow tab in the margin beside the page, half way down, so it never lies on
 * the page, the SampConnect button or the calculator. On a phone it is a round button at the start of the line of the SampConnect button.
 * Everybody may take it away; the Feedback Centre brings it back.
 */
export function FeedbackTab() {
  const { data: me } = useMe(); const path = usePathname() ?? ""; const on = !!me && !me.isPlatform && me.access.feedback?.state === "active" && me.access.feedback_shortcut?.state === "active"; const here = /^\/app\/feedback(\/|$)/.test(path); const { data: setup } = useSetup(on); const [off, setOff] = useState(true);
  useEffect(() => { const f = () => setOff(tabHidden()); f(); window.addEventListener(TAB_EVENT, f); return () => window.removeEventListener(TAB_EVENT, f); }, []);
  if (!on || off || here || !setup?.may.send) return null; const { label, side } = setup.shortcut;
  return (
    <div className={cx("fb-rail", side === "start" && "fb-rail-start")}><div className="fb-tab">
      <button type="button" className="fb-tab-main" onClick={() => openFeedback()} aria-label={label} title={label}><MessageCircleHeart aria-hidden className="size-4 shrink-0" /><span className="fb-tab-text">{label}</span></button>
      <button type="button" className="fb-tab-x" aria-label="Hide the feedback button" title="Hide the feedback button" onClick={() => setTabHidden(true)}><X aria-hidden className="size-3" /></button>
    </div></div>
  );
}
