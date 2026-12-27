"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Globe2, Handshake, Link2, Mail } from "lucide-react";
import { Button, Modal, Skeleton, errorText } from "@/components/ui";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { AskVendors, type AskWay } from "../bids/costing/AskVendors";
import { VendorMail } from "../bids/costing/VendorMail";
import type { VendorSpace } from "../bids/costing/vendor";
import { Notice } from "./portal/Notice";

/** "Get Pricing from Vendors": choose the way, the vendors and what they fill in. Links go on to the page of the request. */
export function GetPricing({ bidId, onClose, onChanged, start, addTo }: { bidId: string; onClose: () => void; onChanged?: () => void; start?: AskWay; /** More vendors for a request that exists */ addTo?: string }) {
  const { data: me } = useMe(); const router = useRouter(); const { data: v, error, mutate } = useApi<VendorSpace>(`/bids/${bidId}/vendor-pricing`); const [way, setWay] = useState<AskWay | null>(start ?? null); const [mail, setMail] = useState<string[] | null>(null); const links = canDo(me, "vendor_links", "create");
  if (error || !v) return <Modal open onClose={onClose} title="Get Pricing from Vendors" icon={Handshake}>{error ? <Notice>{errorText(error)}</Notice> : <Skeleton className="h-56" />}</Modal>;
  if (mail) { const list = mail.map((id) => v.invites.find((i) => i.id === id)!).filter(Boolean); return list.length ? <VendorMail bidId={bidId} kind="REQUEST" invites={list} files={v.requests.find((q) => q.id === list[0].requestId)?.files} onClose={onClose} onChanged={() => { void mutate(); onChanged?.(); }} /> : <Modal open onClose={onClose} title="Get Pricing from Vendors" icon={Handshake}><Skeleton className="h-56" /></Modal>; }
  if (way) return <AskVendors way={way} addTo={addTo} bidId={bidId} rights={v.rights} invites={v.invites} seeVendors={canUse(me, "vendors")} onClose={start ? onClose : () => setWay(null)} onReady={(ids, requestId) => { onChanged?.(); if (addTo) onClose(); else if (way === "EMAIL" && v.rights.send) void mutate().then(() => setMail(ids)); else { onClose(); router.push(`${APP}/vendors/quotations/${requestId}?tab=${way === "EMAIL" ? "vendors" : "share"}`); } }} />;
  const cards = [
    { key: "EMAIL" as const, icon: Mail, name: "E-mail to chosen vendors", text: "Pick vendors, check the text and send. Each vendor gets an e-mail with a personal link.", on: v.rights.create },
    { key: "SELECTED" as const, icon: Link2, name: "One link for chosen vendors", text: "Share it by e-mail, WhatsApp, QR code or in any other way. Only the vendors you pick can open the request.", on: v.rights.create && links },
    { key: "PUBLIC" as const, icon: Globe2, name: "Public link for everyone", text: "Mass bidding: any company can register, confirm its e-mail address and quote. You approve new vendors before you can select them.", on: v.rights.create && v.rights.several && links },
  ];
  return (
    <Modal open wide onClose={onClose} icon={Handshake} title="Get Pricing from Vendors" text="How should vendors receive the request? You can add the other ways later." footer={v.requests.length > 0 ? <Link href={`${APP}/vendors/quotations/${v.requests[0].id}`} onClick={onClose}><Button variant="soft">Open the quotations of this bid<ArrowRight className="size-4 rtl:rotate-180" /></Button></Link> : undefined}>
      {!v.open ? <Notice tone="info">This bid is closed for pricing. Move it back to an open stage to ask vendors.</Notice> : !v.canEdit ? <Notice tone="info">You can read this bid but not change it.</Notice> : <div className="grid gap-4 md:grid-cols-3">{cards.map(({ key, icon: I, name, text, on }) => <button key={key} type="button" disabled={!on} className="vq-way flex-col !gap-4 !p-5 disabled:opacity-55" onClick={() => setWay(key)}><span className="vq-ico !size-12"><I className="size-6" /></span><span className="min-w-0 flex-1"><b className="block text-lg leading-tight">{name}</b><span className="mt-2 block text-sm muted">{text}</span></span><span className="flex items-center gap-1.5 text-sm font-bold text-(--vq-2)">{on ? <>Choose<ArrowRight className="size-4 rtl:rotate-180" /></> : "Not in your access"}</span></button>)}</div>}
    </Modal>
  );
}

/** The button on a bid. Shown to people who may ask vendors. */
export function GetPricingButton({ bidId, onChanged }: { bidId: string; onChanged?: () => void }) {
  const { data: me } = useMe(); const [open, setOpen] = useState(false); if (!canDo(me, "vendor_pricing", "create")) return null;
  return <><Button className="vq-get" icon={<Handshake className="size-4" />} onClick={() => setOpen(true)}>Get Pricing from Vendors</Button>{open && <GetPricing bidId={bidId} onClose={() => setOpen(false)} onChanged={onChanged} />}</>;
}
