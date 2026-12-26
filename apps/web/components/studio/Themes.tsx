"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, Eye, Pencil, RotateCcw, Save, Trash2, Undo2, Users } from "lucide-react";
import { APP_THEMES, SIGNATURE, THEME_CHOICES, THEME_FONTS, type ThemeSpec } from "@sampbidx/core";
import { Badge, Button, Field, Modal, PageHeader, Select, Skeleton, Toggle, errorText, useToast } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { startLookPreview, useLookPreview, type Look } from "@/lib/look";
import { timeAgo } from "@/lib/format";
import { Chips, IconButton, STUDIO } from "./shared";
import { ThemePicture } from "./ThemePicture";
import { WithArchive } from "@/components/features/records";

export interface OwnTheme { id: string; name: string; baseKey: string; spec: ThemeSpec; status: string; personal: boolean; version: number; updatedAt: string; canEdit: boolean }
export interface ThemesResp { own: OwnTheme[]; look: Look; theme: { mode: "ORG" | "WORKSPACE" | "PERSONAL"; org: string; teams: Record<string, string>; approved: string[] | null }; super: boolean; mayPersonal: boolean }
export interface SettingsResp { data: { theme: ThemesResp["theme"]; seasonal: { on: boolean; mode: string; effects: boolean; regions: string[]; timezone: string }; rights: { admin: Record<string, boolean>; member: Record<string, boolean> }; designs: string[] | null; defaultDesign: string; effects: Look["effects"]; defaults: Record<string, string> }; teams: { id: string; name: string }[]; rightNames: Record<string, string>; super: boolean; manages: boolean; may: Record<string, boolean> }
interface Card { ref: string; name: string; text: string; spec: ThemeSpec | null; group: "standard" | "creative" | "own"; own?: OwnTheme }
export const MODES = { PERSONAL: ["Personal", "Everyone may choose from the themes you allow. The organisation's theme is where they start."], WORKSPACE: ["By team", "Each team works in the theme you give it. Teams without one use the organisation's theme."], ORG: ["Whole organisation", "Everyone sees the same theme. Nobody can change it for themselves."] } as const;

