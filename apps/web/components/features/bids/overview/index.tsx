"use client";
import Link from "next/link";
import { AlertTriangle, BadgeCheck, CalendarPlus, ChevronDown, FileUp, History, Mail, MessageSquareReply, MessagesSquare, NotebookPen, Pencil, ReceiptText, Route, Send, Shuffle, Undo2, Users, UsersRound, type LucideIcon } from "lucide-react";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { REPLY_LABEL } from "@sampbidx/core";
import { Button, Field, Modal, SECTION_TONES, Skeleton, Textarea, errorText, usePopover, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { uploadFiles } from "@/lib/upload";
import { ExportMenu } from "../../desk/kit";
import { ReplyModal } from "../../FollowUps";
import { useAct } from "../../ops/bits";
import { FollowUpForm } from "../../ops/Work";
import { Commercial, Ownership } from "./Money";
import { TeamContribution } from "../../productivity/TeamContribution";
import { Card, tone } from "./parts";
import { ActivityLog, Documents } from "./Records";
import { Basic, Email, FollowUps, Outcome, Spec, Team, Time } from "./Sections";
import { Tracker } from "./Tracker";
import type { Bid360 } from "./types";

export { Banner } from "./Banner";
export const use360 = (id: string, on: boolean) => useApi<Bid360>(on ? `/bids/${id}/360` : null, { refreshInterval: 60_000 });

/** What the bid page offers this person at the moment. An action that is missing here is not shown. */
export interface Can { edit?: boolean; note?: boolean; assign?: () => void; status?: { key: string; label: string; go: () => void }[]; prepare?: boolean; revise?: () => void; approve?: () => void; send?: () => void; upload?: boolean; reply?: boolean }
type Dialog = "note" | "follow" | "reply" | null;

/** One bid at a glance. Every figure is a record of this bid; parts a person may not see are not even sent to the browser. */
export function Bid360View({ o, error, base, go, can, reload, extra }: { o: Bid360 | undefined; error: unknown; base: string; go: (tab: string) => void; can: Can; reload: () => Promise<unknown>; extra?: ReactNode }) {
  const { data: me } = useMe(); const [dlg, setDlg] = useState<Dialog>(null); const { act, busy } = useAct(); const file = useRef<HTMLInputElement>(null); const toast = useToast();
  if (error && !o) return <div role="alert" className="card flex flex-wrap items-center gap-3 p-6"><AlertTriangle className="size-5 text-(--bad)" /><span className="flex-1 text-sm">{errorText(error)}</span><Button size="sm" onClick={() => void reload()}>Try again</Button></div>;
  if (!o) return <div className="space-y-4"><Skeleton className="h-14" /><Skeleton className="h-72" /><Skeleton className="h-96" /></div>;
  const h = o.head, actions = o.see.actions; const follow = canDo(me, "follow_up_tasks", "create") && !h.archived; const done = async () => { setDlg(null); await reload(); };
  const upload = async (list: FileList | null) => { if (!list?.length || !h.rfqId) return; await act("upload", async () => { const f = await uploadFiles(list, "rfq"); await post(`/ops/rfqs/${h.rfqId}/attachments`, { ids: f.map((x) => x.id) }); await reload(); }, "Files added"); if (file.current) file.current.value = ""; };
  const up = can.upload && h.rfqId ? <Button size="sm" variant="soft" loading={busy === "upload"} icon={<FileUp className="size-4" />} onClick={() => file.current?.click()}>Upload</Button> : undefined;
  const quick: [boolean | undefined, string, LucideIcon, string, () => void][] = [
    [!!can.approve, "Approve quotation", BadgeCheck, SECTION_TONES.money, () => can.approve?.()], [!!can.send, h.sentAt ? "Send quotation again" : "Send quotation", Send, SECTION_TONES.place, () => can.send?.()], [can.prepare, "Prepare quotation", ReceiptText, SECTION_TONES.money, () => go("pricing")], [!!can.revise, "Revise quotation", Undo2, SECTION_TONES.time, () => can.revise?.()],
    [can.edit, "Edit bid", Pencil, SECTION_TONES.company, () => go("details")], [!!can.assign, h.executive ? "Reassign" : "Assign", Users, SECTION_TONES.people, () => can.assign?.()], [o.see.email, "E-mail thread", Mail, SECTION_TONES.place, () => go("emails")], [follow, "Add follow-up", CalendarPlus, "#b45309", () => setDlg("follow")], [can.reply, "Record client response", MessageSquareReply, SECTION_TONES.skills, () => setDlg("reply")],
    [can.note && !!h.rfqId, "Internal note", NotebookPen, SECTION_TONES.text, () => setDlg("note")], [can.upload && !!h.rfqId, "Upload documents", FileUp, SECTION_TONES.rules, () => file.current?.click()], [o.see.activity, "Activity history", History, SECTION_TONES.skills, () => document.getElementById("b3-activity")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })],
  ];
  // Cards that may stand on either side go where there is room, so that both columns end at about the same height.
  const left: Placed[] = [], right: Placed[] = []; const tall = (c: Placed[]) => c.reduce((a, x) => a + x[1], 0);
  if (o.commercial) left.push([1, (o.commercial.priced ? 640 : 520) + Math.min(3, o.commercial.versions.length) * 58, <Commercial key="c" d={o.commercial} go={go} i={1} />]);
  right.push([2, 430, <Time key="t" o={o} go={go} i={2} />], [3, 450, <Basic key="b" o={o} i={3} />]);
  if (o.spec) { const s = o.spec; left.push([4, 330 + s.rows.length * 75 + [s.description, s.objective, s.deliverables, s.requirements, s.instructions].filter(Boolean).length * 95, <Spec key="s" d={s} go={go} i={4} />]); }
  if (o.email) left.push([7, 260 + (o.email.quotation ? 200 : 0) + (o.email.lastReply ? 90 : 0) + (o.email.recent.length > 1 ? 40 + o.email.recent.length * 56 : 0), <Email key="e" d={o.email} go={go} i={7} />]);
  if (o.outcome) right.push([9, 420, <Outcome key="o" d={o.outcome} i={9} />]);
  if (o.see.documents) left.push([10, 330, <Documents key="d" id={h.id} go={go} upload={actions ? up : undefined} i={10} />]);
  const free: Placed[] = [];
  if (o.team) free.push([5, 400 + o.team.members.length * 60, <Team key="m" d={o.team} go={go} assign={actions ? can.assign : undefined} i={5} />]);
  if (o.ownership) free.push([6, o.commercial ? 400 : 620, <Ownership key="w" d={o.ownership} versions={!o.commercial} i={6} />]);
  if (o.followups) free.push([8, 330 + o.followups.list.length * 58 + (o.followups.response ? 90 : 0), <FollowUps key="f" d={o.followups} go={go} i={8} actions={actions && <>{follow && <Button size="sm" variant="outline" icon={<CalendarPlus className="size-4" />} onClick={() => setDlg("follow")}>Add follow-up</Button>}{can.reply && <Button size="sm" variant="outline" icon={<MessagesSquare className="size-4" />} onClick={() => setDlg("reply")}>Record client response</Button>}</>} />]);
  for (const c of free) (tall(left) < tall(right) ? left : right).push(c);
  return (
    <div className="b3 space-y-[1.1rem]">
      <input ref={file} type="file" multiple hidden aria-label="Upload documents" onChange={(e) => void upload(e.target.files)} />
      {actions && <nav aria-label="Quick actions" className="flex flex-wrap items-center gap-2">
        {quick.filter(([on]) => on).map(([, l, I, c, f]) => <button key={l} type="button" className="b3-act" style={tone(c)} disabled={l === "Upload documents" && busy === "upload"} onClick={f}><i><I className="size-4" aria-hidden /></i>{l}</button>)}
        {can.status && can.status.length > 0 && <StatusMenu items={can.status} />}
        <ExportMenu path={`/bids/${h.id}/360/summary`} query="" label="Download summary" right="bid_360_summary" />
        {h.rfqId && canUse(me, "process_guide") && <Link href={`${APP}/guide/bids/${h.rfqId}`} className="b3-act" style={tone(SECTION_TONES.place)}><i><Route className="size-4" aria-hidden /></i>Follow this bid</Link>}
        {extra}
      </nav>}
      {o.progress && <Tracker d={o.progress} i={0} />}
      <div className="b3-cols"><Column w={7} cards={left} /><Column w={5} cards={right} /></div>
      {canDo(me, "emp_contribution", "view") && <Card id="contribution" title="Team Contribution & Responsibility History" icon={UsersRound} color={SECTION_TONES.people} i={11}><TeamContribution bidId={h.id} embedded /></Card>}
      {o.see.activity && <ActivityLog id={h.id} i={12} />}
      {dlg === "note" && h.rfqId && <NoteModal rfqId={h.rfqId} onClose={() => setDlg(null)} onDone={async () => { toast({ tone: "ok", text: "Note saved" }); await done(); }} />}
      {dlg === "follow" && <FollowUpForm f={{}} bidId={h.id} rfqId={h.rfqId ?? undefined} onClose={() => setDlg(null)} onDone={done} />}
      {dlg === "reply" && <ReplyModal bidId={h.id} labels={REPLY_LABEL} onClose={() => setDlg(null)} onDone={() => void done()} />}
    </div>
  );
}
/** Place in the order, about how tall it is, and the card */
type Placed = [number, number, ReactNode];
const Column = ({ w, cards }: { w: number; cards: Placed[] }) => (cards.length ? <div className="b3-col" style={{ "--w": w } as CSSProperties}>{[...cards].sort((a, b) => a[0] - b[0]).map((c) => c[2])}</div> : null);
function StatusMenu({ items }: { items: NonNullable<Can["status"]> }) {
  const [open, setOpen] = useState(false); const { anchor, show } = usePopover(open, () => setOpen(false), 240);
  return <div ref={anchor}><button type="button" className="b3-act" style={tone(SECTION_TONES.company)} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><i><Shuffle className="size-4" aria-hidden /></i>Update status<ChevronDown className="size-3.5" aria-hidden /></button>{show(<div role="menu" className="scroll-thin max-h-80 overflow-y-auto p-1.5">{items.map((s) => <button key={s.key} role="menuitem" type="button" className="block w-full rounded-lg px-3 py-2 text-start text-sm font-semibold hover:bg-(--surface-2)" onClick={() => { setOpen(false); s.go(); }}>{s.label}</button>)}</div>)}</div>;
}
function NoteModal({ rfqId, onClose, onDone }: { rfqId: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [text, setText] = useState(""); const { act, busy } = useAct();
  return <Modal open onClose={onClose} title="Internal note" text="Clients and vendors never see it." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!text.trim()} loading={busy === "note"} onClick={() => act("note", async () => { await post(`/ops/rfqs/${rfqId}/notes`, { kind: "COMMENT", text, recipientIds: [] }); await onDone(); })}>Save</Button></>}><Field label="Note"><Textarea rows={5} autoFocus value={text} onChange={(e) => setText(e.target.value)} /></Field></Modal>;
}
