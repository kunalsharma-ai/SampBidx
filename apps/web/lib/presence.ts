"use client";
import { useEffect, useMemo, useRef } from "react";
import { mutate as mutateAll, useSWRConfig } from "swr";
import { BEAT_SECONDS, type PresenceStatus, type StatusAudience } from "@sampbidx/core";
import { ApiError, portalHere, post } from "./api";
import { useApi } from "./hooks";
import { useRealtime, useReconnect } from "./realtime";
import type { Me } from "./types";

export interface MyPresence { status: PresenceStatus; manual: PresenceStatus | null; until: string | null; mood: string | null; message: string | null; audience: StatusAudience; audienceIds: string[]; since: string }
export interface Face { id: string; name: string; photo: string | null; status?: PresenceStatus }
export const pictureUrl = (id: string) => `/api/profile/picture/${id}`;

export const FACES = "/profile/faces", MINE = "/presence/me", BOARD = "/team-status", PERSON = "/profile/people/", CONSOLE_BOARD = "/console/team-status";

/** Names, pictures and status of the people this person may see. One copy for all lists of a page. */
export function useFaces(on = true) {
  const { data } = useApi<{ profiles: boolean; people: Face[] }>(on ? FACES : null, { dedupingInterval: 60_000, revalidateIfStale: false });
  const byId = useMemo(() => new Map(data?.people.map((p) => [p.id, p])), [data]);
  /** For lists that only know the name: the person, unless two people share it. */
  const byName = useMemo(() => { const m = new Map<string, Face | null>(); for (const p of data?.people ?? []) m.set(p.name, m.has(p.name) ? null : p); return m; }, [data]);
  return { byId, byName, people: data?.people ?? [], profiles: !!data?.profiles };
}
export const useMyPresence = () => useApi<MyPresence>(MINE);

const ACTIVE = "sbx-active", LOCK = "sbx-presence";
/** The last time the person did something in any window of this browser. */
let mineAt = 0;
const activeAt = () => { let shared = 0; try { shared = Number(localStorage.getItem(ACTIVE)) || 0; } catch { /* private window */ } return Math.max(mineAt, shared > Date.now() ? 0 : shared); };

/**
 * Tells the server that this browser is open, and since when nobody touched it. One window per browser does it for all
 * of them; when it closes the next one takes over. The server decides about Online, Away and Offline.
 */
export function useHeartbeat(me: Me | undefined) {
  const id = me && me.stage === "FULL" ? me.id : null;
  const { mutate } = useSWRConfig();
  useEffect(() => {
    if (!id) return;
    // Console and application can be signed in side by side, as two people. Each reports for itself.
    const portal = portalHere();
    let leader = false, ended = false, awayAfter = 600_000, lastBeat = 0, saved = 0;
    let release: (() => void) | undefined;
    const beat = async () => {
      if (ended) return; lastBeat = Date.now();
      try {
        const r = await post<MyPresence & { awayMinutes: number }>("/presence/beat", { idle: Math.max(0, Math.round((Date.now() - activeAt()) / 1000)) });
        awayAfter = r.awayMinutes * 60_000;
        if (!ended) void mutate(MINE, r, { revalidate: false });
      } catch (e) { if (e instanceof ApiError && e.status === 401) ended = true; }
    };
    const active = () => {
      const now = Date.now(), before = activeAt(); mineAt = now;
      if (now - saved > 5000) { saved = now; try { localStorage.setItem(ACTIVE, String(now)); } catch { /* private window */ } }
      // Back after a break: colleagues should not wait for the next regular beat.
      if (now - before >= awayAfter - 1000) void beat();
    };
    const lead = () => { leader = true; void beat(); };
    const back = () => { if (document.visibilityState === "visible") { active(); if (leader && Date.now() - lastBeat > 15_000) void beat(); } };
    const leave = () => { if (leader && !ended) void fetch("/api/presence/leave", { method: "POST", keepalive: true, headers: { "content-type": "application/json", "x-sbx-csrf": "1", "x-sbx-portal": portal }, body: "{}" }).catch(() => undefined); };
    const shown = (e: PageTransitionEvent) => { if (e.persisted && leader) void beat(); };
    const online = () => { if (leader) void beat(); };

    active();
    const abort = new AbortController();
    if (navigator.locks) navigator.locks.request(`${LOCK}-${portal}`, { signal: abort.signal }, () => { if (ended) return; lead(); return new Promise<void>((r) => { release = r; }); }).catch(() => undefined);
    else lead();
    const timer = setInterval(() => { if (leader) void beat(); }, BEAT_SECONDS * 1000);
    const signs = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const; let last = 0;
    const sign = () => { if (Date.now() - last > 1000) { last = Date.now(); active(); } };
    signs.forEach((s) => window.addEventListener(s, sign, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", back); window.addEventListener("focus", back); window.addEventListener("pagehide", leave); window.addEventListener("pageshow", shown); window.addEventListener("online", online);
    return () => {
      ended = true; abort.abort(); release?.(); clearInterval(timer);
      signs.forEach((s) => window.removeEventListener(s, sign, { capture: true }));
      document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); window.removeEventListener("pagehide", leave); window.removeEventListener("pageshow", shown); window.removeEventListener("online", online);
    };
  }, [id, mutate]);
}

type Listed = { people: { id: string; status?: PresenceStatus; since?: string | null }[] };
/** Keeps every list of people on the page current: one status at a time, or by asking again. */
export function usePresenceSync(on: boolean) {
  const { cache } = useSWRConfig();
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lists = [FACES, BOARD, CONSOLE_BOARD];
  const refetch = () => { lists.forEach((k) => void mutateAll(k)); void mutateAll((k) => typeof k === "string" && k.startsWith(PERSON)); };
  // Many people may hear of a change at the same moment, so everyone asks at a slightly different one.
  const soon = () => { wait.current ??= setTimeout(() => { wait.current = null; refetch(); }, 300 + Math.random() * 1500); };
  useEffect(() => () => { if (wait.current) clearTimeout(wait.current); }, []);
  useRealtime("presence", (d) => {
    if (!on) return;
    const e = d as { refresh?: boolean; id?: string; status?: PresenceStatus; since?: string } | null;
    if (!e?.id) { soon(); return; }
    void mutateAll(`${PERSON}${e.id}`);
    for (const k of lists) {
      const now = cache.get(k) as { data?: Listed; isValidating?: boolean } | undefined;
      // Writing into a list while it loads would make SWR drop the answer, so that one is asked for again.
      if (now?.isValidating || (now?.data && !now.data.people.some((p) => p.id === e.id))) { soon(); continue; }
      if (now?.data) void mutateAll(k, { ...now.data, people: now.data.people.map((p) => (p.id === e.id && p.status !== undefined ? { ...p, status: e.status, since: e.since } : p)) }, { revalidate: false });
    }
  });
  useRealtime("presence.me", () => { void mutateAll(MINE); });
  useReconnect(() => { refetch(); void mutateAll(MINE); });
}
