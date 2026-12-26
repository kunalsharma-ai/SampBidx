"use client";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { startLookPreview, useLookPreview, type LookEvent, type Place } from "@/lib/look";
import { APP } from "@/lib/routing";
import { FestivalArtwork } from "./Art";

/** Where a page belongs: festival pictures and effects only show in the first four. */
export const placeOf = (pathname: string): Place => {
  const p = pathname.startsWith(APP) ? pathname.slice(APP.length) : pathname; if (p === "" || p === "/") return "home"; if (/^\/dashboards\/(bids|vendors|projects)\/?$/.test(p) || p === "/analytics") return "dashboards"; if (/^\/studio\/?$/.test(p)) return "studio"; return "work";
};
const KEY = "sbx-fest-closed";
/** The greeting of the running event. People can close it for as long as the event lasts. */
export function FestivalBanner({ event, always }: { event: LookEvent; always?: boolean }) {
  const id = `${event.id}:${event.day}`; const [closed, setClosed] = useState(() => { try { return typeof window !== "undefined" && localStorage.getItem(KEY) === id; } catch { return false; } });
  if (closed && !always) return null; const { colors, art, greeting, line } = event.look;
  return (
    <section className="fest-banner" data-festival-banner={event.key ?? "OWN"} aria-label={event.name}>
      <div className="fest-pattern" aria-hidden />
      <div className="relative min-w-0 flex-1 py-5 ps-5 sm:ps-8">
        <span className="fest-chip">{event.name}</span>
        <p className="mt-2 text-2xl font-extrabold leading-tight sm:text-3xl">{greeting}</p>
        <p className="mt-1 max-w-xl text-sm text-white/85">{line}</p>
      </div>
      <FestivalArtwork art={art} colors={colors} className="fest-art" />
      {!always && <button type="button" aria-label="Close" className="absolute end-3 top-3 grid size-8 place-items-center rounded-full bg-black/25 text-white hover:bg-black/40" onClick={() => { setClosed(true); try { localStorage.setItem(KEY, id); } catch { /* private mode */ } }}><X className="size-4" /></button>}
    </section>
  );
}
/** A small sign of the event above the foot of the menu, on every page. */
export function FestivalSide({ event }: { event: LookEvent | null }) {
  return event ? <div className="fest-side mx-0!" title={event.name}><FestivalArtwork art={event.look.art} colors={event.look.colors} /><span className="min-w-0">{event.look.greeting}</span></div> : null;
}
/** Shown while a theme or an event is only being tried out. */
export function PreviewBar() {
  const p = useLookPreview(); const pathname = usePathname(); if (!p) return null;
  return <div className="fixed inset-x-0 bottom-20 z-[44] mx-auto flex w-fit max-w-[94vw] items-center gap-3 rounded-full border bg-(--surface-solid) py-2 pe-2 ps-5 text-sm font-semibold text-(--text) shadow-2xl md:bottom-6" role="status" data-look-preview key={pathname}><span className="size-2.5 shrink-0 rounded-full bg-(--accent)" /><span className="min-w-0 truncate">Preview for you only: <span data-no-translate>{p.name}</span></span><button type="button" onClick={() => startLookPreview(null)} className="rounded-full bg-(--text) px-4 py-1.5 text-xs font-bold text-(--bg)">End preview</button></div>;
}
