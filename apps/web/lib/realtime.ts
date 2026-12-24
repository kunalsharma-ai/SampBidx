"use client";
import { useEffect, useRef } from "react";

type Handler = (data: unknown) => void;
const handlers = new Map<string, Set<Handler>>();
let source: EventSource | null = null;
let users = 0;

function open() {
  if (source || typeof window === "undefined") return;
  source = new EventSource("/api/events", { withCredentials: true });
  for (const type of ["notification", "chat", "chat.read", "chat.typing", "support", "subscription"]) {
    source.addEventListener(type, (e) => {
      let data: unknown = null;
      try { data = JSON.parse((e as MessageEvent).data); } catch {}
      handlers.get(type)?.forEach((h) => h(data));
    });
  }
}

/** Subscribe to a server-sent event type. One shared connection per tab; it reconnects on its own. */
export function useRealtime(type: string, handler: Handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const h: Handler = (d) => ref.current(d);
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type)!.add(h);
    users++;
    open();
    return () => {
      handlers.get(type)!.delete(h);
      users--;
      if (users <= 0 && source) { source.close(); source = null; }
    };
  }, [type]);
}

/** Short two-tone chime made with Web Audio, so no sound file is needed. */
export function playChime() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    [880, 1318.5].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.18, now + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(now + i * 0.12);
      o.stop(now + i * 0.12 + 0.4);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {}
}

/** Turns a stored link into a route for the current workspace level. */
export function routeFor(level: string, link: string | null | undefined) {
  if (!link) return null;
  const base = level === "console" ? "/console" : level === "super" ? "/super" : level === "manager" ? "/manager" : "/exec";
  if (link.startsWith("/console")) return level === "console" ? link : null;
  const stripped = link.replace(/^\/(super|manager|exec)(?=\/)/, "");
  return `${base}${stripped}`;
}