/** All themes, each shown as a small working picture of the application. */
export function ThemeGallery() {
  const { data, mutate } = useApi<ThemesResp>("/design/themes"); const { mutate: refreshMe } = useMe(); const toast = useToast(); const router = useRouter(); const tried = useLookPreview(); const [group, setGroup] = useState<"all" | "standard" | "creative" | "own">("all"); const [dark, setDark] = useState(false); const [apply, setApply] = useState<Card | null>(null); const [drop, setDrop] = useState<OwnTheme | null>(null);
  if (!data) return <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-72" />)}</div>;
  const act = async (f: () => Promise<unknown>, ok: string) => { try { await f(); await Promise.all([mutate(), refreshMe()]); startLookPreview(null); toast({ tone: "ok", text: ok }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const cards: Card[] = [{ ref: SIGNATURE, name: "SampBidX original", text: "The look SampBidX was made in. People can still pick a palette.", spec: null, group: "standard" }, ...data.own.map((o) => ({ ref: o.id, name: o.name, text: o.personal ? "Your own theme" : o.status === "PUBLISHED" ? "Made by your organisation" : "Draft, only Super Admins see it", spec: o.spec, group: "own" as const, own: o })), ...APP_THEMES.map((t) => ({ ref: t.key, name: t.name, text: t.description, spec: t.spec, group: t.group }))];
  const current = data.look.theme?.ref ?? SIGNATURE; const released = (c: Card) => data.super || c.group === "own" || !data.theme.approved || data.theme.approved.includes(c.ref) || c.ref === SIGNATURE; const list = cards.filter((c) => (group === "all" || c.group === group) && released(c));
  const start = (c: Card) => { if (data.super) setApply(c); else void act(() => post("/design/themes/apply", { ref: c.ref, scope: "ME" }), `You now work in ${c.name}`); };
  return (
    <div>
      <PageHeader title="Application Theme Gallery" subtitle="Changes colours, type, shapes, menu, cards and backgrounds everywhere, the sign-in page included." actions={<>{data.look.themeSource === "PERSONAL" && <Button variant="soft" icon={<Undo2 className="size-4" />} onClick={() => act(() => post("/design/themes/reset"), "Back to the theme of your organisation")}>Use the organisation&apos;s theme</Button>}{(data.super || data.mayPersonal) && <Link href={`${STUDIO}/customizer`}><Button icon={<Pencil className="size-4" />}>Make your own theme</Button></Link>}</>} />
      {data.super && <ThemeControl data={data} cards={cards} onChange={act} />}
      {!data.super && data.theme.mode !== "PERSONAL" && <p className="mb-5 rounded-2xl border bg-(--surface-solid) p-4 text-sm">{data.theme.mode === "ORG" ? "Your organisation has chosen one theme for everyone. You can look at the others." : "Your organisation chooses the theme for each team. You can look at the others."}</p>}
      <div className="mb-5 flex flex-wrap items-center gap-3"><Chips label="Kind of theme" value={group} onChange={setGroup} items={[{ key: "all", label: "All" }, { key: "standard", label: "Standard" }, { key: "creative", label: "Creative" }, { key: "own", label: "Own themes", n: data.own.length }]} /><label className="ms-auto flex items-center gap-2 text-sm font-medium">Show in dark mode<Toggle checked={dark} onChange={setDark} label="Show in dark mode" /></label></div>
      <WithArchive kind="theme" onChanged={() => mutate()}>
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {list.map((c) => { const on = current === c.ref; const mayUse = data.super || (data.mayPersonal && (c.own?.status ?? "PUBLISHED") === "PUBLISHED"); const col = c.spec?.colors; return (
          <article key={c.ref} className="st-card" data-theme-card={c.ref}>
            <button type="button" aria-label={`Preview ${c.name}`} onClick={() => startLookPreview({ name: c.name, ref: c.ref, spec: c.spec })}><ThemePicture spec={c.spec} mode={dark ? "dark" : "light"} /></button>
            <div className="flex flex-1 flex-col border-t p-4">
              <div className="flex items-start justify-between gap-2"><h2 className="font-bold leading-snug" data-no-translate={c.group === "own" || undefined}>{c.name}</h2>{on ? <Badge tone="ok">Active</Badge> : c.own && c.own.status !== "PUBLISHED" ? <Badge>Draft</Badge> : tried?.ref === c.ref ? <Badge tone="accent">Preview</Badge> : null}</div>
              <p className="mt-1 flex-1 text-xs leading-relaxed muted">{c.text}{c.own ? ` Changed ${timeAgo(c.own.updatedAt)}.` : ""}</p>
              <div className="mt-3 flex items-center gap-3"><span className="flex h-6 flex-1 overflow-hidden rounded-md border" aria-label="Colours">{(col ? [col.primary, col.secondary, col.accent, col.background ?? "#f6f7fb", col.sidebar ?? "#0f1426"] : ["#6d4aff", "#ff5c8a", "#12b5cb", "#f7f7fc", "#0e1326"]).map((x, i) => <span key={i} className="flex-1" style={{ background: x }} />)}</span><span className="text-xs muted">{c.spec ? [THEME_FONTS.find((f) => f.key === c.spec!.headFont)?.name, `${THEME_CHOICES.button[c.spec.button].toLowerCase()} buttons`].join(", ") : "Plus Jakarta Sans"}</span></div>
              <div className="mt-3 flex items-center gap-1 border-t pt-3">
                {mayUse && <Button size="sm" disabled={on && !data.super} icon={<Check className="size-3.5" />} onClick={() => start(c)}>{on ? "Applied" : "Apply"}</Button>}
                <Button size="sm" variant="ghost" icon={<Eye className="size-3.5" />} onClick={() => startLookPreview({ name: c.name, ref: c.ref, spec: c.spec })}>Preview</Button><span className="flex-1" />
                {c.spec && (data.super || data.mayPersonal) && <>
                  <IconButton label={c.own?.canEdit ? "Customize" : "Customize a copy"} onClick={() => router.push(`${STUDIO}/customizer?theme=${c.ref}`)}><Pencil className="size-4" /></IconButton>
                  <IconButton label="Duplicate" onClick={() => act(() => post("/design/themes", { name: `${c.name} (copy)`.slice(0, 60), baseKey: c.own?.baseKey ?? c.ref, spec: c.spec, personal: !data.super }), "Copy saved under Own themes")}><Copy className="size-4" /></IconButton>
                  {data.mayPersonal && <IconButton label="Save as my theme" onClick={() => act(() => post("/design/themes", { name: `My ${c.name}`.slice(0, 60), baseKey: c.own?.baseKey ?? c.ref, spec: c.spec, personal: true }), "Saved as your own theme")}><Save className="size-4" /></IconButton>}
                  {c.own?.canEdit && APP_THEMES.some((t) => t.key === c.own!.baseKey) && <IconButton label="Reset to the original design" onClick={() => act(() => put(`/design/themes/${c.ref}`, { name: c.name, baseKey: c.own!.baseKey, spec: APP_THEMES.find((t) => t.key === c.own!.baseKey)!.spec }), "Reset. The earlier version is in the history.")}><RotateCcw className="size-4" /></IconButton>}
                  {c.own?.canEdit && <IconButton label="Remove" onClick={() => setDrop(c.own!)}><Trash2 className="size-4" /></IconButton>}
                </>}
              </div>
            </div>
          </article>); })}
      </div>
      </WithArchive>
      {apply && <ApplyModal card={apply} data={data} onClose={() => setApply(null)} onApply={async (body, ok) => { await act(() => post("/design/themes/apply", { ref: apply.ref, ...body }), ok); setApply(null); }} />}
      <Modal open={!!drop} onClose={() => setDrop(null)} title="Remove this theme?" footer={<><Button variant="ghost" onClick={() => setDrop(null)}>Keep it</Button><Button variant="danger" onClick={() => { const id = drop!.id; setDrop(null); void act(() => del(`/design/themes/${id}`), "Theme removed"); }}>Remove theme</Button></>}><p className="text-sm">It goes to the archive. You can restore it there or delete it permanently.</p></Modal>
    </div>
  );
}

function ApplyModal({ card, data, onClose, onApply }: { card: Card; data: ThemesResp; onClose: () => void; onApply: (b: { scope: string; teamId?: string }, ok: string) => Promise<void> }) {
  const { data: s } = useApi<SettingsResp>("/design/settings"); const [team, setTeam] = useState(""); const ready = !card.own || card.own.status === "PUBLISHED";
  return (
    <Modal open onClose={onClose} title={`Apply ${card.name}`}>
      {!ready ? <p className="text-sm">This theme is a draft. Publish it in the customizer before others use it.</p> : (
        <div className="space-y-3">
          <button type="button" className="st-card w-full flex-row! items-center gap-4 p-4 text-start" onClick={() => onApply({ scope: "ORG" }, `${card.name} is the theme of the organisation`)}><Users className="size-6 shrink-0 text-(--accent)" /><span><b className="block">For the whole organisation</b><span className="text-sm muted">{data.theme.mode === "PERSONAL" ? "People who chose a theme of their own keep it." : data.theme.mode === "WORKSPACE" ? "Teams with a theme of their own keep it." : "Everyone sees it at once."}</span></span></button>
          {!!s?.teams.length && <div className="rounded-2xl border p-4"><Field label="Only for one team" hint="Themes are then chosen per team."><Select value={team} onChange={(e) => setTeam(e.target.value)}><option value="">Choose a team</option>{s.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field><Button size="sm" variant="soft" className="mt-2" disabled={!team} onClick={() => onApply({ scope: "TEAM", teamId: team }, `${card.name} is applied to the team`)}>Apply to this team</Button></div>}
          {data.mayPersonal && <button type="button" className="w-full rounded-2xl border p-4 text-start text-sm font-semibold hover:border-(--accent)" onClick={() => onApply({ scope: "ME" }, `You now work in ${card.name}`)}>Only for me</button>}
        </div>)}
    </Modal>
  );
}

function ThemeControl({ data, cards, onChange }: { data: ThemesResp; cards: Card[]; onChange: (f: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const { data: s, mutate } = useApi<SettingsResp>("/design/settings"); const [open, setOpen] = useState(false); const t = data.theme; const save = (theme: Partial<ThemesResp["theme"]>, ok: string) => onChange(async () => { await put("/design/settings", { theme }); await mutate(); }, ok); const usable = cards.filter((c) => c.ref !== SIGNATURE && (!c.own || (!c.own.personal && c.own.status === "PUBLISHED")));
  const name = (ref: string) => cards.find((c) => c.ref === ref)?.name ?? "SampBidX original";
  return (
    <section className="card mb-6 p-5">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3"><div><p className="text-xs muted">Theme of the organisation</p><p className="font-bold" data-no-translate>{name(t.org)}</p></div><div className="min-w-0 flex-1"><p className="text-xs muted">Who decides</p><p className="font-bold">{MODES[t.mode][0]}</p></div><Button size="sm" variant="soft" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Close" : "Change the rules"}</Button></div>
      {open && <div className="mt-5 space-y-5 border-t pt-5">
        <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Who decides about the theme">{(Object.keys(MODES) as (keyof typeof MODES)[]).map((m) => <button key={m} type="button" role="radio" aria-checked={t.mode === m} onClick={() => save({ mode: m }, "Saved")} className={`rounded-2xl border p-4 text-start ${t.mode === m ? "border-(--accent) ring-2 ring-(--ring)" : "hover:border-(--accent)"}`}><b className="block text-sm">{MODES[m][0]}</b><span className="mt-1 block text-xs leading-relaxed muted">{MODES[m][1]}</span></button>)}</div>
        {t.mode === "WORKSPACE" && s && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{s.teams.map((x) => <Field key={x.id} label={x.name}><Select value={t.teams[x.id] ?? ""} onChange={(e) => { const teams = { ...t.teams }; if (e.target.value) teams[x.id] = e.target.value; else delete teams[x.id]; void save({ teams }, "Saved"); }}><option value="">As the organisation</option><option value={SIGNATURE}>SampBidX original</option>{usable.map((c) => <option key={c.ref} value={c.ref}>{c.name}</option>)}</Select></Field>)}{!s.teams.length && <p className="text-sm muted">There are no teams yet.</p>}</div>}
        {t.mode === "PERSONAL" && <div><p className="text-sm font-bold">Themes people may choose</p><div className="mt-2 flex flex-wrap gap-2"><button type="button" className="st-chip" aria-pressed={!t.approved} onClick={() => save({ approved: t.approved ? null : usable.map((c) => c.ref) }, "Saved")}>All themes</button>{t.approved && usable.map((c) => { const on = t.approved!.includes(c.ref); return <button key={c.ref} type="button" className="st-chip" aria-pressed={on} onClick={() => save({ approved: on ? t.approved!.filter((r) => r !== c.ref) : [...t.approved!, c.ref] }, "Saved")}>{c.name}</button>; })}</div></div>}
        {t.org !== SIGNATURE && <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => save({ org: SIGNATURE }, "The original SampBidX look is back")}>Back to the original SampBidX look</Button>}
      </div>}
    </section>
  );
}
