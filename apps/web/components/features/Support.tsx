"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Crown, Download, LifeBuoy, Mail, MessagesSquare, Search, UserPlus, X } from "lucide-react";
import { Badge, Button, Empty, Modal, PageHeader, Skeleton, errorText, useToast } from "@/components/ui";
import { del, post } from "@/lib/api";
import { openConnect } from "@/lib/connect";
import { cx } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { ROLE_LABEL, ROLE_TONE, type Role } from "@/lib/people";
import { APP } from "@/lib/routing";
import { useChatTab } from "./SampConnect";

interface Person { id: string; name: string; title: string | null; role: Role; primary?: boolean; off?: boolean }
interface Support { state: "OFF" | "PENDING" | "READY" | "FAILED"; message: string | null; allowed: boolean; canAdd: boolean; people: Person[]; supportEmail: string | null; oldTickets: number }
const PATH = "/support/chat";

const Face = ({ name }: { name: string }) => <span aria-hidden data-no-translate className="grid size-9 shrink-0 place-items-center rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-xs font-bold text-(--accent-ink)">{name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}</span>;
const Archive = ({ href, text }: { href: string; text: string }) => (
  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4 text-sm">
    <span className="min-w-52 flex-1"><b className="font-semibold">Earlier support tickets</b><span className="block muted">{text}</span></span>
    <a href={href} className="inline-flex min-h-10 items-center gap-2 font-semibold text-(--accent)"><Download className="size-4" />Download</a>
  </div>
);

