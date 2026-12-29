import { type ReactNode } from "react";
import { cx } from "@/lib/format";

/**
 * The buttons that save, send or go on, as the last thing on a page. It lies in the page after the content and never floats
 * over it: people see it when they get to the end. Windows have their own footer (`Modal`).
 */
export function ActionBar({ className, children, ...rest }: { className?: string; children: ReactNode; role?: string; "aria-label"?: string }) {
  return <div {...rest} data-action-bar className={cx("card flex flex-wrap items-center justify-end gap-3 bg-(--surface-solid)! px-4 py-3 md:px-5", className)}>{children}</div>;
}
