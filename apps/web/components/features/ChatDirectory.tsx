"use client";
import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Building2, Crown, MessageCircle, Search, ShieldCheck, Users } from "lucide-react";
import { Badge, Button, Empty, PageHeader, Skeleton } from "@/components/ui";
import { cx } from "@/lib/format";
import { useApi, useMe } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { ROLE_LABEL, ROLE_TONE, type Role } from "@/lib/people";
import { APP } from "@/lib/routing";
import { openConnect, useConnect } from "@/lib/connect";
import { useChatTab } from "./SampConnect";

type Account = "LINKED" | "NO_ACCOUNT" | "NOT_CHECKED" | "NO_ACCESS" | "NOT_ACTIVATED";
interface Person { id: string; name: string; title: string | null; role: Role; primary: boolean; team: string | null; account: Account }
interface Group { kind: "organisation" | "admins" | "team"; id: string | null; name: string; people: number }
interface Directory { connected: boolean; groupsReady: boolean; canOpen: boolean; myAccount: Account; people: Person[]; groups: Group[] }

const ROLES: [Role, string][] = [["SUPER_ADMIN", "Super Admins"], ["ADMIN", "Admins"], ["MEMBER", "Members"]];
/** Why a person cannot be messaged, or what to know before trying. */
const NOTE: Partial<Record<Account, string>> = { NO_ACCOUNT: "No SAMPCONNECT account", NO_ACCESS: "No SAMPCONNECT access", NOT_ACTIVATED: "Not activated yet" };
const GROUP: Record<Group["kind"], { icon: ReactNode; text: string }> = {
  organisation: { icon: <Building2 className="size-5" />, text: "Everyone in the organisation" },
  admins: { icon: <ShieldCheck className="size-5" />, text: "Super Admins and Admins" },
  team: { icon: <Users className="size-5" />, text: "The team and its Admins" },
};
const PATH = "/integrations/sampconnect/directory";

