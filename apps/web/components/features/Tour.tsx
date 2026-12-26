"use client";
import { useCallback, useEffect, useState } from "react";
import { useDialog } from "@/components/ui/layer";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Compass, X } from "lucide-react";
import { useMe } from "@/lib/hooks";

type Step = { sel: string; title: string; text: string };
const COMMON: Step[] = [
  { sel: 'nav[aria-label="Main menu"]', title: "Your menu", text: "Everything you can use is here, in a few sections with everything in them below. You can minimize the menu and put it in your own order. What your plan or administrator has not given you is hidden." },
  { sel: 'button[aria-label="Search pages"]', title: "Jump anywhere", text: "Press Ctrl+K (⌘K on Mac) and type a page name to go straight there." },
  { sel: '[data-tour="tools"]', title: "Look, language and alerts", text: "Change colours and dark mode, switch language, and open your notifications. Set quiet hours under Account > Notifications." },
  { sel: "main h1", title: "The ⓘ icons", text: "Every page has an information icon next to its title. It explains what the page does, who can use it and what happens when you use it." },
  { sel: '[data-tour="user"]', title: "Your account", text: "Password, two-step sign-in, sessions and sign-out are here." },
];
const EXTRA: Record<string, Step[]> = {
  super: [{ sel: '[data-menu="menu.admin"]', title: "Your people", text: "Under Users & members, add Super Admins, Admins and Members up to your plan's number of users, and decide what each of them may do." }],
  admin: [{ sel: '[data-menu="menu.bidding"]', title: "Approvals", text: "Bids from your team that need your commercial decision wait under Costing & quotation." }],
  member: [{ sel: '[data-menu="menu.bidding"]', title: "Your bids", text: "My bids lists the bids assigned to you, with their deadline and next step." }],
  console: [{ sel: 'a[href="/console/clients"]', title: "Clients", text: "Each paying organisation, its plan and its number of users." }],
};

/** A short guided walkthrough (spec 10). Starts by itself once for people who chose the beginner experience. */
export function Tour({ level }: { level: string }) {
  const { data: me } = useMe();
  const [i, setI] = useState<number | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const steps = [...COMMON.slice(0, 1), ...(EXTRA[level] ?? []), ...COMMON.slice(1)];
  const key = me ? `sbx-tour-${level}-${me.id}` : null;
  useEffect(() => {
    if (!key || me?.preferences.experience !== "beginner") return;
    if (!localStorage.getItem(key)) setTimeout(() => setI(0), 1200);
  }, [key, me?.preferences.experience]);
  const measure = useCallback(() => {
    if (i === null) return;
    const el = document.querySelector(steps[i].sel) as HTMLElement | null;
    if (!el || el.offsetParent === null) { setBox(null); return; }
    el.scrollIntoView({ block: "nearest" });
    setBox(el.getBoundingClientRect());
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { measure(); window.addEventListener("resize", measure); return () => window.removeEventListener("resize", measure); }, [measure]);
  const end = () => { setI(null); if (key) localStorage.setItem(key, "done"); };
  const win = useDialog(i !== null, end);
  const step = i === null ? null : steps[i];
  const pad = 6;
  const TIP_H = 190;
  const tipTop = !box ? window.innerHeight / 2 - 90 : box.bottom + 12 + TIP_H < window.innerHeight ? box.bottom + 12 : box.top - 12 - TIP_H > 0 ? box.top - 12 - TIP_H : Math.max(12, window.innerHeight / 2 - TIP_H / 2);
  // Tall targets such as the menu: put the tip beside them instead of over them.
  const beside = box && box.height > window.innerHeight * 0.5;
  const tipLeft = !box ? window.innerWidth / 2 - 170 : beside ? Math.min(box.right + 16, window.innerWidth - 352) : Math.max(12, Math.min(box.left, window.innerWidth - 352));
  const top = beside ? Math.max(12, Math.min(box!.top + 40, window.innerHeight - TIP_H - 12)) : tipTop;
  // Portal into the application root so the tip keeps its colours (the header's blur would trap a fixed element).
  const root = typeof document !== "undefined" ? (document.querySelector(".ws") as HTMLElement | null) ?? document.body : null;
  return (
    <>
      <button type="button" aria-label="Take the tour" title="Take the tour" onClick={() => setI(0)} className="grid size-9 place-items-center rounded-full border transition hover:scale-105 hover:text-(--accent)"><Compass className="size-4" /></button>
      {root && createPortal(
        <AnimatePresence>
          {step && (
            <motion.div key="tour" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[100] outline-none" ref={win} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Guided tour">
              <div className="absolute inset-0" onClick={end} style={{ background: box ? "transparent" : "rgba(2,6,23,.55)" }} />
              {box && <motion.div layout className="pointer-events-none absolute rounded-xl ring-4 ring-(--accent)" style={{ top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2, boxShadow: "0 0 0 9999px rgba(2,6,23,.55)" }} />}
              <motion.div layout className="card absolute w-[340px] bg-(--surface-solid)! p-4" style={{ top, left: tipLeft, background: "var(--surface-solid, #fff)", color: "var(--text)" }}>
                <button type="button" aria-label="Close tour" onClick={end} className="absolute end-2 top-2 rounded p-1 muted hover:text-(--text)"><X className="size-4" /></button>
                <div className="text-xs font-bold text-(--accent)">Step {i! + 1} of {steps.length}</div>
                <div className="mt-1 font-bold">{step.title}</div>
                <p className="mt-1 text-sm muted">{step.text}</p>
                <div className="mt-3 flex justify-between">
                  <button type="button" className="text-sm muted hover:text-(--text)" onClick={end}>Skip</button>
                  <div className="flex gap-2">
                    {i! > 0 && <button type="button" className="rounded-lg border px-3 py-1.5 text-sm" onClick={() => setI(i! - 1)}>Back</button>}
                    <button type="button" className="rounded-lg bg-(--accent) px-3 py-1.5 text-sm font-semibold text-(--accent-ink)" onClick={() => (i! + 1 < steps.length ? setI(i! + 1) : end())}>{i! + 1 < steps.length ? "Next" : "Done"}</button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>, root)}
    </>
  );
}
