"use client";
import { EMAIL_DESIGNS } from "@sampbidx/core";
import Link from "next/link";
import { Field, PageHeader, Select, Skeleton, Toggle, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { STUDIO } from "./shared";
import { MODES, type SettingsResp } from "./Themes";

/** What Admins and Members may do with designs. Super Admins may do everything. */
export function DesignRules() {
  const { data, mutate } = useApi<SettingsResp>("/design/settings"); const toast = useToast(); if (!data) return <Skeleton className="h-96" />;
  const save = async (b: object) => { try { await put("/design/settings", b); await mutate(); toast({ tone: "ok", text: "Saved" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }; const d = data.data;
  return (
    <div>
      <PageHeader title="Who may do what" subtitle="Super Admins manage every design. These rules are for Admins and Members, and apply at once." />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="card overflow-x-auto p-2"><table className="tbl"><thead><tr><th>Permission</th><th>Admins</th><th>Members</th></tr></thead><tbody>{Object.entries(data.rightNames).map(([k, label]) => <tr key={k}><td className="font-medium">{label}</td>{(["admin", "member"] as const).map((r) => <td key={r}><Toggle label={`${label}, ${r === "admin" ? "Admins" : "Members"}`} checked={d.rights[r][k]} disabled={!data.super} onChange={(v) => save({ rights: { [r]: { [k]: v } } })} /></td>)}</tr>)}</tbody></table></section>
        <div className="space-y-5">
          <section className="card space-y-4 p-5"><h2 className="font-bold">E-mail designs</h2><Field label="Design new templates start with"><Select disabled={!data.super} value={d.defaultDesign} onChange={(e) => save({ defaultDesign: e.target.value })}>{EMAIL_DESIGNS.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</Select></Field><div><p className="mb-2 text-[0.8rem] font-semibold">Designs Admins and Members may use</p><div className="flex flex-wrap gap-2"><button type="button" className="st-chip" aria-pressed={!d.designs} onClick={() => save({ designs: d.designs ? null : EMAIL_DESIGNS.map((x) => x.key) })}>All designs</button>{d.designs && EMAIL_DESIGNS.map((x) => { const on = d.designs!.includes(x.key); return <button key={x.key} type="button" className="st-chip" aria-pressed={on} onClick={() => save({ designs: on ? d.designs!.filter((k) => k !== x.key) : [...d.designs!, x.key] })}>{x.name}</button>; })}</div></div></section>
          <section className="card p-5"><h2 className="font-bold">Application theme</h2><p className="mt-1 text-sm">{MODES[d.theme.mode][0]}</p><p className="text-sm muted">{MODES[d.theme.mode][1]}</p><Link href={`${STUDIO}/themes`} className="mt-3 inline-block text-sm font-semibold text-(--accent)">Change it in the theme gallery</Link></section>
        </div>
      </div>
    </div>
  );
}
