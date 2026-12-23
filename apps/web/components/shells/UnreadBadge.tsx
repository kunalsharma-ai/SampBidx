"use client";
import { useHubAccess } from "@/components/features/hub/shared";
import { UnreadCount } from "@/components/features/hub/UnreadCount";
import { useRealtime } from "@/lib/realtime";
import { cx } from "@/lib/format";

/** Onboarding submissions nobody has opened yet. Refreshes with every notification, and once a minute. */
export function UnreadBadge({ collapsed }: { collapsed: boolean }) {
  const { data, mutate } = useHubAccess();
  useRealtime("notification", () => void mutate());
  if (!data?.unread) return null;
  return <span className={cx("z-10", collapsed ? "absolute end-1 top-0" : "relative")}><UnreadCount n={data.unread} /></span>;
}
