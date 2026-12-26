"use client";
import { CurrencyOne } from "@/components/features/MasterPick";
import { PhoneInput } from "@/components/features/PhoneInput";
import { useEffect, useState } from "react";
import { Button, Field, Input, PageHeader, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { put } from "@/lib/api";
import { Logo } from "@/components/brand/Logo";
import { DEFAULT_PDF_THEME } from "@sampbidx/core";
import { DesignGallery } from "@/components/features/quote/DesignGallery";
import Link from "next/link";
import { ColorField, STUDIO } from "@/components/studio/shared";
import { SocialRows } from "@/components/studio/Inspector";
import { LogoUpload } from "@/components/features/quote/LogoUpload";

type S = { name: string; slug: string; branding: { displayName?: string; accent?: string; logoUrl?: string; address?: string; email?: string; phone?: string; website?: string; taxId?: string; secondary?: string; tagline?: string; social?: { network: string; url: string }[] }; settings: { defaultCurrency?: string; minMarginPercent?: number; maxDiscountPercent?: number; quoteValidityDays?: number; pdfTheme?: string } };

export default function Branding() {
  const { data: me, mutate: mMe } = useMe();
  const { data, mutate } = useApi<S>("/org/settings");
  const [b, setB] = useState<S["branding"]>({});
  const [s, setS] = useState<S["settings"]>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (data) { setB(data.branding ?? {}); setS(data.settings ?? {}); } }, [data]);
  if (!data) return <Skeleton className="h-96" />;
  const canEdit = canUse(me, "branding", "edit");
  return (
    <div>
      <PageHeader title="Branding and commercial rules" subtitle="How SampBidX looks to your people, and the guardrails every quotation is checked against." actions={canEdit && <Button loading={busy} onClick={async () => {
        setBusy(true);
        try { await put("/org/settings", { branding: { ...b, logoUrl: b.logoUrl ?? "" }, settings: { ...s, minMarginPercent: Number(s.minMarginPercent ?? 15), maxDiscountPercent: Number(s.maxDiscountPercent ?? 20), quoteValidityDays: Number(s.quoteValidityDays ?? 30) } }); mutate(); mMe(); toast({ tone: "ok", text: "Saved" }); }
        catch (e) { toast({ tone: "bad", text: errorText(e) }); }
        setBusy(false);
      }}>Save</Button>} />
      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <section className="card space-y-4 p-6">
            <h3 className="font-bold">Branding</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Display name"><Input disabled={!canEdit} value={b.displayName ?? ""} placeholder={data.name} onChange={(e) => setB({ ...b, displayName: e.target.value })} /></Field>
              <Field label="Accent colour"><div className="flex gap-2"><input aria-label="Pick accent colour" type="color" disabled={!canEdit} value={b.accent ?? "#6d4aff"} onChange={(e) => setB({ ...b, accent: e.target.value })} className="h-10 w-14 cursor-pointer rounded-lg border" /><Input disabled={!canEdit} value={b.accent ?? ""} placeholder="#6d4aff" onChange={(e) => setB({ ...b, accent: e.target.value })} /></div></Field>
              <div className="sm:col-span-2"><LogoUpload label="Your logo: app, e-mails and the left side of quotations" name={b.displayName || data.name} value={b.logoUrl} path="/org/logo" canEdit={canEdit} onSaved={(logoUrl) => { setB({ ...b, logoUrl }); mMe(); }} /></div>
              <ColorField label="Second colour" hint="Used in e-mail designs" disabled={!canEdit} value={b.secondary} onChange={(secondary) => setB({ ...b, secondary })} />
              <Field label="Slogan"><Input disabled={!canEdit} value={b.tagline ?? ""} maxLength={120} onChange={(e) => setB({ ...b, tagline: e.target.value })} data-no-translate /></Field>
            </div>
            <fieldset disabled={!canEdit}><legend className="mb-1.5 text-[0.8rem] font-semibold">Social media, shown in the footer of designed e-mails</legend><SocialRows items={b.social ?? []} onChange={(social) => setB({ ...b, social })} /></fieldset>
            <p className="text-sm"><Link href={`${STUDIO}/branding`} className="font-semibold text-(--accent)">Signatures and shared parts</Link></p>
          </section>
          <section className="card space-y-4 p-6">
            <div><h3 className="font-bold">Company details on quotations</h3><p className="text-xs muted">Shown in the footer of every quotation PDF.</p></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Address" className="sm:col-span-2"><Textarea rows={2} disabled={!canEdit} value={b.address ?? ""} onChange={(e) => setB({ ...b, address: e.target.value })} /></Field>
              <Field label="Phone"><PhoneInput disabled={!canEdit} value={b.phone ?? ""} onChange={(phone) => setB({ ...b, phone })} /></Field>
              <Field label="E-mail"><Input type="email" disabled={!canEdit} value={b.email ?? ""} onChange={(e) => setB({ ...b, email: e.target.value })} /></Field>
              <Field label="Website"><Input disabled={!canEdit} value={b.website ?? ""} onChange={(e) => setB({ ...b, website: e.target.value })} /></Field>
              <Field label="Tax ID"><Input disabled={!canEdit} value={b.taxId ?? ""} onChange={(e) => setB({ ...b, taxId: e.target.value })} /></Field>
            </div>
          </section>
          <section className="card space-y-4 p-6">
            <div><h3 className="font-bold">Default quotation PDF design</h3><p className="text-xs muted">People can still choose another design for a single quotation. Save to apply.</p></div>
            <DesignGallery value={s.pdfTheme ?? DEFAULT_PDF_THEME} onChange={(pdfTheme) => canEdit && setS({ ...s, pdfTheme })} />
          </section>
          <section className="card space-y-4 p-6">
            <h3 className="font-bold">Commercial guardrails</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Default currency"><CurrencyOne disabled={!canEdit} value={s.defaultCurrency ?? "USD"} onChange={(v) => setS({ ...s, defaultCurrency: v })} /></Field>
              <Field label="Quotation validity (days)"><Input disabled={!canEdit} type="number" value={s.quoteValidityDays ?? 30} onChange={(e) => setS({ ...s, quoteValidityDays: Number(e.target.value) })} /></Field>
              <Field label="Minimum margin (%)" hint="Below this, approval needs an exception"><Input disabled={!canEdit} type="number" value={s.minMarginPercent ?? 15} onChange={(e) => setS({ ...s, minMarginPercent: Number(e.target.value) })} /></Field>
              <Field label="Maximum discount (%)" hint="Above this, approval needs an exception"><Input disabled={!canEdit} type="number" value={s.maxDiscountPercent ?? 20} onChange={(e) => setS({ ...s, maxDiscountPercent: Number(e.target.value) })} /></Field>
            </div>
          </section>
        </div>
        <div className="card h-fit overflow-hidden">
          <div className="border-b px-5 py-3 text-xs font-semibold uppercase tracking-widest muted">Preview</div>
          <div className="p-5">
            <div className="flex items-center gap-3 rounded-2xl border bg-white p-4">{b.logoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={b.logoUrl} alt="" className="h-8" /> : <Logo height={26} />}<div><div className="text-sm font-extrabold text-slate-900">{b.displayName || data.name}</div><div className="text-[0.65rem] font-bold uppercase tracking-widest" style={{ color: b.accent || "#6d4aff" }}>Super Admin</div></div></div>
            <div className="mt-4 h-11 rounded-xl" style={{ background: `linear-gradient(135deg, ${b.accent || "#6d4aff"}, ${b.secondary || "#ff5c8a"})` }} />
            <p className="mt-3 text-xs muted">Sign-in link for your team: /w/{data.slug}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
