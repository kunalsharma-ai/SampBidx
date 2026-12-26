"use client";
import { Banknote, CalendarPlus, Check, Copy, Flag, Hash, Hourglass, Mail, Radar, UsersRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PRIORITY_LABELS } from "@sampbidx/core";
import { CompanyMark } from "@/components/features/logos/Mark";
import { Avatar } from "@/components/ui/Avatar";
import { canUse, useMe } from "@/lib/hooks";
import { cx, fmtDateTime, fmtMoney } from "@/lib/format";
import { Digits, HERO_LIGHT, useLeft, useLight, type Light } from "./parts";
import type { Bid360, Human } from "./types";

type Head = Bid360["head"];
const STATE: Record<string, Light> = { won: "ok", partially_won: "ok", converted_to_project: "ok", approved: "ok", lost: "bad", expired: "bad", cancelled: "off", no_bid: "off", on_hold: "off", draft: "off", approval_pending: "warn", negotiation: "warn", revised: "warn" };

/** The first thing on a bid: what it is, for whom, how much, where it stands, how much time is left and who has it. */
export function Banner({ h, percent, small }: { h: Head; percent?: number; small?: boolean }) {
  const { data: me } = useMe(); const [copied, setCopied] = useState(false); const light = HERO_LIGHT[STATE[h.status] ?? "ok"];
  const copy = async () => { try { await navigator.clipboard.writeText(h.ref); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* The number can still be selected by hand. */ } };
  return (
    <header className="b3-hero mb-5" aria-label="Bid summary">
      <span className="b3-glow a" aria-hidden /><span className="b3-glow b" aria-hidden />
      <div className={cx("p-4 sm:p-6", small ? "space-y-3" : "space-y-4 lg:p-7")}>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={copy} className="b3-pill font-mono" aria-label="Copy the bid ID"><Hash className="size-3.5" /><span data-no-translate>{h.ref}</span>{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5 opacity-70" />}</button>
          {h.revision > 1 && <span className="b3-pill"><span>Revision</span> {h.revision}</span>}
          <span className="b3-pill" style={{ color: ["URGENT", "HIGH"].includes(h.priority) ? (h.priority === "URGENT" ? "var(--b3-bad)" : "var(--b3-warn)") : undefined }}><Flag className="size-3.5" /><span>{PRIORITY_LABELS[h.priority as keyof typeof PRIORITY_LABELS] ?? h.priority}</span><span className="max-sm:sr-only">priority</span></span>
          <span className="b3-pill"><CalendarPlus className="size-3.5" /><span className="max-sm:sr-only">Created</span><span data-no-translate>{fmtDateTime(h.createdAt)}</span></span>
        </div>
        <div className="flex items-start gap-3 sm:gap-4">
          <CompanyMark id={h.client.id} name={h.client.name} className={cx("shrink-0 rounded-2xl text-base shadow-lg", small ? "size-11" : "size-12 sm:size-16")} />
          <div className="min-w-0 flex-1">
            <h1 className="b3-title" data-long={h.title.length > 90 || small ? "" : undefined} data-no-translate>{h.title}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">{canUse(me, "clients") ? <Link href={`/app/clients/${h.client.id}`} className="b3-client hover:underline" style={{ color: "var(--b3-warn)" }} data-no-translate>{h.client.name}</Link> : <span className="b3-client" style={{ color: "var(--b3-warn)" }} data-no-translate>{h.client.name}</span>}
              {!small && <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm"><Mail className="size-4 opacity-80" aria-hidden /><span className="muted">Sent by</span>{h.sender.name || h.sender.email ? <><b data-no-translate>{h.sender.name ?? ""}</b>{h.sender.email && <a href={`mailto:${h.sender.email}`} className="b3-wrap underline decoration-white/40 underline-offset-2 hover:decoration-white" data-no-translate>{h.sender.email}</a>}</> : <span>Not Available</span>}</span>}</div>
            {!small && h.emailSubject && <p className="b3-wrap mt-1 text-xs muted"><span>Subject of the e-mail:</span> <span data-no-translate>{h.emailSubject}</span></p>}
          </div>
        </div>
        <dl className="b3-tiles">
          <div className="b3-tile"><dt><Banknote className="size-4" aria-hidden />Quotation amount</dt><dd className="b3-value mt-1">{h.amount === null ? "Hidden" : h.amount.value ? <span data-no-translate>{fmtMoney(h.amount.value, h.amount.currency)}</span> : "Not priced yet"}</dd></div>
          <div className="b3-tile"><dt><Radar className="size-4" aria-hidden />Current status</dt><dd className="b3-value mt-1 flex items-center gap-2" style={{ color: light }}><span className="size-2.5 shrink-0 rounded-full bg-current" aria-hidden /><span className="min-w-0 hyphens-auto">{h.statusLabel}</span></dd>{percent !== undefined && !small && <div className="b3-bar mt-2 h-1.5!"><i style={{ width: `${percent}%`, background: light }} /></div>}</div>
          <div className="b3-tile"><dt><Hourglass className="size-4" aria-hidden />TAT countdown</dt><dd className="mt-1.5">{h.clock ? <Tat clock={h.clock} calendar={h.calendar} /> : <Deadline at={h.dueAt} done={h.decided || !!h.sentAt} />}</dd></div>
          <div className="b3-tile"><dt><UsersRound className="size-4" aria-hidden />Assigned POC</dt><dd className="mt-1.5 grid gap-x-4 gap-y-1.5 @min-[1240px]:grid-cols-2"><Poc label="Bid Executive" people={h.executive ? [h.executive] : []} /><Poc label="Bid Manager" people={h.managers} /></dd></div>
        </dl>
      </div>
    </header>
  );
}
function Poc({ label, people }: { label: string; people: Human[] }) {
  const p = people[0]; const rest = people.slice(1).map((x) => x.name).join(", ");
  return <div className="flex min-w-0 items-center gap-2">{p?.name && <Avatar id={p.id} name={p.name} size={30} hideStatus className="max-sm:hidden" />}<div className="b3-wrap min-w-0 leading-tight"><div className="text-[0.7rem] muted">{label}</div><div className="text-sm font-bold">{p?.name ? <span data-no-translate>{p.name}</span> : "Not Assigned"}{rest && <span className="ms-1 text-xs font-semibold muted" title={rest}>+{people.length - 1}</span>}</div></div></div>;
}
function Tat({ clock, calendar }: { clock: NonNullable<Head["clock"]>; calendar: Head["calendar"] }) {
  const c = useLight(clock, calendar); const color = HERO_LIGHT[c.light];
  return <div role="timer" aria-label={`${c.word}: ${c.text}`} title={fmtDateTime(clock.deadline)}><div className="text-[clamp(.9rem,1.5cqi,1.15rem)]">{c.running ? <Digits minutes={c.remainingMinutes} color={color} /> : <b style={{ color }}>{c.word}</b>}</div><div className="mt-1 text-xs font-semibold" style={{ color }}>{c.running ? <span>{c.word}</span> : <span>Completed</span>}<span className="ms-1.5 font-medium muted"><span data-no-translate>{c.percent}%</span> <span>used</span></span></div></div>;
}
function Deadline({ at, done }: { at: string | null; done: boolean }) {
  const left = useLeft(at);
  if (!at || left === null) return <b className="text-sm">Not Available</b>;
  if (done) return <><b className="text-sm" style={{ color: "var(--b3-off)" }}>Completed</b><div className="text-xs muted" data-no-translate>{fmtDateTime(at)}</div></>;
  const color = HERO_LIGHT[left < 0 ? "bad" : left < 1440 ? "warn" : "ok"];
  return <div role="timer"><div className="text-[clamp(.9rem,1.5cqi,1.15rem)]"><Digits minutes={left} color={color} /></div><div className="mt-1 text-xs font-semibold" style={{ color }}>{left < 0 ? "Past the submission deadline" : "To the submission deadline"}</div></div>;
}
