"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_CALC_SETTINGS, EMPTY_PAD, padAnswer, padPress, type CalcCarry, type CalcSettings, type CalcTool, type CalcPad } from "@sampbidx/core";
import { del, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";

export type View = "closed" | "open" | "min";
export type Tab = "calc" | "tools" | "history";
export interface Entry { id: string; tool: string; expression: string; result: string; full: string; createdAt: string; /** only on this page */ local?: boolean }
export interface Spot { x: number; y: number }
interface Draft { view: View; pad: CalcPad; tab: Tab; tool: CalcTool; modes: Partial<Record<CalcTool, string>>; inputs: Record<string, string>; codes: [string, string] }
const FIRST: Draft = { view: "closed", pad: EMPTY_PAD, tab: "calc", tool: "percent", modes: {}, inputs: {}, codes: ["USD", "INR"] };

const DRAFT = "sbx-qc-draft-";
const read = <T,>(s: Storage, key: string): Partial<T> => { try { return JSON.parse(s.getItem(key) ?? "{}") ?? {}; } catch { return {}; } };
const write = (s: Storage, key: string, v: unknown) => { try { s.setItem(key, JSON.stringify(v)); } catch { /* private window or full: it simply is not remembered */ } };

/**
 * Three places hold what the calculator knows:
 *  - the server: settings and history, for this person only;
 *  - this browser tab: the unfinished calculation, so that a reload does not lose it. Another person signing in here does not get it;
 *  - this device: where the calculator stands on the screen.
 */
export function useCalculator(userId: string) {
  const [d, setD] = useState<Draft>(() => {
    if (typeof window === "undefined") return FIRST;
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(DRAFT) && k !== DRAFT + userId) sessionStorage.removeItem(k);
    const r = read<Draft>(sessionStorage, DRAFT + userId);
    return { ...FIRST, ...r, pad: { ...EMPTY_PAD, ...r.pad } };
  });
  useEffect(() => { write(sessionStorage, DRAFT + userId, d); }, [d, userId]);
  const change = useCallback((x: Partial<Draft>) => setD((s) => ({ ...s, ...x })), []);
  const setView = useCallback((view: View) => change({ view }), [change]);
  const setPad = useCallback((f: (p: CalcPad) => CalcPad) => setD((s) => ({ ...s, pad: f(s.pad) })), []);

  const { data, mutate } = useApi<{ settings: CalcSettings; history: Entry[] }>("/calculator", { shouldRetryOnError: false, revalidateOnReconnect: false });
  const settings = data?.settings ?? DEFAULT_CALC_SETTINGS;
  // Calculations the server does not keep: the history is off, or it could not be reached
  const [local, setLocal] = useState<Entry[]>([]);
  const history = useMemo(() => [...local, ...(data?.history ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100), [local, data]);

  const save = useCallback(async (next: CalcSettings) => {
    const saved = await put<CalcSettings>("/calculator/settings", next);
    await mutate((x) => ({ settings: saved, history: saved.keepHistory ? x?.history ?? [] : [] }), { revalidate: false });
    if (!saved.keepHistory) setLocal([]);
  }, [mutate]);

  const add = useCallback(async (tool: string, expression: string, c: CalcCarry) => {
    const top = history[0];
    if (top && top.tool === tool && top.expression === expression && top.result === c.text) return;
    const e: Entry = { id: newId(), tool, expression: expression.slice(0, 600), result: c.text, full: c.full, createdAt: new Date().toISOString() };
    const only = () => setLocal((l) => [{ ...e, local: true }, ...l]);
    if (!settings.keepHistory) return only();
    void mutate((x) => ({ settings: x?.settings ?? settings, history: [e, ...(x?.history ?? [])].slice(0, 100) }), { revalidate: false });
    try { await post("/calculator/history", { id: e.id, tool, expression: e.expression, result: e.result, full: e.full }); } catch {
      void mutate((x) => x && { ...x, history: x.history.filter((h) => h.id !== e.id) }, { revalidate: false });
      only();
    }
  }, [history, settings, mutate]);

  const remove = useCallback(async (e: Entry) => {
    if (e.local) return setLocal((l) => l.filter((x) => x.id !== e.id));
    await del(`/calculator/history/${e.id}`);
    await mutate((x) => x && { ...x, history: x.history.filter((h) => h.id !== e.id) }, { revalidate: false });
  }, [mutate]);
  const clear = useCallback(async () => {
    if (data?.history.length) await del("/calculator/history");
    setLocal([]);
    await mutate((x) => x && { ...x, history: [] }, { revalidate: false });
  }, [mutate, data]);

  /** One key of the calculator. A finished calculation goes into the history. */
  const press = (key: string) => {
    const next = padPress(d.pad, key, settings.decimals);
    setPad((p) => (p === d.pad ? next : padPress(p, key, settings.decimals)));
    // A number alone is not a calculation
    if (key === "=" && next.done && !d.pad.done && next.last && !/^−?[\d.,]*$/.test(next.before)) void add("calc", next.before, next.last);
  };

  return { ...d, change, setView, setPad, press, settings, save, history, add, remove, clear, answer: padAnswer(d.pad), userId };
}
export type Calc = ReturnType<typeof useCalculator>;

/** crypto.randomUUID only exists on secure pages. */
export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

type Spots = Partial<Record<"panel" | "bubble" | "notes", Spot>>;
/** Where the calculator, its small icon and Quick Notes stand on this device. */
export function useSpots(userId: string) {
  const key = `sbx-qc-place-${userId}`;
  const [spots, set] = useState<Spots>(() => read(localStorage, key));
  const setSpot = useCallback((which: keyof Spots, s: Spot | undefined) => set(() => {
    const next = { ...read<Spots>(localStorage, key), [which]: s };
    write(localStorage, key, next);
    return next;
  }), [key]);
  return [spots, setSpot] as const;
}
