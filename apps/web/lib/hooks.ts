"use client";
import { allowsAction, grantedActions, type AccessAction } from "@sampbidx/core";
import useSWR, { SWRConfiguration } from "swr";
import { fetcher } from "./api";
import type { Me } from "./types";

export function useApi<T>(path: string | null, cfg?: SWRConfiguration) {
  return useSWR<T>(path, fetcher as (p: string) => Promise<T>, { revalidateOnFocus: false, dedupingInterval: 4000, keepPreviousData: true, ...cfg });
}

export function useMe() {
  // "Not signed in" is an answer. A short interruption is not, so it is asked again instead of leaving the page empty.
  return useApi<Me>("/auth/me", { shouldRetryOnError: (e: { status?: number }) => ![401, 402, 403].includes(e?.status ?? 0), errorRetryInterval: 1500, errorRetryCount: 6 });
}

export function canUse(me: Me | undefined, feature: string, level: "view" | "edit" | "full" = "view") {
  if (!me) return false;
  const a = me.access?.[feature];
  if (!a) return false;
  const order = ["none", "view", "edit", "full"];
  return order.indexOf(a.level) >= order.indexOf(level);
}

/** One single action of a feature, such as "export" of bids. The server checks the same on every request. */
export function canDo(me: Me | undefined, feature: string, action: AccessAction) {
  const a = me?.access?.[feature];
  return !!a && a.state === "active" && allowsAction(a, action) && grantedActions(feature, a).includes(action);
}
