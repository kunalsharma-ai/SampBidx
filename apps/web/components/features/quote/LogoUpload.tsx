"use client";
import { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { Button, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { cx } from "@/lib/format";
import { LogoStatus } from "../logos/LogoStatus";

const MAX_W = 480, MAX_H = 160;
/** Makes any picture (also SVG and WebP) a small PNG, so that quotations stay light. */
export async function smallLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error("This picture could not be read. Use PNG, JPG, SVG or WebP.")); img.src = url; });
    const w = img.naturalWidth || MAX_W, h = img.naturalHeight || MAX_H, k = Math.min(MAX_W / w, MAX_H / h, file.type === "image/svg+xml" ? Infinity : 1);
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/png").split(",")[1];
  } finally { URL.revokeObjectURL(url); }
}

/** Shows a logo and lets people upload, change or remove it. `path` is the API address that stores it. */
export function LogoUpload({ label, name, value, path, canEdit, onSaved, row, company }: { /** Id of a client or vendor: shows where the logo comes from and offers to fetch it again */ company?: string; /** Picture, name and buttons side by side */ row?: boolean; label: string; name: string; value?: string | null; path: string; canEdit: boolean; onSaved: (url: string) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const save = async (dataBase64: () => Promise<string | null>) => {
    setBusy(true);
    try { const r = await put<{ logoUrl: string | null }>(path, { dataBase64: await dataBase64() }); onSaved(r.logoUrl ?? ""); toast({ tone: "ok", text: r.logoUrl ? "Logo saved" : "Logo removed" }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <div className={cx("rounded-xl border p-3", row && "flex flex-wrap items-center gap-x-4 gap-y-2")}>
      <div className={cx("text-xs font-semibold muted", row ? "order-2 min-w-40 flex-1" : "mb-2")}>{label}</div>
      <div className={cx("flex h-16 min-w-0 items-center justify-center overflow-hidden rounded-lg bg-white px-3 ring-1 ring-slate-200", row && "w-40 shrink-0")}>
        {value ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={value} alt={name} className="max-h-12 max-w-full object-contain" /> : <span title={name} className={cx("line-clamp-3 min-w-0 text-center font-bold break-words text-slate-500", name.length > 24 ? "text-[0.68rem] leading-tight" : "text-sm")} data-no-translate>{name}</span>}
      </div>
      {canEdit && <div className={cx("flex gap-2", row ? "order-3" : "mt-2")}>
        <Button size="sm" variant="ghost" loading={busy} icon={<ImagePlus className="size-3.5" />} onClick={() => input.current?.click()}>{value ? "Change logo" : "Upload logo"}</Button>
        {value && <Button size="sm" variant="ghost" disabled={busy} aria-label="Remove logo" icon={<Trash2 className="size-3.5" />} onClick={() => save(async () => null)} />}
        <input ref={input} type="file" aria-label={label} accept="image/png,image/jpeg,image/svg+xml,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void save(() => smallLogo(f)); }} />
      </div>}
      {company && <div className={cx(row && "order-4 w-full")}><LogoStatus id={company} shown={value} canEdit={canEdit} onChange={onSaved} /></div>}
    </div>
  );
}
