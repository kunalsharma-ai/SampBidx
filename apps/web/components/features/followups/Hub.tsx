"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { BarChart3, CalendarDays, FileText, LayoutDashboard, Plus, Settings2 } from "lucide-react";
import { Button, PageHeader, Skeleton } from "@/components/ui";
import { cx } from "@/lib/format";
import { canDo, canUse, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { FollowUpForm } from "../ops/Work";
import { Calendar } from "./Calendar";
import { Overview } from "./Overview";
import { Performance } from "./Performance";
import { Policy } from "./Policy";
import { Templates } from "./Templates";

const SECTIONS = [
  { key: "", label: "Follow-ups", icon: LayoutDashboard, feature: "follow_ups" }, { key: "calendar", label: "Calendar", icon: CalendarDays, feature: "follow_ups" }, { key: "performance", label: "Email performance", icon: BarChart3, feature: "follow_ups" },
  { key: "templates", label: "Follow-up templates", icon: FileText, feature: "follow_up_templates" }, { key: "policy", label: "Follow-up policy", icon: Settings2, feature: "follow_ups" },
] as const;

export function FollowUpHub() { return <Suspense fallback={<Skeleton className="h-96" />}><Hub /></Suspense>; }
function Hub() {
  const { data: me } = useMe(); const params = useParams<{ section?: string[] }>(); const [plan, setPlan] = useState(false); const [turn, setTurn] = useState(0);
  if (!me) return <Skeleton className="h-96" />;
  const list = SECTIONS.filter((s) => canUse(me, s.feature)); const active = list.find((s) => s.key === (params.section?.[0] ?? ""))?.key ?? "";
  return (
    <div>
      <PageHeader title="Follow-Up Center" subtitle={me.level === "member" ? "Your follow-ups after every bid, planned by the company policy." : "Every follow-up after a bid, planned by one company policy."} actions={canDo(me, "follow_up_tasks", "edit") && <Button variant="outline" icon={<Plus className="size-4" />} onClick={() => setPlan(true)}>Plan follow-up</Button>} />
      <nav aria-label="Follow-up sections" className="scroll-thin mb-5 flex gap-1 overflow-x-auto rounded-(--radius) border bg-(--surface-2) p-1">
        {list.map((s) => <Link key={s.key} href={`${APP}/follow-up-center${s.key ? `/${s.key}` : ""}`} aria-current={active === s.key ? "page" : undefined} className={cx("relative flex shrink-0 items-center gap-2 rounded-[calc(var(--radius)-4px)] px-3.5 py-2 text-sm font-semibold transition-colors", active === s.key ? "text-(--text)" : "muted hover:text-(--text)")}>
          {active === s.key && <motion.span layoutId="follow-section" className="absolute inset-0 rounded-[calc(var(--radius)-4px)] bg-(--surface-solid) shadow-sm ring-1 ring-(--border)" transition={{ type: "spring", stiffness: 480, damping: 36 }} />}<span className="relative flex items-center gap-2"><s.icon className="size-4" />{s.label}</span></Link>)}
      </nav>
      <AnimatePresence mode="wait"><motion.div key={active + turn} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
        {active === "" && <Overview />}{active === "calendar" && <Calendar />}{active === "performance" && <Performance />}{active === "templates" && <Templates />}{active === "policy" && <Policy />}
      </motion.div></AnimatePresence>
      {plan && <FollowUpForm f={{}} onClose={() => setPlan(false)} onDone={async () => { setPlan(false); setTurn(turn + 1); }} />}
    </div>
  );
}
