"use client";
import { useT } from "@/lib/i18n";
import type { Me } from "@/lib/types";

/** Under the menu: who the person is here and what they look after. */
export function ScopeLine({ me }: { me: Me }) {
  const t = useT();
  const where = me.level === "super" || (me.level === "admin" && me.manageScope === "ORG") ? t("scope.org") : me.team ? null : t("scope.noTeam");
  return <div className="text-xs"><div className="truncate font-semibold text-(--text)" data-no-translate>{me.name}</div><div className="truncate muted">{where ?? <span data-no-translate>{me.team!.name}</span>}</div></div>;
}
