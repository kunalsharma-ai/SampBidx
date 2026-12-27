"use client";
import { useState, type CSSProperties, type SyntheticEvent } from "react";
import { mutate } from "swr";
import { useApi, useMe } from "@/lib/hooks";
import { featureOn } from "@/lib/controls";
import { cx } from "@/lib/format";
import { Initials } from "@/components/ui/Avatar";

const MAP = "/logos/map";
interface Logos { of: Record<string, string>; /** By name in lower case, for records that carry only the name */ names: Record<string, string> }
/** Logos of all companies, loaded once for the whole application and refreshed now and then, because new ones arrive in the background. */
export const useLogos = () => { const { data: me } = useMe(); return useApi<Logos>(featureOn(me, "company_logos") ? MAP : null, { dedupingInterval: 30_000, refreshInterval: 60_000 }); };
export const refreshLogos = () => void mutate(MAP);

/** Many logos are a wide word. They get a wider tile of the same height, so they can still be read. `size` leaves the height as it is. */
export function useWide(max = 2.2) {
  const [ratio, setRatio] = useState(1); const read = (i: HTMLImageElement | null) => { if (i?.complete && i.naturalHeight) setRatio(Math.min(max, Math.max(1, i.naturalWidth / i.naturalHeight))); };
  return { ref: read, onLoad: (e: SyntheticEvent<HTMLImageElement>) => read(e.currentTarget), style: (ratio > 1.25 ? { width: "auto", aspectRatio: String(ratio) } : {}) as CSSProperties };
}

/** The logo of a company beside its name, or its initials while there is none. */
export function CompanyMark({ id, name, logo, className, only }: { id?: string | null; name: string; /** Address that came with the record */ logo?: string | null; className?: string; /** Nothing instead of initials */ only?: boolean }) {
  const { data } = useLogos(); const src = logo || (id ? data?.of[id] : data?.names[name.trim().toLowerCase()]); const [broken, setBroken] = useState<string | null>(null); const wide = useWide();
  if (!src || broken === src) return only ? null : <Initials square name={name} className={className} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <span className={cx("inline-grid size-7 shrink-0 place-items-center overflow-hidden rounded-lg bg-white p-0.5 align-middle ring-1 ring-black/10", className)} style={wide.style}><img ref={wide.ref} onLoad={wide.onLoad} src={src} alt="" loading="lazy" decoding="async" className="max-h-full max-w-full object-contain" onError={() => setBroken(src)} /></span>;
}
/** Logo and name in one line, for tables and headings. */
export const CompanyName = ({ id, name, className, mark }: { id?: string | null; name: string; className?: string; mark?: string }) => <span className={cx("inline-flex min-w-0 max-w-full items-center gap-2 align-middle", className)}><CompanyMark id={id} name={name} className={mark} /><span className="min-w-0 break-words" data-no-translate>{name}</span></span>;
