"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Globe2, RefreshCw, X } from "lucide-react";
import { LOGO_STATES, type LogoState } from "@sampbidx/core";
import { Badge, Button, errorText, useToast } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { post } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { refreshLogos } from "./Mark";

export interface LogoInfo { logoUrl: string | null; state: LogoState; automatic: boolean; website: string | null; site: string | null; siteFrom: "WEBSITE" | "EMAIL" | "NAME" | null; note: string | null; checkedAt: string | null; nextAt: string | null; looking: boolean }
export const hostOf = (u: string | null) => { try { return new URL(u ?? "").hostname.replace(/^www\./, ""); } catch { return u ?? ""; } };

/** Where the logo of one company comes from, and "Fetch again". `shown` is the logo on the page; `onChange` is called when another one arrived. */
export function LogoStatus({ id, shown, canEdit, onChange }: { id: string; shown?: string | null; canEdit: boolean; onChange: (url: string) => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(""); const [since, setSince] = useState(0); const tell = useRef(onChange);
  // Asks every two seconds while the website is read, for a minute at most
  const { data: d, mutate } = useApi<LogoInfo>(`/companies/${id}/logo`, { dedupingInterval: 500, refreshInterval: (x) => (x?.looking && Date.now() - since < 60_000 ? 2000 : 0) });
  useEffect(() => { tell.current = onChange; }); const looking = !!d?.looking; const url = d?.logoUrl ?? "";
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (looking) setSince(Date.now()); }, [looking, id]);
  useEffect(() => { if (d && !looking && url && url !== (shown ?? "")) { tell.current(url); refreshLogos(); } }, [d, looking, url, shown]);
  // Uploading or removing happens beside this line
  useEffect(() => { void mutate(); refreshLogos(); }, [shown, mutate]);
  if (!d) return null;
  const go = async (key: string, path: string, body: object) => { setBusy(key); try { await mutate(await post<LogoInfo>(`/companies/${id}/logo/${path}`, body), { revalidate: false }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  const s = LOGO_STATES[looking ? "WAITING" : d.state];
  return (
    <div className="mt-2 space-y-2 text-xs" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2"><Badge tone={s.tone}>{looking && <RefreshCw className="size-3 animate-spin" />}<span>{s.label}</span></Badge>{!!d.site && d.state !== "SUGGESTED" && d.state !== "UPLOADED" && d.state !== "REMOVED" && <span className="inline-flex items-center gap-1 muted"><Globe2 className="size-3" /><span data-no-translate>{hostOf(d.site)}</span></span>}
        {canEdit && !looking && d.state !== "UPLOADED" && d.state !== "SUGGESTED" && <Button size="sm" variant="ghost" loading={busy === "f"} icon={<RefreshCw className="size-3.5" />} onClick={() => go("f", "fetch", {})}>{d.logoUrl ? "Fetch again" : "Fetch from the website"}</Button>}</div>
      {!looking && d.state !== "FOUND" && <p className="muted"><span>{s.text}</span>{d.note && d.state === "FAILED" && <> <span>{d.note}</span>.</>}{d.nextAt && <> <span>Next try:</span> <span className="tabular-nums">{fmtDateTime(d.nextAt)}</span></>}</p>}
      {!looking && d.state === "SUGGESTED" && d.site && <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2"><a href={d.site} target="_blank" rel="noreferrer noopener" className="font-semibold text-(--accent) hover:underline" data-no-translate>{hostOf(d.site)}</a>{canEdit && <><Button size="sm" loading={busy === "y"} icon={<Check className="size-3.5" />} onClick={() => go("y", "site", { website: d.site })}>Yes, this is their website</Button><Button size="sm" variant="ghost" loading={busy === "n"} icon={<X className="size-3.5" />} onClick={() => go("n", "site", { website: null })}>No</Button></>}</div>}
    </div>
  );
}
