"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCheck, CornerUpLeft, FileText, Forward, MessagesSquare, Paperclip, Plus, Search, Send, Settings2, Users, X } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Toggle, errorText, useToast } from "@/components/ui";
import { ApiError, post, put } from "@/lib/api";
import { openConnect, useConnect } from "@/lib/connect";
import { useApi, useMe, canUse } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { useRealtime } from "@/lib/realtime";
import { fileUrl, fmtSize, uploadFiles, type UploadedFile } from "@/lib/upload";
import { ROLE_LABEL, type Role } from "@/lib/people";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";

interface Conv { id: string; kind: string; bidId: string | null; title: string; members: { id: string; name: string; online: boolean }[]; lastMessage: { body: string; at: string; author: string; authorId: string } | null; unread: number; lastMessageAt: string }
interface Msg { id: string; authorId: string; author: string; body: string; deleted: boolean; createdAt: string; forwarded: boolean; replyTo: { id: string; author: string; body: string } | null; attachments: UploadedFile[] }
interface Thread { conversation: { id: string; kind: string; title: string | null; members: { id: string; name: string; lastReadAt: string | null; online: boolean }[] }; messages: Msg[] }
interface Contact { id: string; name: string; title: string | null; team: string | null; online: boolean; role: Role }
interface Policy { memberCanMessageSuper: boolean; memberCanCreateGroups: boolean; adminCanCreateGroups: boolean; crossTeamMembers: boolean }

const KIND_LABEL: Record<string, string> = { DIRECT: "Direct", GROUP: "Group", BID: "Bid", PROJECT: "Project" };

function Avatar({ name, online, size = 9 }: { name: string; online?: boolean; size?: number }) {
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <span className="relative shrink-0">
      <span className={cx("grid place-items-center rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-xs font-bold text-(--accent-ink)", size === 9 ? "size-9" : "size-7 text-[0.65rem]")}>{initials || "?"}</span>
      {online !== undefined && <span className={cx("absolute -bottom-0.5 -end-0.5 size-3 rounded-full border-2 border-(--surface-solid)", online ? "bg-emerald-500" : "bg-slate-400")} title={online ? "Online" : "Offline"} />}
    </span>
  );
}

