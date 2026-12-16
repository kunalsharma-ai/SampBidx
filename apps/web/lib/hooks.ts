"use client";
import useSWR, { SWRConfiguration } from "swr";
import { fetcher } from "./api";
import type { Me } from "./types";

export function useApi<T>(path: string | null, cfg?: SWRConfiguration) {
  return useSWR<T>(path, fetcher as (p: string) => Promise<T>, { revalidateOnFocus: false, dedupingInterval: 4000, keepPreviousData: true, ...cfg });
}

export function useMe() {
  return useApi<Me>("/auth/me", { shouldRetryOnError: false });
}

export function canUse(me: Me | undefined, feature: string, level: "view" | "edit" | "full" = "view") {
  if (!me) return false;
  const a = me.access?.[feature];
  if (!a) return false;
  const order = ["none", "view", "edit", "full"];
  return order.indexOf(a.level) >= order.indexOf(level);
}
