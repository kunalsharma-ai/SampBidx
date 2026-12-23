"use client";
export function UnreadCount({ n }: { n: number }) {
  return <span data-unread aria-label="Unread" className="grid h-5 min-w-5 place-items-center rounded-full bg-(--bad) px-1.5 text-[0.68rem] font-bold leading-none text-white tabular-nums">{n > 99 ? "99+" : n}</span>;
}
