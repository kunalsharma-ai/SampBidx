"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ImagePlus, Star } from "lucide-react";
import { EMAIL_ACTIVITIES, MAIL_PLACEHOLDERS, buildEmailDoc, emailActivity, renderEmailDoc, renderMailTemplate, type ComponentMap, type EmailBrand, type EmailDoc } from "@sampbidx/core";
import { Badge, Button, Field, Input, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { cx } from "@/lib/format";

export const STUDIO = `${APP}/studio`;
export type Vars = Record<string, string | number | null | undefined>;
/** What the previews need to look like the organisation's own e-mails. */
export interface MailWorld { brand: EmailBrand; organisation: Vars; components: ComponentMap }
export const SAMPLES: Vars = { ...Object.fromEntries(MAIL_PLACEHOLDERS.map((p) => [p.key, p.sample])), organization_logo: null };
const present = (v: Vars) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined && x !== ""));

/** A designed e-mail as people receive it, with sample values where real ones are missing. */
export function mailHtml(doc: EmailDoc, w: MailWorld | undefined, subject = "", vars: Vars = {}, mark = false) {
  const html = renderEmailDoc(doc, w?.brand ?? {}, { components: w?.components ?? {}, mark });
  return renderMailTemplate(subject, html, { ...SAMPLES, ...present(w?.organisation ?? {}), ...present(vars) });
}
export const fillSample = (subject: string, html: string, w?: MailWorld, vars: Vars = {}) => renderMailTemplate(subject, html, { ...SAMPLES, ...present(w?.organisation ?? {}), ...present(vars) });

/** The top of a real e-mail, made small. Drawn when it comes into view. */
export function MailThumb({ html, width = 680, height = 230, label }: { html: string | (() => string); width?: number; height?: number; label: string }) {
  const box = useRef<HTMLDivElement>(null); const [w, setW] = useState(0); const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = box.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth);
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "300px" }); io.observe(el);
    return () => { ro.disconnect(); io.disconnect(); };
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const doc = useMemo(() => (seen ? (typeof html === "function" ? html() : html) : ""), [seen, typeof html === "string" ? html : label]);
  const k = w ? w / width : 0.4;
  return <div ref={box} className="relative w-full overflow-hidden bg-white" style={{ height }} role="img" aria-label={label}>{seen && w > 0 && <iframe title={label} tabIndex={-1} aria-hidden loading="lazy" sandbox="" srcDoc={doc} className="st-mail" style={{ width, height: height / k, transform: `scale(${k})` }} />}</div>;
}

export const DEVICES = { desktop: { name: "Desktop", width: 760 }, tablet: { name: "Tablet", width: 600 }, mobile: { name: "Mobile", width: 375 } } as const;
export type Device = keyof typeof DEVICES;
export function DeviceSwitch({ value, onChange }: { value: Device; onChange: (d: Device) => void }) {
  return <div className="inline-flex rounded-full border bg-(--surface-solid) p-0.5" role="group" aria-label="Screen size">{(Object.keys(DEVICES) as Device[]).map((d) => <button key={d} type="button" aria-pressed={value === d} onClick={() => onChange(d)} className={cx("rounded-full px-3 py-1.5 text-xs font-semibold", value === d ? "bg-(--text) text-(--bg)" : "muted hover:text-(--text)")}>{DEVICES[d].name}</button>)}</div>;
}
/** A whole e-mail in a frame as wide as the chosen device. */
export function MailFrame({ html, device = "desktop", className }: { html: string; device?: Device; className?: string }) {
  return <div className={cx("st-canvas overflow-auto rounded-2xl border p-4", className)}><iframe title="E-mail preview" sandbox="" srcDoc={html} className="mx-auto block h-full min-h-[60vh] rounded-xl border bg-white transition-[width] duration-300" style={{ width: DEVICES[device].width, maxWidth: "100%" }} /></div>;
}

export const STATUS: Record<string, { label: string; tone: "neutral" | "ok" | "warn" | "bad" | "accent" | "info" }> = {
  DRAFT: { label: "Draft", tone: "neutral" }, PREVIEW: { label: "In review", tone: "info" }, TESTING: { label: "Tested", tone: "accent" }, SCHEDULED: { label: "Scheduled", tone: "warn" }, PUBLISHED: { label: "Published", tone: "ok" }, ACTIVE: { label: "Active", tone: "ok" }, ARCHIVED: { label: "Archived", tone: "neutral" },
};
/** Published and in use by SampBidX itself counts as active. */
export const StateBadge = ({ status, inUse }: { status: string; inUse?: boolean }) => { const s = STATUS[inUse && status === "PUBLISHED" ? "ACTIVE" : status] ?? { label: status, tone: "neutral" as const }; return <Badge tone={s.tone}>{s.label}</Badge>; };

