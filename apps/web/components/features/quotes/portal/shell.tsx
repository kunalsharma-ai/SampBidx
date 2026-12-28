"use client";
import { useEffect, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { CalendarClock, Lock, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { PublicLanguagePicker } from "@/components/PageTranslator";
import { fmtDateTime } from "@/lib/format";

/** The time that is left, counted down every second. */
export function Clock({ at }: { at: string }) {
  const [now, setNow] = useState(() => Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((+new Date(at) - now) / 1000)); if (!s) return <p className="text-lg font-extrabold">The deadline has passed</p>;
  const parts: [number, string][] = [[Math.floor(s / 86400), "days"], [Math.floor(s / 3600) % 24, "hours"], [Math.floor(s / 60) % 60, "min"], [s % 60, "sec"]];
  return <div className="vq-clock flex gap-3" role="timer" aria-label={`Quotation needed by ${fmtDateTime(at)}`}>{parts.map(([n, t]) => <span key={t} className="grid min-w-10 justify-items-center"><b className="text-2xl font-extrabold leading-none">{String(n).padStart(2, "0")}</b><span className="mt-1 text-[0.7rem] text-white/80">{t}</span></span>)}</div>;
}

/** Lines from one request to many vendors and back, behind the head of the page. */
const Paths = () => <svg aria-hidden className="vq-paths" viewBox="0 0 1200 340" preserveAspectRatio="xMidYMid slice">{[-40, 60, 165, 270, 380].map((y, i) => { const d = `M1230 ${y} C 940 ${y}, 900 170, 620 170 S 250 ${330 - i * 70}, -30 ${330 - i * 70}`; return <g key={y}><path d={d} /></g>; })}{[-40, 165, 380].map((y, i) => <path key={y} className="go" style={{ animationDelay: `${-1.7 * i}s` }} d={`M1230 ${y} C 940 ${y}, 900 170, 620 170`} />)}<circle cx="620" cy="170" r="5" opacity=".8" /></svg>;
const rise = (i: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { delay: 0.08 + i * 0.08, duration: 0.5, ease: [0.22, 1, 0.36, 1] as const } });

/** The page around everything a vendor sees without an account. */
export function PortalPage({ organisation, logoUrl, reference, title, deadline, open, note, children }: { organisation?: string; logoUrl?: string | null; reference?: string; title?: string; deadline?: string; open?: boolean; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="ws ws-public vq mode-light min-h-screen bg-(--bg) text-(--text)">
      <header className="vq-hero"><Paths />
        <div className="mx-auto max-w-6xl px-4 pb-24 pt-5 sm:px-6">
          <motion.div {...rise(0)} className="flex flex-wrap items-center justify-between gap-3"><span className="vq-logo"><Logo animated height={34} /></span><span className="flex items-center gap-3 text-sm font-semibold text-white/90"><span className="hidden items-center gap-1.5 sm:flex"><Lock className="size-4" />Secure quotation page</span><span className="rounded-xl border border-white/25 bg-black/20 px-1"><PublicLanguagePicker className="bg-transparent px-1.5 py-1.5 text-sm font-semibold text-white outline-none [&>option]:text-slate-900" /></span></span></motion.div>
          {organisation && <div className="mt-9 flex flex-wrap items-end justify-between gap-6">
            <div className="min-w-0 max-w-2xl">
              <motion.div {...rise(1)} className="flex items-center gap-3">{logoUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={logoUrl} alt="" className="h-11 max-w-36 rounded-xl bg-white object-contain p-1.5" />}<p className="min-w-0 text-sm font-semibold text-white/90"><span data-no-translate>{organisation}</span> <span>asks for your quotation</span></p></motion.div>
              <motion.h1 {...rise(2)} className="mt-3 break-words text-3xl font-extrabold leading-tight sm:text-[2.6rem]" data-no-translate>{title}</motion.h1>
              <motion.p {...rise(3)} className="mt-2 text-sm text-white/85">Reference <b data-no-translate className="text-white">{reference}</b></motion.p>{note}
            </div>
            {deadline && <motion.div {...rise(3)} className="vq-glass px-5 py-4"><p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-white/90"><CalendarClock className="size-4" />{open === false ? "Closed for new quotations" : "Time left to answer"}</p>{open !== false && <Clock at={deadline} />}<p className="mt-2.5 text-xs text-white/85">{open === false && <span>Deadline: </span>}{fmtDateTime(deadline)}</p></motion.div>}
          </div>}
        </div>
      </header>
      <motion.main {...rise(4)} className="relative z-10 mx-auto -mt-14 max-w-6xl px-4 pb-12 sm:px-6">{children}</motion.main>
      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 pb-8 text-xs muted sm:px-6"><span className="flex items-center gap-1.5"><ShieldCheck className="size-4 text-(--ok)" />Only the company that asks sees your answer. Other vendors never do.</span><span>Powered by SampBidx</span></footer>
    </div>
  );
}
