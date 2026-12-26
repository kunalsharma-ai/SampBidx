"use client";
import { useCallback } from "react";
import { useSWRConfig } from "swr";

/** Archiving, restoring and deleting change many lists and pages at once. All of them are read again the next time they are shown. */
export function useRefresh() {
  const { mutate } = useSWRConfig();
  return useCallback(() => { void mutate(() => true); }, [mutate]);
}
