"use client";
import { useApi, useMe } from "./hooks";

export interface ConnectStatus { state: "OFF" | "PENDING" | "READY" | "FAILED" | "MANUAL"; account: "NONE" | "PENDING" | "READY" | "FAILED"; message: string | null; /** The organisation has it, even when this person is switched off */ given: boolean }

/** SampConnect for the person who is signed in. `on` while it can be opened. */
export function useConnect() {
  const { data: me } = useMe();
  const { data, mutate } = useApi<ConnectStatus>(me && me.level !== "console" ? "/sampconnect/chat/status" : null, {
    shouldRetryOnError: false, revalidateOnFocus: true, focusThrottleInterval: 60_000, refreshInterval: (s) => (s?.state === "PENDING" ? 20_000 : 5 * 60_000),
  });
  return { status: data, on: !!data && data.state !== "OFF", reload: mutate };
}

const EVENT = "sbx:connect";
export interface ConnectTarget { withUserId?: string; /** The chat of the organisation with the SampBidx team */ support?: boolean }

/** Opens the SampConnect panel from anywhere in the application, on the chat with one person or with the SampBidx team when given. */
export const openConnect = (target: ConnectTarget = {}) => window.dispatchEvent(new CustomEvent<ConnectTarget>(EVENT, { detail: target }));
export function onOpenConnect(f: (t: ConnectTarget) => void) {
  const h = (e: Event) => f((e as CustomEvent<ConnectTarget>).detail ?? {});
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

export type ConnectMessage =
  | { type: "ready" } | { type: "unread"; count: number } | { type: "conversation"; id: string | null } | { type: "notify"; id: string; title: string; body: string; kind: "message" | "call" };

/** Reads one message of the SampConnect frame. Anything that is not exactly as agreed is ignored. */
export function readConnectMessage(data: unknown): ConnectMessage | null {
  if (!data || typeof data !== "object") return null;
  const m = data as Record<string, unknown>;
  if (m.type === "sampconnect:ready") return { type: "ready" };
  if (m.type === "sampconnect:unread") return Number.isInteger(m.count) && (m.count as number) >= 0 ? { type: "unread", count: Math.min(m.count as number, 100_000) } : null;
  if (m.type === "sampconnect:conversation") return m.id === null || (typeof m.id === "string" && !!m.id && m.id.length <= 200) ? { type: "conversation", id: m.id } : null;
  if (m.type === "sampconnect:notify") {
    if (typeof m.id !== "string" || !m.id || m.id.length > 200 || typeof m.title !== "string") return null;
    return { type: "notify", id: m.id, title: m.title.slice(0, 120), body: typeof m.body === "string" ? m.body.slice(0, 300) : "", kind: m.kind === "call" ? "call" : "message" };
  }
  return null;
}
