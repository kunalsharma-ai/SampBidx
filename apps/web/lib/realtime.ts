"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";

type Handler = (data: unknown) => void;
const handlers = new Map<string, Set<Handler>>();
/** Types the present connection listens to. */
const heard = new Set<string>();
let source: EventSource | null = null;
let users = 0;

/** The server sends something at least every 25 seconds. Silence for this long means that the connection is dead. */
const SILENCE_MS = 65_000;
export interface Connection { live: boolean; /** When it was lost or opened */ since: number }
const START: Connection = { live: false, since: 0 };
let state: Connection = START;
let lastSign = 0, tries = 0;
let retry: ReturnType<typeof setTimeout> | null = null, watch: ReturnType<typeof setInterval> | null = null;
const watchers = new Set<() => void>();

function setLive(live: boolean) {
  if (state.live === live && state.since) return;
  state = { live, since: Date.now() };
  watchers.forEach((w) => w());
}

function listen(type: string) {
  if (!source || heard.has(type)) return;
  heard.add(type);
  source.addEventListener(type, (e) => {
    lastSign = Date.now();
    let data: unknown = null;
    try { data = JSON.parse((e as MessageEvent).data); } catch {}
    handlers.get(type)?.forEach((h) => h(data));
  });
}

function close() {
  source?.close(); source = null; heard.clear();
  if (retry) { clearTimeout(retry); retry = null; }
}
function again() {
  close(); setLive(false);
  if (users <= 0) return;
  // 1, 2, 4 … 30 seconds, never everyone at the same moment.
  retry = setTimeout(open, Math.min(30_000, 1000 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
}

function open() {
  if (source || typeof window === "undefined") return;
  if (retry) { clearTimeout(retry); retry = null; }
  lastSign = Date.now();
  const s = (source = new EventSource("/api/events", { withCredentials: true }));
  s.onopen = () => { lastSign = Date.now(); tries = 0; setLive(true); };
  s.onerror = () => { if (s !== source) return; if (s.readyState === EventSource.CLOSED) again(); else setLive(false); };
  for (const type of ["ping", ...handlers.keys()]) listen(type);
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
    if (!retry) open();
    listen(type);
    watch ??= setInterval(() => { if (source && Date.now() - lastSign > SILENCE_MS) again(); }, 10_000);
    return () => {
      handlers.get(type)!.delete(h);
      users--;
      if (users <= 0) { close(); if (watch) { clearInterval(watch); watch = null; } state = START; tries = 0; }
    };
  }, [type]);
}

/** Whether live updates are arriving at this moment. */
export function useConnection(): Connection {
  return useSyncExternalStore((f) => { watchers.add(f); return () => watchers.delete(f); }, () => state, () => START);
}
/** Runs when the connection is back after a break: whatever happened in between was missed. */
export function useReconnect(run: () => void) {
  const c = useConnection(); const was = useRef(false); const ref = useRef(run); ref.current = run;
  useEffect(() => { if (c.live && was.current) ref.current(); if (c.live) was.current = true; }, [c]);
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
