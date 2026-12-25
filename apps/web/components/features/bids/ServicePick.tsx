"use client";
import { fitsStudyType, knownFormat, type BidPart } from "@sampbidx/core";
import { Picker, opts } from "../ops/bits";
import { useMaster } from "../MasterPick";

/** Services and methodologies of Master Data that belong to one study type, with "Add new". */
export function useServices(part: BidPart) {
  const m = useMaster(); const own = m.values("methodologies").filter((x) => fitsStudyType(x, part));
  // Services are also sold as products, such as translation; the same thing is offered once.
  const more = part === "other" ? m.values("products").filter((x) => knownFormat(x) && fitsStudyType(x, part) && !own.some((y) => y.toLowerCase() === x.toLowerCase())) : [];
  return { values: [...own, ...more], add: (t: string) => m.add("methodologies", t) };
}
export function ServicePick({ part, value, onChange, label = "Service / methodology", ...p }: { part: BidPart; value: string; onChange: (v: string) => void; label?: string; disabled?: boolean; small?: boolean; placeholder?: string }) {
  const s = useServices(part);
  return <Picker {...p} label={label} options={opts(s.values)} value={value ? [value] : []} onChange={(v) => onChange(v[0] ?? "")} onAdd={s.add} />;
}