/** SAMPBIDX team chat for everyone in the organisation. */
export function WorkspaceChat() {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const sp = useSearchParams();
  const { data: me } = useMe();
  const { data: convs, mutate: reloadConvs } = useApi<Conv[]>("/chat/conversations", { refreshInterval: 20_000 });
  const [active, setActive] = useState<string | null>(sp.get("c"));
  const { data: thread, mutate: reloadThread } = useApi<Thread>(active ? `/chat/conversations/${active}/messages` : null, { refreshInterval: 15_000 });
  const [filter, setFilter] = useState("");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [reply, setReply] = useState<Msg | null>(null);
  const [forward, setForward] = useState<Msg | null>(null);
  const [typing, setTyping] = useState<{ name: string; until: number } | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const lastTyping = useRef(0);
  const { status, on } = useConnect();
  // SampConnect is the chat now: what was written here stays to read.
  const moved = status?.teamChatOpen === false;
  const canSend = canUse(me, "workspace_chat", "edit") && !moved;

  useEffect(() => { if (!active && convs?.length) setActive(convs[0].id); }, [convs, active]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [thread?.messages.length, active]);
  useEffect(() => {
    if (!active || !thread) return;
    const c = convs?.find((x) => x.id === active);
    if (c?.unread) post(`/chat/conversations/${active}/read`).then(() => reloadConvs());
  }, [active, thread, convs, reloadConvs]);
  useEffect(() => { if (!typing) return; const i = setTimeout(() => setTyping(null), Math.max(0, typing.until - Date.now())); return () => clearTimeout(i); }, [typing]);

  useRealtime("chat", (d) => {
    const e = d as { conversationId: string };
    reloadConvs();
    if (e.conversationId === active) { reloadThread(); post(`/chat/conversations/${active}/read`); }
    setTyping(null);
  });
  useRealtime("chat.read", (d) => { if ((d as { conversationId: string }).conversationId === active) reloadThread(); });
  useRealtime("chat.typing", (d) => { const e = d as { conversationId: string; name: string }; if (e.conversationId === active) setTyping({ name: e.name, until: Date.now() + 4000 }); });

  const select = (id: string) => { setActive(id); setReply(null); router.replace(`?c=${id}`, { scroll: false }); };
  const onType = (v: string) => {
    setText(v);
    if (active && Date.now() - lastTyping.current > 2500) { lastTyping.current = Date.now(); post(`/chat/conversations/${active}/typing`).catch(() => {}); }
  };
  const send = async () => {
    if (!active || (!text.trim() && !files.length)) return;
    setBusy(true);
    try {
      await post(`/chat/conversations/${active}/messages`, { body: text, replyToId: reply?.id, attachmentIds: files.map((f) => f.id) });
      setText(""); setFiles([]); setReply(null);
      reloadThread(); reloadConvs();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  };
  const attach = async (list: FileList | null) => {
    if (!list?.length) return;
    try { setFiles([...files, ...(await uploadFiles(list, "chat"))]); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };

  const shown = (convs ?? []).filter((c) => c.title.toLowerCase().includes(filter.toLowerCase()));
  const cur = convs?.find((c) => c.id === active);
  const others = thread?.conversation.members.filter((m) => m.id !== me?.id) ?? [];
  const lastMine = [...(thread?.messages ?? [])].reverse().find((m) => m.authorId === me?.id);
  const seenBy = lastMine ? others.filter((m) => m.lastReadAt && new Date(m.lastReadAt) >= new Date(lastMine.createdAt)) : [];

  return (
    <div className="space-y-4">
      <PageHeader title={t("nav.chat")} subtitle="Direct, group, bid and project conversations with the people you work with."
        actions={<>
          <Button variant="soft" icon={<Search className="size-4" />} onClick={() => setSearchOpen(true)}>{t("btn.search")}</Button>
          {me?.level === "super" && !moved && <Button variant="soft" icon={<Settings2 className="size-4" />} onClick={() => setPolicyOpen(true)}>Chat rules</Button>}
          {canSend && <Button icon={<Plus className="size-4" />} onClick={() => setNewOpen(true)}>{t("btn.new")}</Button>}
        </>} />
      {moved && <div role="status" className="card flex flex-wrap items-center gap-3 p-4 text-sm"><MessagesSquare className="size-5 text-(--accent)" /><p className="min-w-52 flex-1">Team Chat has moved to SampConnect. Your old conversations stay here to read.</p>{on && <Button size="sm" onClick={() => openConnect()}>Open SampConnect</Button>}</div>}
      <div className="card grid h-[calc(100vh-240px)] min-h-[520px] overflow-hidden md:grid-cols-[320px_1fr]">
        <aside className="flex min-h-0 flex-col border-e">
          <div className="border-b p-3"><Input placeholder="Filter conversations" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
          <ul className="flex-1 overflow-y-auto scroll-thin">
            {shown.map((c) => {
              const other = c.members.find((m) => m.id !== me?.id);
              return (
                <li key={c.id}>
                  <button onClick={() => select(c.id)} className={cx("flex w-full items-center gap-3 border-b px-3 py-3 text-start transition hover:bg-(--surface-2)", active === c.id && "bg-(--surface-2)")}>
                    {c.kind === "DIRECT" && other ? <Avatar name={other.name} online={other.online} /> : <span className="grid size-9 place-items-center rounded-full bg-(--surface-2) text-(--accent)"><Users className="size-4" /></span>}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2"><span className="truncate font-semibold">{c.title}</span>{c.kind !== "DIRECT" && <Badge>{KIND_LABEL[c.kind]}</Badge>}</span>
                      <span className="block truncate text-xs muted">{c.lastMessage ? `${c.lastMessage.authorId === me?.id ? "You" : c.lastMessage.author}: ${c.lastMessage.body || "📎 file"}` : "No messages yet"}</span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <span className="text-[0.65rem] muted">{c.lastMessage ? timeAgo(c.lastMessage.at) : ""}</span>
                      {c.unread > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-(--accent) px-1.5 text-[0.65rem] font-bold text-(--accent-ink)">{c.unread}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
            {convs && !shown.length && <li className="p-6 text-center text-sm muted">{moved ? "No conversations" : "No conversations yet. Start one with “New”."}</li>}
          </ul>
        </aside>
        <section className="flex min-h-0 flex-col">
          {!thread ? <Empty icon={<MessagesSquare className="size-6" />} title="Choose a conversation" text={moved ? undefined : "Or start a new one with someone in your team."} /> : (
            <>
              <div className="flex items-center gap-3 border-b px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold">{cur?.title ?? thread.conversation.title}</div>
                  <div className="flex flex-wrap gap-x-3 text-xs muted">{thread.conversation.members.map((m) => <span key={m.id} className="flex items-center gap-1"><span className={cx("size-1.5 rounded-full", m.online ? "bg-emerald-500" : "bg-slate-400")} />{m.id === me?.id ? "You" : m.name}</span>)}</div>
                </div>
                {cur && cur.kind !== "DIRECT" && <Badge tone="accent">{KIND_LABEL[cur.kind]}</Badge>}
              </div>
              <div className="flex-1 space-y-3 overflow-y-auto p-4 scroll-thin">
                {thread.messages.map((m) => {
                  const mine = m.authorId === me?.id;
                  return (
                    <div key={m.id} className={cx("group flex gap-2", mine && "flex-row-reverse")}>
                      {!mine && <Avatar name={m.author ?? "?"} size={7} />}
                      <div className={cx("max-w-[75%]", mine && "items-end text-end")}>
                        <div className="mb-0.5 text-[0.68rem] muted">{mine ? "You" : m.author} · {fmtDateTime(m.createdAt)}</div>
                        <div className={cx("inline-block rounded-2xl px-3.5 py-2 text-start text-sm", mine ? "bubble-me rounded-se-sm" : "bubble-them rounded-ss-sm")}>
                          {m.forwarded && <div className="mb-1 flex items-center gap-1 text-[0.68rem] italic opacity-80"><Forward className="size-3" />Forwarded</div>}
                          {m.replyTo && <div className="mb-1.5 rounded-lg border-s-4 border-current/40 bg-black/10 px-2 py-1 text-xs opacity-90"><b>{m.replyTo.author}</b>: {m.replyTo.body}</div>}
                          {m.deleted ? <i className="opacity-70">Message deleted</i> : <span data-no-translate className="whitespace-pre-wrap break-words">{m.body}</span>}
                          {m.attachments.map((f) => <a key={f.id} href={fileUrl(f.id)} className="mt-1.5 flex items-center gap-2 rounded-lg bg-black/10 px-2 py-1.5 text-xs font-semibold"><FileText className="size-4" />{f.name}<span className="opacity-70">{fmtSize(f.size)}</span></a>)}
                        </div>
                        {!m.deleted && canSend && (
                          <div className={cx("mt-0.5 flex gap-2 text-[0.7rem] opacity-0 transition group-hover:opacity-100", mine && "justify-end")}>
                            <button onClick={() => setReply(m)} className="flex items-center gap-1 muted hover:text-(--accent)"><CornerUpLeft className="size-3" />{t("btn.reply")}</button>
                            <button onClick={() => setForward(m)} className="flex items-center gap-1 muted hover:text-(--accent)"><Forward className="size-3" />{t("btn.forward")}</button>
                          </div>
                        )}
                        {lastMine?.id === m.id && seenBy.length > 0 && <div className="mt-0.5 flex items-center justify-end gap-1 text-[0.68rem] text-(--accent)"><CheckCheck className="size-3.5" />Seen{others.length > 1 ? ` by ${seenBy.map((s) => s.name.split(" ")[0]).join(", ")}` : ""}</div>}
                      </div>
                    </div>
                  );
                })}
                {!thread.messages.length && <p className="py-10 text-center text-sm muted">Say hello 👋</p>}
                <div ref={endRef} />
              </div>
              <div className="h-5 px-4 text-xs muted">{typing && <span className="flex items-center gap-1">{t("msg.typing", { name: typing.name })}<span className="typing-dot">•</span><span className="typing-dot" style={{ animationDelay: ".2s" }}>•</span><span className="typing-dot" style={{ animationDelay: ".4s" }}>•</span></span>}</div>
              {canSend ? (
                <div className="border-t p-3">
                  {reply && <div className="mb-2 flex items-center gap-2 rounded-lg bg-(--surface-2) px-3 py-1.5 text-xs"><CornerUpLeft className="size-3.5 text-(--accent)" /><span className="flex-1 truncate"><b>{reply.author}</b>: {reply.body}</span><button onClick={() => setReply(null)} aria-label="Cancel reply"><X className="size-3.5" /></button></div>}
                  {!!files.length && <div className="mb-2 flex flex-wrap gap-2">{files.map((f) => <span key={f.id} className="flex items-center gap-1 rounded-full bg-(--surface-2) px-2 py-1 text-xs">{f.name}<button onClick={() => setFiles(files.filter((x) => x.id !== f.id))} aria-label="Remove"><X className="size-3" /></button></span>)}</div>}
                  <div className="flex items-end gap-2">
                    <label className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-(--radius-sm) border hover:border-(--accent)" title={t("btn.attach")}><Paperclip className="size-4" /><input type="file" multiple className="hidden" onChange={(e) => { attach(e.target.files); e.target.value = ""; }} /></label>
                    <textarea value={text} onChange={(e) => onType(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} rows={1} placeholder="Write a message. Enter to send, Shift+Enter for a new line." className="inp max-h-40 min-h-10 flex-1 resize-none" />
                    <Button onClick={send} loading={busy} icon={<Send className="size-4" />} aria-label={t("btn.send")}>{t("btn.send")}</Button>
                  </div>
                </div>
              ) : <p className="border-t p-3 text-center text-xs muted">{moved ? "This conversation can only be read." : "You can read conversations. A Super Admin has not given you permission to send messages."}</p>}
            </>
          )}
        </section>
      </div>
      <NewConversation open={newOpen} onClose={() => setNewOpen(false)} onCreated={(id) => { setNewOpen(false); reloadConvs(); select(id); }} />
      <ForwardModal msg={forward} convs={convs ?? []} onClose={() => setForward(null)} onDone={(id) => { setForward(null); reloadConvs(); select(id); }} />
      {me?.level === "super" && <PolicyModal open={policyOpen} onClose={() => setPolicyOpen(false)} />}
      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} onPick={(id) => { setSearchOpen(false); select(id); }} />
    </div>
  );
}

function NewConversation({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { data: contacts } = useApi<Contact[]>(open ? "/chat/contacts" : null);
  const toast = useToast();
  const [group, setGroup] = useState(false);
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const list = (contacts ?? []).filter((c) => `${c.name} ${c.team ?? ""} ${ROLE_LABEL[c.role]}`.toLowerCase().includes(q.toLowerCase()));
  const start = async (userId?: string) => {
    try {
      const c = await post<{ id: string }>("/chat/conversations", group ? { kind: "GROUP", title, userIds: picked } : { kind: "DIRECT", userId });
      setPicked([]); setTitle(""); setGroup(false);
      onCreated(c.id);
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  return (
    <Modal open={open} onClose={onClose} title="New conversation"
      footer={group ? <Button disabled={!title.trim() || !picked.length} onClick={() => start()}>Create group</Button> : undefined}>
      <div className="mb-3 flex items-center justify-between rounded-(--radius-sm) border px-3 py-2 text-sm"><span>Group conversation</span><Toggle checked={group} onChange={setGroup} label="Group" /></div>
      {group && <Field label="Group name" className="mb-3"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example: APAC pricing" /></Field>}
      <Input placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} className="mb-2" />
      <p className="mb-2 text-xs muted">Only people you are allowed to message are listed. Your Super Admin sets these rules.</p>
      <ul className="max-h-80 divide-y overflow-y-auto rounded-(--radius-sm) border scroll-thin">
        {list.map((c) => (
          <li key={c.id}>
            <button onClick={() => (group ? setPicked(picked.includes(c.id) ? picked.filter((x) => x !== c.id) : [...picked, c.id]) : start(c.id))} className="flex w-full items-center gap-3 px-3 py-2.5 text-start hover:bg-(--surface-2)">
              <Avatar name={c.name} online={c.online} />
              <span className="flex-1"><b className="block text-sm">{c.name}</b><span className="text-xs muted">{[c.title, ROLE_LABEL[c.role], c.team].filter(Boolean).join(" · ")}</span></span>
              {group && <input type="checkbox" readOnly checked={picked.includes(c.id)} className="size-4 accent-(--accent)" />}
            </button>
          </li>
        ))}
        {contacts && !list.length && <li className="p-4 text-center text-sm muted">Nobody to show</li>}
      </ul>
    </Modal>
  );
}

function ForwardModal({ msg, convs, onClose, onDone }: { msg: Msg | null; convs: Conv[]; onClose: () => void; onDone: (id: string) => void }) {
  const toast = useToast();
  return (
    <Modal open={!!msg} onClose={onClose} title="Forward message">
      <p className="mb-3 rounded-lg bg-(--surface-2) p-3 text-sm">{msg?.body}</p>
      <ul className="max-h-72 divide-y overflow-y-auto rounded-(--radius-sm) border">
        {convs.map((c) => <li key={c.id}><button className="w-full px-3 py-2.5 text-start text-sm hover:bg-(--surface-2)" onClick={async () => { try { await post(`/chat/messages/${msg!.id}/forward`, { conversationId: c.id }); onDone(c.id); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>{c.title}</button></li>)}
      </ul>
    </Modal>
  );
}

function SearchModal({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const { data } = useApi<{ id: string; conversationId: string; conversation: string; body: string; author: string; at: string }[]>(open && q.trim().length >= 2 ? `/chat/search?q=${encodeURIComponent(q)}` : null);
  return (
    <Modal open={open} onClose={onClose} title="Search messages">
      <Input autoFocus placeholder="At least 2 letters" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="mt-3 max-h-80 divide-y overflow-y-auto">
        {data?.map((r) => <li key={r.id}><button onClick={() => onPick(r.conversationId)} className="w-full px-2 py-2 text-start text-sm hover:bg-(--surface-2)"><div className="text-xs muted">{r.conversation} · {r.author} · {fmtDateTime(r.at)}</div><div>{r.body}</div></button></li>)}
        {data && !data.length && <li className="py-6 text-center text-sm muted">No messages found</li>}
      </ul>
    </Modal>
  );
}

function PolicyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, mutate } = useApi<Policy>(open ? "/chat/policy" : null);
  const toast = useToast();
  const [p, setP] = useState<Policy | null>(null);
  useEffect(() => { if (data) setP(data); }, [data]);
  const rows: [keyof Policy, string, string][] = [
    ["memberCanMessageSuper", "Members can message Super Admins", "Otherwise Members talk to their own team and its Admins only."],
    ["crossTeamMembers", "Members can message sister teams", "Teams under the same parent team."],
    ["adminCanCreateGroups", "Admins can create group conversations", ""],
    ["memberCanCreateGroups", "Members can create group conversations", ""],
  ];
  return (
    <Modal open={open} onClose={onClose} title="Team Chat rules" footer={<Button onClick={async () => { try { await put("/chat/policy", p); mutate(); toast({ tone: "ok", text: "Chat rules saved" }); onClose(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Save rules</Button>}>
      <p className="mb-3 text-sm muted">Admins always reach the teams they look after. Members always reach their own team and its Admins. People need the Team Chat feature to appear at all.</p>
      <div className="divide-y">{p && rows.map(([k, label, hint]) => <div key={k} className="flex items-center justify-between gap-4 py-3"><div><div className="text-sm font-semibold">{label}</div>{hint && <div className="text-xs muted">{hint}</div>}</div><Toggle checked={p[k]} onChange={(v) => setP({ ...p, [k]: v })} label={label} /></div>)}</div>
    </Modal>
  );
}

/** Opens (or creates) the conversation for a bid or project, then jumps to the chat page. */
export function useOpenContextChat(base: string) {
  const router = useRouter();
  const toast = useToast();
  return useMemo(() => async (kind: "BID" | "PROJECT", bidId: string) => {
    try { const r = await post<{ id: string }>("/chat/context", { kind, bidId }); router.push(`${base}/chat?c=${r.id}`); }
    catch (e) {
      const moved = e instanceof ApiError && e.body.code === "TEAM_CHAT_MOVED";
      toast({ tone: moved ? "info" : "bad", text: errorText(e) });
      if (moved) openConnect();
    }
  }, [base, router, toast]);
}
