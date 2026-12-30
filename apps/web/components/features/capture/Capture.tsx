"use client";
import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { Camera, Circle } from "lucide-react";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { useToast, usePopover } from "@/components/ui";
import { CAPTURE_SETTINGS, clock, type CaptureKey } from "@sampbidx/core";
import { capture, openPicture, nameNow } from "./actions";
import { hub, problem, setHub, setSay, useHubPart } from "./store";
import { onRecorded, stopRecording, useRecorder, recorderState } from "./engine/recorder";
import { useNow } from "./parts";
import type { Overview } from "./types";
import "./capture.css";

const Panel = dynamic(() => import("./Panel"), { ssr: false, loading: () => <div className="h-96" /> });
const Stage = dynamic(() => import("./Stage"), { ssr: false });
const OPEN = "sbx:capture";
/** Opens the menu of Capture & Record from anywhere in the application. */
export const openCapture = () => window.dispatchEvent(new Event(OPEN));

/** Is this key press the shortcut? The place of the key counts, because Alt writes other letters on some keyboards. */
const pressed = (e: KeyboardEvent, k: string) => { if (!k) return false; const p = k.split("+"), key = p.at(-1)!; return e.ctrlKey === p.includes("Ctrl") && e.altKey === p.includes("Alt") && e.shiftKey === p.includes("Shift") && !e.metaKey && (e.code === `Key${key}` || e.code === `Digit${key}` || e.code === key); };

/** The button in the header and everything it opens. Mounted once, in HeaderTools, so that a recording goes on while the pages change. */
export function Capture() {
  const { data: me } = useMe(), toast = useToast(), path = usePathname() ?? "", router = useRouter(); const { data } = useApi<Overview>(me ? "/captures/overview" : null, { dedupingInterval: 60_000, revalidateIfStale: false, shouldRetryOnError: false });
  const open = useHubPart((h) => h.panel), busy = useHubPart((h) => !!h.busy || h.count > 0 || !!h.pick || !!h.scroll || h.docs.length > 0 || !!h.video || !!h.setup || h.flash > 0), rec = useRecorder(), live = rec.phase === "recording" || rec.phase === "paused"; const settings = data?.settings ?? CAPTURE_SETTINGS, admin = !!me?.isPlatform;
  const may = { record: admin || canUse(me, "capture_record"), share: admin || canUse(me, "capture_share") }; const home = admin ? "/console/captures" : "/app/captures"; const shortcuts = useRef(settings.keys); shortcuts.current = settings.keys;
  const { anchor, show } = usePopover<HTMLButtonElement>(open, () => setHub({ panel: false }), 520);
  useEffect(() => { setSay((text, tone = "ok") => toast({ tone, text })); }, [toast]);
  useEffect(() => { setHub({ settings, user: me?.id ?? "", home, may, maxMinutes: data?.rules.maxMinutes ?? 30 }); }, [settings, me?.id, home, may.record, may.share, data?.rules.maxMinutes]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onRecorded((r) => setHub((h) => ({ video: r, kept: h.kept + 1 }))), []);
  useEffect(() => { const f = () => setHub({ panel: true }); window.addEventListener(OPEN, f); return () => window.removeEventListener(OPEN, f); }, []); useEffect(() => { setHub({ panel: false }); }, [path]);
  // Leaving the page would end a recording
  useEffect(() => { if (rec.phase === "idle") return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f); }, [rec.phase === "idle"]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const act: Record<CaptureKey, () => void> = { menu: () => setHub((h) => ({ panel: !h.panel })), area: () => void capture("area", 0), fullpage: () => void capture("fullpage", 0), visible: () => void capture("visible", 0), history: () => router.push(home), record: () => { const p = recorderState().phase; if (p === "recording" || p === "paused") stopRecording(); else if (p === "idle" && may.record) setHub({ panel: false, setup: { mic: false, system: false, area: false } }); } };
    const k = (e: KeyboardEvent) => { if (e.repeat || e.defaultPrevented) return; const at = document.activeElement as HTMLElement | null, writes = /mac/i.test(navigator.platform) && !!at && (at.isContentEditable || /^(INPUT|TEXTAREA)$/.test(at.tagName)); if (writes || e.getModifierState("AltGraph")) return; const hit = (Object.keys(act) as CaptureKey[]).find((x) => pressed(e, shortcuts.current[x])); if (!hit || (hub().editor && hit !== "record") || hub().pick) return; e.preventDefault(); act[hit](); };
    // While the menu is open, a copied picture can simply be pasted
    const p = (e: ClipboardEvent) => { if (!hub().panel) return; const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); setHub({ panel: false }); openPicture(f, nameNow("IMAGE")).catch(problem); } };
    window.addEventListener("keydown", k); window.addEventListener("paste", p); return () => { window.removeEventListener("keydown", k); window.removeEventListener("paste", p); };
  }, [home, may.record, router]); // eslint-disable-line react-hooks/exhaustive-deps
  const hint = live ? "Recording. Open Capture & Record" : "Capture & Record";
  return (
    <>
      <button ref={anchor} type="button" data-capture="button" onClick={() => setHub((h) => ({ panel: !h.panel }))} aria-label={hint} title={settings.keys.menu ? `${hint} · ${settings.keys.menu}` : hint} aria-haspopup="dialog" aria-expanded={open} className={cx("cap-launch", open && "is-open", live && "is-live", rec.phase === "paused" && "is-paused")}>
        {live ? <Circle aria-hidden className="size-3.5 fill-current" /> : <Camera aria-hidden className="size-[18px]" />}<span className="cap-launch-name">{live ? <Time /> : "Capture"}</span>
      </button>
      {show(<Panel may={may} home={home} settings={settings} />, "cap-panel p-0! scroll-thin")}
      {(busy || rec.phase !== "idle") && <Stage me={me} />}
    </>
  );
}
const Time = () => { const s = useNow(); return <span data-no-translate className="tabular-nums">{clock(s)}</span>; };

/** The narrowest phones have no room left in the header. There the button is a small tab in the page margin, on the other side than the feedback button. */
export function CaptureTab() {
  const { data: me } = useMe(), rec = useRecorder(); const on = !!me && (me.isPlatform || canUse(me, "capture")); if (!on) return null;
  return <div className="cap-rail" data-capture-ui><button type="button" className={cx("cap-tab", rec.phase !== "idle" && "is-live")} onClick={openCapture} aria-label="Capture & Record" title="Capture & Record"><Camera aria-hidden className="size-3.5" /></button></div>;
}