/** Overview > Messages > Chat directory: everyone this person may message in SAMPCONNECT, by role, and their group chats. */
export function ChatDirectory() {
  const t = useT();
  const { data: me } = useMe();
  const { data, mutate, error } = useApi<Directory>(PATH);
  const { go, busy } = useChatTab();
  // With SampConnect in every page, accounts are made automatically and a chat opens in the panel.
  const { on: panel } = useConnect();
  const [role, setRole] = useState<Role | null>(null);
  const [text, setText] = useState("");
  const q = text.trim().toLowerCase();
  const found = useMemo(() => (data?.people ?? []).filter((p) => !q || `${p.name} ${p.title ?? ""} ${p.team ?? ""}`.toLowerCase().includes(q)), [data, q]);
  const open = (key: string, body: object) => void go(key, `${PATH}/open`, body, () => void mutate());
  const isSuper = me?.level === "super";
  const header = <PageHeader title={t("nav.chatDirectory")} subtitle={panel ? "Message the people of your organisation in SampConnect, without leaving the page." : "Message the people of your organisation in SAMPCONNECT. Chats open in a new tab, already signed in."} />;

  if (error) return <div>{header}<div className="card"><Empty icon={<MessageCircle className="size-7" />} title="The chat directory is not available" text="Try again in a moment." /></div></div>;
  if (!data) return <div>{header}<div className="space-y-3"><Skeleton className="h-28" /><Skeleton className="h-64" /></div></div>;
  const usable = data.connected && data.canOpen;
  return (
    <div>
      {header}
      {!data.connected && !panel && <Notice text={isSuper ? "SAMPCONNECT is not connected. Connect it to open chats from here." : "SAMPCONNECT is not connected yet. Ask a Super Admin to connect it."} link={isSuper} />}
      {data.connected && !data.canOpen && !panel && <Notice text="You can see the directory but not open chats. Ask an administrator for edit access to SAMPCONNECT." />}
      {usable && !panel && data.myAccount === "NO_ACCOUNT" && <Notice text="You have no SAMPCONNECT account with the same email. Ask the SAMPCONNECT administrator to invite you." />}
      {usable && !data.groupsReady && <Notice text={isSuper ? "Group chats are off until you confirm, in the SAMPCONNECT settings, that new record channels are private." : "Group chats are off until a Super Admin confirms in the SAMPCONNECT settings that they are private."} link={isSuper} />}

      <h2 className="mb-3 mt-2 font-bold">Group chats</h2>
      <div className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {data.groups.map((g) => {
          const key = `${g.kind}:${g.id}`;
          return (
            <div key={key} className="card flex items-center gap-3 p-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-(--surface-2) text-(--accent)">{GROUP[g.kind].icon}</span>
              <div className="min-w-0 flex-1">
                {g.kind === "team" ? <div className="truncate font-semibold" data-no-translate>{g.name}</div> : <div className="font-semibold">{GROUP[g.kind].text}</div>}
                {g.kind === "team" ? <div className="text-xs muted">{GROUP.team.text}</div> : <div className="truncate text-xs muted" data-no-translate>{g.name}</div>}
                <div className="text-xs muted"><span className="tabular-nums">{g.people}</span> <span>{g.people === 1 ? "person" : "people"}</span></div>
              </div>
              <Button size="sm" variant="soft" icon={<MessageCircle className="size-4" />} disabled={!usable || !data.groupsReady || (!!busy && busy !== key)} loading={busy === key} onClick={() => open(key, g.kind === "team" ? { kind: g.kind, id: g.id } : { kind: g.kind })}>Open chat</Button>
            </div>
          );
        })}
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
          <div role="group" aria-label="Role" className="flex flex-wrap gap-1">
            {([[null, "Everyone"], ...ROLES] as [Role | null, string][]).map(([k, l]) => (
              <button key={l} aria-pressed={role === k} onClick={() => setRole(k)} className={cx("flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold", role === k ? "bg-(--accent) text-(--accent-ink)" : "muted hover:bg-(--surface-2)")}><span>{l}</span><span className="text-xs font-normal tabular-nums">{k ? found.filter((p) => p.role === k).length : found.length}</span></button>
            ))}
          </div>
          <div className="flex min-w-52 flex-1 items-center gap-2"><Search className="size-4 muted" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, job title or team" aria-label="Search people" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></div>
        </div>
        {!found.some((p) => !role || p.role === role) ? <Empty icon={<Users className="size-7" />} title="Nobody here" text={q ? "No one matches this search." : "The people you may message appear here."} /> : ROLES.filter(([r]) => (!role || r === role) && found.some((p) => p.role === r)).map(([r, label]) => (
          <section key={r} aria-label={label}>
            <h3 className="border-b bg-(--surface-2) px-4 py-2 text-xs font-bold uppercase tracking-wider muted">{label}</h3>
            <ul className="divide-y">
              {found.filter((p) => p.role === r).map((p) => {
                const blocked = !panel && (p.account === "NO_ACCESS" || p.account === "NOT_ACTIVATED");
                return (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                    <span aria-hidden data-no-translate className="grid size-10 shrink-0 place-items-center rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-xs font-bold text-(--accent-ink)">{p.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-semibold" data-no-translate>{p.name}</span><Badge tone={ROLE_TONE[p.role]}>{ROLE_LABEL[p.role]}</Badge>{p.primary && <Badge tone="warn"><Crown className="size-3" />Primary</Badge>}</div>
                      {(p.title || p.team) && <div className="truncate text-xs muted" data-no-translate>{[p.title, p.team].filter(Boolean).join(" · ")}</div>}
                      {!panel && NOTE[p.account] && <div className="text-xs text-(--warn)">{NOTE[p.account]}</div>}
                    </div>
                    <Button size="sm" icon={<MessageCircle className="size-4" />} aria-label={`Chat with ${p.name}`} disabled={(!panel && !usable) || blocked || (!!busy && busy !== p.id)} loading={busy === p.id} onClick={() => (panel ? openConnect({ withUserId: p.id }) : open(p.id, { kind: "person", id: p.id }))}>Chat</Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function Notice({ text, link }: { text: string; link?: boolean }) {
  return <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4 text-sm"><span className="flex-1">{text}</span>{link && <Link href={`${APP}/integrations/sampconnect`} className="font-semibold text-(--accent)">Open settings</Link>}</div>;
}
