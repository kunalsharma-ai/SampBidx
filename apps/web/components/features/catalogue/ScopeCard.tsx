"use client";
import { useState } from "react";
import { PencilLine } from "lucide-react";
import type { BidChoice, BidScope } from "@sampbidx/core";
import { Button, Modal } from "@/components/ui";
import { api, put } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { useAct } from "../ops/bits";
import type { Spec } from "../bids/SpecTable";
import { ChooseScope, choiceProblem, ScopeSummary, tidyChoice } from "./ChooseScope";
import { isServiceBid } from "./ServiceLines";
import { EntryIcon, useCatalogue } from "./look";
import { namesOf, syncLines } from "./lines";

const choiceOf = (s: BidScope): BidChoice => ({ industryKey: s.industry.key, productKeys: s.products.map((p) => p.key), services: s.services.map((x) => ({ key: x.key, subs: x.subs.map((y) => y.key) })), fields: Object.fromEntries(s.fields.map((f) => [f.key, f.value])) });
/** Industry, products, services and project details of a bid. The industry stays; everything else can change while the bid is open. */
export function ScopeCard({ bid, editable, onChange }: { bid: { id: string; industryKey?: string; scope?: BidScope | null; countries: Spec[] }; editable: boolean; onChange: () => unknown }) {
  const s = bid.scope; const { data } = useCatalogue(); const { data: me } = useMe(); const { act, busy } = useAct(); const [edit, setEdit] = useState<BidChoice | null>(null); const [tried, setTried] = useState(false); if (!s) return null;
  const all = data?.entries ?? []; const industry = all.find((e) => e.key === s.industry.key);
  // What stayed on the bid although it left the catalogue is no reason to stop somebody.
  const problem = edit && industry ? choiceProblem(edit, [...all, ...s.services.filter((x) => !all.some((e) => e.key === x.key)).map((x) => ({ key: x.key, kind: "SERVICE" as const, name: x.name, industryKeys: [s.industry.key], serviceKeys: [], productKeys: [], data: {}, sort: 0, active: true, locked: false, own: false, clientOff: false }))] as typeof all, me?.level) : null;
  const save = () => act("scope", async () => {
    const choice = tidyChoice(edit!, all, s); await api(`/bids/${bid.id}`, { method: "PATCH", body: JSON.stringify({ choice }) });
    if (isServiceBid(bid)) { const rows = bid.countries.map(({ country, values, overridden, locked }) => ({ country, values, overridden, locked })); if (rows.length) await put(`/bids/${bid.id}/countries`, { countries: syncLines(rows, namesOf(choice, all, s), all) }); }
    setEdit(null); await onChange();
  }, "Services saved");
  return (
    <section className="card cat p-5" aria-label="Industry and services">
      <div className="mb-4 flex flex-wrap items-center gap-3">{industry && <EntryIcon e={industry} />}<div className="min-w-0 flex-1 basis-40"><div className="text-xs muted">Industry</div><h3 className="break-words text-lg font-extrabold leading-tight">{s.industry.name}</h3></div>{editable && industry && <Button variant="outline" icon={<PencilLine className="size-4" />} onClick={() => { setTried(false); setEdit(choiceOf(s)); }}>Change services</Button>}</div>
      <ScopeSummary s={s} />
      {edit && <Modal open wide onClose={() => setEdit(null)} title="Change services" text={s.industry.name} footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button loading={busy === "scope"} onClick={() => { setTried(true); if (!problem) void save(); }}>Save changes</Button></>}><ChooseScope value={edit} onChange={setEdit} before={s} show={tried} />{tried && problem && <p role="alert" className="mt-4 text-sm font-semibold text-(--bad)">{problem}</p>}</Modal>}
    </section>);
}