/** Overview > Messages > Help and support: the SampConnect chat of this organisation with the SampBidx team. */
export function SupportChat() {
  const t = useT(), router = useRouter(), params = useSearchParams(), toast = useToast();
  const { data: s, mutate, error } = useApi<Support>(PATH, { dedupingInterval: 0 });
  const [adding, setAdding] = useState(false);
  const usable = !!s && s.allowed && s.state !== "OFF";
  // The button on the "plan has ended" card leads here and straight into the chat
  const wanted = useRef(params.get("open") === "1");
  useEffect(() => {
    if (!wanted.current || !s) return;
    wanted.current = false;
    router.replace(`${APP}/support`, { scroll: false });
    if (usable) openConnect({ support: true });
  }, [s, usable, router]);
  const remove = async (p: Person) => {
    try { await mutate(await del<Support>(`${PATH}/people/${p.id}`), { revalidate: false }); toast({ tone: "ok", text: "Removed here. Remove them from the member list of the chat as well." }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  const header = <PageHeader title={t("nav.support")} subtitle="Talk to the SampBidx team in SampConnect about any question or problem." />;
  if (error && !s) return <div>{header}<div className="card"><Empty icon={<LifeBuoy className="size-7" />} title="Help and support is not available" text={errorText(error)} /></div></div>;
  if (!s) return <div>{header}<Skeleton className="h-64" /></div>;
  return (
    <div>
      {header}
      <div className="grid items-start gap-4 lg:grid-cols-[1.1fr_1fr]">
        <section className="card p-6" aria-label="Chat with the SampBidx team">
          <span className="grid size-12 place-items-center rounded-2xl bg-(--accent) text-(--accent-ink)"><MessagesSquare className="size-6" aria-hidden /></span>
          <h2 className="mt-4 text-lg font-bold">Chat with the SampBidx team</h2>
          {!s.allowed ? <p className="mt-1 text-sm muted">Your Super Admins talk to the SampBidx team for your organisation. Ask one of them to add you to the chat.</p>
            : s.state === "OFF" ? <p className="mt-1 text-sm muted">{s.message ?? "SampConnect is not turned on for your organisation."}</p>
            : <p className="mt-1 text-sm muted">Messages, files and calls in one chat. It stays open when your plan has ended.</p>}
          <div className="mt-5 flex flex-wrap gap-3">
            {usable && <Button icon={<MessagesSquare className="size-4" />} onClick={() => openConnect({ support: true })}>Open chat</Button>}
            {s.supportEmail && !usable && s.allowed && <a className="inline-flex min-h-10 items-center gap-2 font-semibold text-(--accent)" href={`mailto:${s.supportEmail}`}><Mail className="size-4" /><span data-no-translate>{s.supportEmail}</span></a>}
          </div>
        </section>
        {s.allowed && (
          <section className="card overflow-hidden" aria-label="People in this chat">
            <div className="flex items-center gap-3 border-b px-4 py-3"><h2 className="flex-1 font-bold">People in this chat</h2>{s.canAdd && usable && <Button size="sm" variant="soft" icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>Add people</Button>}</div>
            <ul className="divide-y">
              <li className="flex items-center gap-3 px-4 py-3"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-(--surface-2) text-(--accent)"><LifeBuoy className="size-4" aria-hidden /></span><div><div className="text-sm font-semibold">SampBidx team</div><div className="text-xs muted">Answers your questions</div></div></li>
              {s.people.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                  <Face name={p.name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-sm font-semibold" data-no-translate>{p.name}</span><Badge tone={ROLE_TONE[p.role]}>{ROLE_LABEL[p.role]}</Badge>{p.primary && <Badge tone="warn"><Crown className="size-3" />Primary</Badge>}</div>
                    {p.off ? <div className="text-xs text-(--warn)">SampConnect is turned off for this person</div> : p.title && <div className="truncate text-xs muted" data-no-translate>{p.title}</div>}
                  </div>
                  {s.canAdd && p.role !== "SUPER_ADMIN" && <Button size="sm" variant="ghost" icon={<X className="size-4" />} aria-label={`Remove ${p.name}`} title="Remove" onClick={() => void remove(p)} />}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {s.oldTickets > 0 && <div className="mt-6"><Archive href="/api/support/archive" text="They are kept and can be downloaded as a file." /></div>}
      {adding && <AddPeople onClose={() => setAdding(false)} onAdded={(x) => void mutate(x, { revalidate: false })} />}
    </div>
  );
}

function AddPeople({ onClose, onAdded }: { onClose: () => void; onAdded: (s: Support) => void }) {
  const toast = useToast();
  const { data } = useApi<Person[]>(`${PATH}/candidates`, { dedupingInterval: 0 });
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const rows = (data ?? []).filter((p) => `${p.name} ${p.title ?? ""} ${ROLE_LABEL[p.role]}`.toLowerCase().includes(q.trim().toLowerCase()));
  const add = async () => {
    setBusy(true);
    try { onAdded(await post<Support>(`${PATH}/people`, { userIds: picked })); toast({ tone: "ok", text: "Added to the chat" }); onClose(); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Add people to the chat" footer={<Button disabled={!picked.length} loading={busy} onClick={add}>Add to the chat</Button>}>
      <p className="mb-3 text-sm muted">They see the whole chat with the SampBidx team, also earlier messages.</p>
      <div className="flex items-center gap-2 border-b px-1 pb-2"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, job title or role" aria-label="Search people" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></div>
      {!data ? <Skeleton className="mt-3 h-40" /> : !rows.length ? <p className="py-8 text-center text-sm muted">{data.length ? "No one matches this search." : "Everyone is in the chat already."}</p> : (
        <ul className="scroll-thin max-h-[45vh] divide-y overflow-y-auto">
          {rows.map((p) => {
            const on = picked.includes(p.id);
            return (
              <li key={p.id}>
                <label className={cx("flex cursor-pointer items-center gap-3 px-2 py-2.5", on && "bg-(--surface-2)")}>
                  <input type="checkbox" className="size-4 accent-(--accent)" checked={on} onChange={() => setPicked(on ? picked.filter((x) => x !== p.id) : [...picked, p.id])} />
                  <Face name={p.name} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold" data-no-translate>{p.name}</span>{p.title && <span className="block truncate text-xs muted" data-no-translate>{p.title}</span>}</span>
                  <Badge tone={ROLE_TONE[p.role]}>{ROLE_LABEL[p.role]}</Badge>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

interface Client { id: string; name: string; started: boolean; unread: number; added: number; state: "READY" | "OFF" | "OWN" | "FAILED"; error: string | null }
const WHY: Partial<Record<Client["state"], string>> = { OFF: "SampConnect is taken away from this client", OWN: "This client uses its own SampConnect" };

/** Console > Help & Support: the support chat of every client. The messages themselves are only in SampConnect. */
export function SupportInbox() {
  const t = useT();
  const { data, mutate, error } = useApi<{ on: boolean; clients: Client[]; oldTickets: number }>("/console/support/chats", { refreshInterval: 30_000 });
  const { go, busy } = useChatTab();
  const [q, setQ] = useState("");
  const rows = (data?.clients ?? []).filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()));
  const header = <PageHeader title={t("nav.supportInbox")} subtitle="One SampConnect chat with every client: its Super Admins, the people they added and all Console Admins." />;
  if (error && !data) return <div>{header}<div className="card"><Empty icon={<LifeBuoy className="size-7" />} title="Help and support is not available" text={errorText(error)} /></div></div>;
  if (!data) return <div>{header}<Skeleton className="h-64" /></div>;
  return (
    <div className="space-y-4">
      {header}
      {!data.on && <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4 text-sm"><span className="flex-1">SampConnect is not set up or is turned off for everyone, so no chat can open.</span><Link href="/console/permissions?tab=sampconnect" className="font-semibold text-(--accent)">Open settings</Link></div>}
      <section className="card overflow-hidden" aria-label="Clients">
        <div className="flex items-center gap-2 border-b px-4 py-3"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" aria-label="Search clients" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></div>
        {!rows.length ? <Empty icon={<LifeBuoy className="size-7" />} title="No clients here" text={q ? "No one matches this search." : "Clients appear here once they are created."} /> : (
          <ul className="divide-y">
            {rows.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Face name={c.name} />
                <div className="min-w-40 flex-1">
                  <div className={cx("truncate", c.unread ? "font-bold" : "font-semibold")} data-no-translate>{c.name}</div>
                  <div className="text-xs muted">{WHY[c.state] ?? (c.state === "FAILED" ? <span className="text-(--bad)" data-no-translate>{c.error}</span> : c.started ? "Chat started" : "No messages yet")}</div>
                </div>
                {c.unread > 0 && <Badge tone="accent">{c.unread} unread</Badge>}
                <Button size="sm" variant={c.unread ? "primary" : "soft"} icon={<MessagesSquare className="size-3.5" />} aria-label={`Open chat with ${c.name}`} disabled={!data.on || c.state === "OFF" || c.state === "OWN" || (!!busy && busy !== c.id)} loading={busy === c.id} onClick={() => void go(c.id, `/console/support/${c.id}/open`, {}, () => void mutate())}>Open chat</Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="text-xs muted">Unread counts are refreshed every few minutes. The Console never sees message texts here.</p>
      {data.oldTickets > 0 && <Archive href="/api/console/support/archive" text="All tickets of all clients from before SampConnect, as a file." />}
    </div>
  );
}
