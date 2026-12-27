"use client";
import { useState } from "react";
import { useReducedMotion } from "motion/react";
import { Play } from "lucide-react";
import { createPortal } from "react-dom";
import type { WelcomeMode } from "@sampbidx/core";
import { Button, Field, Select, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { WelcomePlayer } from "./Player";
import { guestOf } from "./WelcomeExperience";

/** My Security: the own welcome after signing in. Only there when the Console and the feature allow an own choice. */
export function OwnWelcome() {
  const { data: me, mutate } = useMe(), toast = useToast(), reduced = useReducedMotion(), [run, setRun] = useState(0), [on, setOn] = useState(false), [busy, setBusy] = useState(false), w = me?.welcome;
  if (!me || !w?.mayChoose) return null;
  const save = async (mode: WelcomeMode | null) => { setBusy(true); try { await put("/auth/preferences/welcome", { mode }); await mutate(); toast({ tone: "ok", text: "Your welcome is saved" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  // Inside the shell, so the preview wears the same colours as the real one
  const host = typeof document === "undefined" ? null : document.querySelector(".ws"), dark = !!host?.classList.contains("mode-dark");
  return (
    <section className="card p-6 lg:col-span-2">
      <h2 className="mb-1 text-lg font-bold">Welcome after signing in</h2>
      <p className="mb-4 text-sm muted">The animation with the SampBidx logo and your greeting. You can skip it at any moment.</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-80"><Field label="How it plays" icon={null}><Select disabled={busy} value={w.choice ?? ""} onChange={(e) => save((e.target.value || null) as WelcomeMode | null)}><option value="">As set by the Console Admin</option><option value="full">Full animation</option><option value="short">Short: logo and greeting</option><option value="off">No welcome</option></Select></Field></div>
        {w.mode !== "off" && <Button variant="outline" icon={<Play className="size-4" />} onClick={() => { setRun((n) => n + 1); setOn(true); }}>Play it now</Button>}
      </div>
      {on && host && createPortal(<WelcomePlayer key={run} run={run + 1} plan={w} guest={guestOf(me)} level={me.level} dark={dark} event={me.look?.event} short={w.mode === "short" || me.preferences.animation === "subtle"} calm={!!reduced || me.preferences.animation === "off"} onEnd={() => setOn(false)} />, host)}
    </section>
  );
}
