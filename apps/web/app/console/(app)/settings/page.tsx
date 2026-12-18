"use client";
import { useEffect, useState } from "react";
import { Button, Field, Input, PageHeader, Select, Skeleton, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { patch } from "@/lib/api";
import { THEMES } from "@sampbidx/core";
import { TwoStepSection } from "@/components/features/Account";

type Settings = { platformName: string; defaultTheme?: string; supportEmail?: string; termsText?: string; privacyText?: string; subscriptionPolicy?: string; dataRetentionDays?: number; passwordMinLength?: number; requireMfaForAdmins?: boolean; maintenanceBanner?: string };

export default function SettingsPage() {
  const { data, mutate } = useApi<Settings>("/console/settings");
  const [f, setF] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (data) setF(data); }, [data]);
  if (!f) return <Skeleton className="h-96" />;
  const s = (k: keyof Settings) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <div>
      <PageHeader title="Global Settings" subtitle="Platform-wide defaults and policies. Every change is written to the audit log." actions={<Button loading={busy} onClick={async () => {
        setBusy(true);
        try { await patch("/console/settings", { ...f, dataRetentionDays: Number(f.dataRetentionDays ?? 365), passwordMinLength: Number(f.passwordMinLength ?? 12) }); mutate(); toast({ tone: "ok", text: "Settings saved" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
        setBusy(false);
      }}>Save settings</Button>} />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card space-y-4 p-6">
          <h3 className="font-bold">Platform</h3>
          <Field label="Platform name"><Input value={f.platformName} onChange={s("platformName")} /></Field>
          <Field label="Support email shown to clients"><Input type="email" value={f.supportEmail ?? ""} onChange={s("supportEmail")} /></Field>
          <Field label="Default theme for new users"><Select value={f.defaultTheme ?? "signature"} onChange={s("defaultTheme")}>{THEMES.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</Select></Field>
          <Field label="Maintenance banner" hint="Shown at the top of every workspace while set."><Input value={f.maintenanceBanner ?? ""} onChange={s("maintenanceBanner")} /></Field>
        </section>
        <section className="card space-y-4 p-6">
          <h3 className="font-bold">Security and data</h3>
          <Field label="Minimum password length"><Input type="number" min={12} max={64} value={f.passwordMinLength ?? 12} onChange={s("passwordMinLength")} /></Field>
          <Field label="Data retention for sign-in history (days)"><Input type="number" min={30} value={f.dataRetentionDays ?? 365} onChange={s("dataRetentionDays")} /></Field>
          <div className="flex items-center justify-between rounded-xl border px-4 py-3"><div><div className="text-sm font-semibold">Require two-step sign-in for administrators</div><div className="text-xs muted">Applies to Super Workspace administrators.</div></div><Toggle checked={!!f.requireMfaForAdmins} onChange={(v) => setF({ ...f, requireMfaForAdmins: v })} /></div>
        </section>
        <TwoStepSection className="card p-6 lg:col-span-2" />
        <section className="card space-y-4 p-6 lg:col-span-2">
          <h3 className="font-bold">Policies</h3>
          <div className="grid gap-4 lg:grid-cols-3">
            <Field label="Terms of service"><Textarea value={f.termsText ?? ""} onChange={s("termsText")} /></Field>
            <Field label="Privacy policy"><Textarea value={f.privacyText ?? ""} onChange={s("privacyText")} /></Field>
            <Field label="Subscription policy"><Textarea value={f.subscriptionPolicy ?? ""} onChange={s("subscriptionPolicy")} /></Field>
          </div>
        </section>
      </div>
    </div>
  );
}
