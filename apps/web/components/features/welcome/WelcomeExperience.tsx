"use client";
import { useEffect, useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useReducedMotion } from "motion/react";
import { greetingFirstName } from "@sampbidx/core";
import type { LookEvent } from "@/lib/look";
import { homeFor, startFor, type Portal } from "@/lib/routing";
import type { Level, Me } from "@/lib/types";
import { occasion, recentWords, stillHere, uncover, type Occasion } from "@/lib/welcome";
import { WelcomePlayer } from "./Player";

export const ROLE_NAME: Record<Level, string> = { console: "Console Admin", super: "Super Admin", admin: "Admin", member: "Member" };
export const guestOf = (me: Me) => ({ first: greetingFirstName(me), name: me.name || me.email, photo: me.photo ?? null, role: ROLE_NAME[me.level], place: me.level === "console" ? "SampBidx" : [me.team?.name, me.tenant?.branding?.displayName || me.tenant?.name].filter(Boolean).join(" · ") || null });
/** Longest time the logo may stand while the server has not answered */
const PATIENCE = 5000;

/** Decides whether the welcome plays, and plays it. It stands in the shells, so moving between pages never starts it again. */
export function WelcomeExperience({ me, portal, level, dark, event }: { me: Me | undefined; portal: Portal; level: Level; dark: boolean; event?: LookEvent | null }) {
  const [due, setDue] = useState<Occasion>(null), path = usePathname(), reduced = useReducedMotion();
  const [first, setFirst] = useState("");
  useLayoutEffect(() => { const o = occasion(portal); if (o) { setDue(o); setFirst(path); } uncover(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = !!me && me.stage === "FULL" && (me.level === "console") === (portal === "console"), plan = me?.welcome;
  useEffect(() => { if (due && me && (!ready || !plan?.on)) setDue(null); }, [due, me, ready, plan?.on]);
  useEffect(() => { if (!due || me) return; const t = setTimeout(() => setDue(null), PATIENCE); return () => clearTimeout(t); }, [due, me]);

  // Remembers that the application is open, so a second tab or a refresh is not taken for a new start.
  useEffect(() => {
    if (!ready || !plan || !me) return; const note = () => stillHere(portal, me.id, plan, dark);
    note(); const t = setInterval(note, 5 * 60_000); window.addEventListener("pagehide", note);
    return () => { clearInterval(t); window.removeEventListener("pagehide", note); };
  }, [ready, portal, me?.id, plan?.on, plan?.pauseHours, dark]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!due) return null;
  // Somebody who comes back to one certain page, from an e-mail or a bookmark, gets the short one.
  const elsewhere = due === "open" && !!me && ![homeFor(me.level), startFor(me)].includes(first), animation = me?.preferences?.animation;
  return <WelcomePlayer plan={ready ? plan : undefined} guest={ready ? guestOf(me) : null} level={level} dark={dark} event={event} short={plan?.mode === "short" || animation === "subtle" || elsewhere} calm={!!reduced || animation === "off"}
    recent={me ? recentWords(portal, me.id) : []} onWords={(r) => me && plan && stillHere(portal, me.id, plan, dark, r)} onEnd={() => setDue(null)} />;
}
