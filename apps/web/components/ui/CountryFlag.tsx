"use client";
import { useState } from "react";
import { Globe } from "lucide-react";
import { COUNTRY_GROUPS, countryByCode } from "@sampbidx/core";
import { cx } from "@/lib/format";

const BOX = "inline-block h-3.5 w-[21px] shrink-0";
/**
 * The flag of a country, always 21 by 14 pixels. The one part to use wherever a country is named. The flags are pictures,
 * because Windows has no flags in its fonts. The name stands beside it, so screen readers skip it. Without a flag: a globe.
 */
export function CountryFlag({ code, className }: { code: string; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null); const c = code.toUpperCase();
  if ((c !== "EU" && !countryByCode(c)) || broken === c) return <Globe aria-hidden className={cx(BOX, "muted", className)} />;
  return /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/flags/${c.toLowerCase()}.svg`} alt="" width={21} height={14} loading="lazy" onError={() => setBroken(c)} className={cx(BOX, "rounded-[2px] object-cover ring-1 ring-black/10", className)} />;
}

const SHOWN = 3;
/** A region of `COUNTRY_GROUPS`: its own flag where it has one, otherwise the first members on top of each other and the number of the others. */
export function RegionFlags({ region }: { region: string }) {
  const codes = COUNTRY_GROUPS[region] ?? []; const more = codes.length - SHOWN;
  return (
    <span aria-hidden className="inline-flex w-[4.25rem] shrink-0 items-center" data-no-translate>
      {region === "EU" ? <CountryFlag code="EU" /> : codes.slice(0, SHOWN).map((c, i) => <CountryFlag key={c} code={c} className={cx("relative shadow-[0_0_0_1.5px_var(--surface-solid)]", i > 0 && "-ms-2.5")} />)}
      {region !== "EU" && more > 0 && <span className="ms-1 text-[0.68rem] font-semibold tabular-nums muted"><bdi dir="ltr">+{more}</bdi></span>}
    </span>
  );
}
