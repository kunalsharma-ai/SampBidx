"use client";
import { useEffect, useState } from "react";
import { SITE_SETTINGS, SITE_THEMES, type SiteData, type SiteProblem, type SiteSettingGroup } from "@sampbidx/core";
import { Badge, Button, Select, Skeleton, errorText, useToast } from "@/components/ui";
import { ApiError, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { SiteForm } from "./Fields";
import { SITE_API, type Options } from "./types";

type All = Record<string, SiteData>;
const cost = (p: Options["plans"][number]) => (p.price === 0 ? "Free" : `${p.price} ${p.currency}, ${p.cycle.toLowerCase()}`);

/** Which plans the public sees. Everything else about a plan is changed in Plans and Pricing. */
function Plans({ data, set, plans }: { data: SiteData; set: (d: SiteData) => void; plans: Options["plans"] }) {
  const on = (Array.isArray(data.plans) ? data.plans : []) as string[];
  return (
    <div className="mb-5 space-y-4 rounded-2xl border p-4">
      <div><h3 className="font-bold">Plans on the website</h3><p className="text-sm muted">Choose which plans the public may see. Until you choose one, only the plan of new accounts is shown.</p></div>
      <ul className="space-y-2">{plans.map((p) => { const yes = on.includes(p.id); return <li key={p.id}><label className={cx("flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm", yes && "border-(--accent) bg-(--accent)/8")}><input type="checkbox" className="size-4 accent-(--accent)" checked={yes} onChange={() => set({ ...data, plans: yes ? on.filter((x) => x !== p.id) : [...on, p.id], ...(yes && data.highlight === p.id ? { highlight: "" } : {}) })} /><b className="flex-1" data-no-translate>{p.name}</b>{p.signup && <Badge tone="info">New accounts get this plan</Badge>}<span className="muted">{cost(p)}</span></label></li>; })}</ul>
      {!plans.length && <p className="text-sm muted">There are no active plans.</p>}
      <label className="block max-w-sm text-sm font-semibold">Recommended plan<span className="mt-1.5 block font-normal"><Select value={String(data.highlight ?? "")} onChange={(e) => set({ ...data, highlight: e.target.value })}><option value="">None</option>{plans.filter((p) => on.includes(p.id) || (p.signup && data.showFree === true)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></span></label>
    </div>
  );
}
function Themes({ data, set }: { data: SiteData; set: (d: SiteData) => void }) {
  return <div className="mb-5 grid grid-cols-[repeat(auto-fill,minmax(min(100%,6.75rem),1fr))] gap-3" role="group" aria-label="Colour theme at first">{SITE_THEMES.map((t) => <button key={t.key} type="button" aria-pressed={data.theme === t.key} onClick={() => set({ ...data, theme: t.key })} className={cx("overflow-hidden rounded-xl border text-left text-xs font-semibold transition hover:-translate-y-0.5", data.theme === t.key && "border-(--accent) ring-2 ring-(--accent)/50")}><span aria-hidden className="flex h-16 flex-col justify-between p-2.5" style={{ background: t.ground }}><span className="block h-2 w-3/4 rounded-full" style={{ background: t.ink }} /><span className="flex items-end gap-1.5"><span className="block h-4 w-9 rounded" style={{ background: t.btn }} /><span className="block h-4 w-4 rounded" style={{ background: t.c[1] }} /><span className="ms-auto block h-6 w-8 rounded border" style={{ background: t.card, borderColor: t.line }} /></span></span><span className="block p-2.5">{t.name}</span></button>)}</div>;
}

function Group({ g, saved, onSaved, options }: { g: SiteSettingGroup; saved: SiteData; onSaved: (a: All) => void; options?: Options }) {
  const [d, setD] = useState<SiteData>(saved), [bad, setBad] = useState<SiteProblem[]>([]), [busy, setBusy] = useState(false), toast = useToast();
  const dirty = JSON.stringify(d) !== JSON.stringify(saved);
  useEffect(() => { if (!dirty) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f); }, [dirty]);
  const save = async () => {
    setBusy(true); setBad([]);
    try { onSaved(await put<All>(`${SITE_API}/settings/${g.key}`, d)); toast({ tone: "ok", text: "Saved. The website uses it within seconds." }); }
    catch (e) { const p = e instanceof ApiError ? e.fields : []; setBad(p); toast({ tone: "bad", text: p.length > 0 ? "Some fields need your attention. They are marked in red." : errorText(e) }); } finally { setBusy(false); }
  };
  const fields = g.fields.filter((f) => !(g.key === "pricing" && ["plans", "highlight"].includes(f.key)) && !(g.key === "look" && f.key === "theme"));
  return (
    <section className="card min-w-0 p-5 sm:p-6">
      <h2 className="text-lg font-extrabold">{g.name}</h2><p className="mb-5 text-sm muted">{g.text}</p>
      {g.key === "pricing" && <Plans data={d} set={setD} plans={options?.plans ?? []} />}
      {g.key === "look" && <Themes data={d} set={setD} />}
      <SiteForm fields={fields} data={d} onChange={setD} problems={bad} options={options} />
      <div className="mt-6 flex flex-wrap items-center gap-3 border-t pt-4"><Button loading={busy} disabled={!dirty} onClick={save}>Save</Button>{dirty && <><Button variant="ghost" onClick={() => { setD(saved); setBad([]); }}>Cancel</Button><span className="text-sm text-(--warn)">Not saved yet</span></>}</div>
    </section>
  );
}

export function SiteSettings({ part, onPart, refresh }: { part: string; onPart: (p: string) => void; refresh: () => void }) {
  const { data, mutate } = useApi<All>(`${SITE_API}/settings`), { data: options } = useApi<Options>(`${SITE_API}/options`), g = SITE_SETTINGS.find((x) => x.key === part) ?? SITE_SETTINGS[0];
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="lg:hidden"><Select aria-label="Settings" value={g.key} onChange={(e) => onPart(e.target.value)}>{SITE_SETTINGS.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</Select></div>
      <nav aria-label="Settings" className="card sticky top-20 hidden p-3 lg:block">{SITE_SETTINGS.map((x) => <button key={x.key} type="button" aria-current={x.key === g.key ? "page" : undefined} onClick={() => onPart(x.key)} className={cx("block w-full rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-(--surface-2)", x.key === g.key && "bg-(--accent)/14 font-bold")}>{x.name}</button>)}</nav>
      {!data ? <Skeleton className="h-96" /> : <Group key={g.key + JSON.stringify(data[g.key]).length} g={g} saved={data[g.key]} options={options} onSaved={(a) => { void mutate(a, false); refresh(); }} />}
    </div>
  );
}