export const FavButton = ({ on, onClick }: { on: boolean; onClick: () => void }) => <button type="button" className="st-icon" aria-pressed={on} aria-label={on ? "Remove from favourites" : "Add to favourites"} title={on ? "Remove from favourites" : "Add to favourites"} onClick={onClick}><Star className={cx("size-4", on && "fill-(--warn) text-(--warn)")} /></button>;
export const IconButton = ({ label, onClick, children, disabled, on }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean; on?: boolean }) => <button type="button" className={cx("st-icon", on && "bg-(--surface-2) text-(--accent)!")} aria-label={label} title={label} aria-pressed={on} disabled={disabled} onClick={onClick}>{children}</button>;
export function Chips<T extends string>({ items, value, onChange, label }: { items: { key: T; label: ReactNode; n?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return <div className="scroll-none flex gap-2 overflow-x-auto" role="group" aria-label={label}>{items.map((i) => <button key={i.key} type="button" className="st-chip" aria-pressed={value === i.key} onClick={() => onChange(i.key)}>{i.label}{i.n !== undefined && <span className="tabular-nums opacity-70">{i.n}</span>}</button>)}</div>;
}
export function ColorField({ label, value, onChange, onClear, disabled, hint }: { label: string; value?: string; onChange: (v: string) => void; onClear?: () => void; disabled?: boolean; hint?: string }) {
  const [text, setText] = useState(value ?? ""); useEffect(() => { setText(value ?? ""); }, [value]);
  return (
    <div className="flex min-h-10 items-center gap-2.5">
      <input type="color" aria-label={label} disabled={disabled} value={value ?? (/^#[0-9a-f]{6}$/i.test(hint ?? "") ? hint : "#888888")} onChange={(e) => onChange(e.target.value)} className="size-9 shrink-0 cursor-pointer rounded-lg border bg-transparent p-0.5" />
      <span className="min-w-0 flex-1 text-sm font-medium leading-tight">{label}{hint && <span className="block text-xs font-normal muted">{hint}</span>}</span>
      <input aria-label={`${label}, code`} disabled={disabled} value={text} placeholder="Automatic" onChange={(e) => { setText(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase()); }} className="inp h-9 w-26! px-2! font-mono text-xs!" data-no-translate />
      {onClear && value && <button type="button" className="text-xs font-semibold muted hover:text-(--text)" onClick={onClear}>Automatic</button>}
    </div>
  );
}
export function Range({ label, value, min, max, step = 1, unit = "", onChange, disabled }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; disabled?: boolean }) {
  return <label className="block"><span className="mb-1 flex justify-between text-sm font-medium"><span>{label}</span><span className="tabular-nums muted">{Math.round(value * 1000) / 1000}{unit}</span></span><input type="range" className="st-range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} /></label>;
}
/** Uploads a picture to a public address, so that recipients outside can see it. */
export function ImageField({ label, value, onChange, hint }: { label: string; value?: string; onChange: (url: string) => void; hint?: string }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const input = useRef<HTMLInputElement>(null);
  const pick = async (f: File) => {
    setBusy(true);
    try { if (f.size > 4 * 1024 * 1024) throw new Error("The picture is larger than 4 MB"); const b64 = await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => bad(new Error("The picture could not be read")); r.readAsDataURL(f); }); onChange((await post<{ url: string }>("/templates/assets", { name: f.name, mime: f.type, dataBase64: b64 })).url); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false);
  };
  return (
    <Field label={label} hint={hint}>
      <span className="flex gap-2">
        {value && !value.startsWith("{{") && /* eslint-disable-next-line @next/next/no-img-element */ <img src={value} alt="" className="size-10 shrink-0 rounded-lg border bg-white object-contain" />}
        <Input value={value ?? ""} placeholder="https:// or upload" onChange={(e) => onChange(e.target.value)} data-no-translate />
        <Button size="md" variant="soft" type="button" loading={busy} aria-label={`Upload: ${label}`} icon={<ImagePlus className="size-4" />} onClick={(e) => { e.preventDefault(); input.current?.click(); }} />
        <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
      </span>
    </Field>
  );
}
/** Real data for a preview: one of the bids this person may open. */
export function BidPicker({ value, onChange, label = "Fill with data of a bid" }: { value: string; onChange: (id: string) => void; label?: string }) {
  const { data } = useApi<{ id: string; ref?: string | null; title: string }[] | { rows?: { id: string; ref?: string | null; title: string }[]; bids?: { id: string; ref?: string | null; title: string }[] }>("/bids");
  const rows = Array.isArray(data) ? data : data?.rows ?? data?.bids ?? [];
  return <select aria-label={label} className="inp h-9 max-w-64 py-1! text-sm!" value={value} onChange={(e) => onChange(e.target.value)} data-no-translate><option value="">Sample data</option>{rows.slice(0, 200).map((b) => <option key={b.id} value={b.id}>{[b.ref, b.title].filter(Boolean).join(" · ")}</option>)}</select>;
}
export const activityName = (key: string | null | undefined) => emailActivity(key)?.name ?? null;
const docs = new Map<string, EmailDoc>();
/** The ready e-mail of an activity in a design; made once. */
export const readyDoc = (activity: string, design: string) => { const k = `${activity}:${design}`; let d = docs.get(k); if (!d) { d = buildEmailDoc(emailActivity(activity) ?? EMAIL_ACTIVITIES[0], design); docs.set(k, d); } return d; };
export const Back = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="text-sm font-semibold muted hover:text-(--text)">{children}</Link>;
export const localInput = (d: string | Date | null | undefined) => { if (!d) return ""; const x = new Date(d); return new Date(+x - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
