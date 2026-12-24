"use client";
import { useState } from "react";
import Link from "next/link";
import { Archive, ArchiveRestore, Network, Pencil, Plus } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { patch, post } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { TEAM_KIND, teamTree, type TeamRow } from "@/lib/people";

/** Teams, departments and work areas. They group people and records and never decide what someone may do. */
export default function TeamsPage() {
  const { data: me } = useMe();
  const { data, mutate } = useApi<TeamRow[]>("/org/teams");
  const [tab, setTab] = useState<"current" | "archived">("current");
  const [edit, setEdit] = useState<TeamRow | "new" | null>(null);
  const [closing, setClosing] = useState<TeamRow | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const isSuper = me?.level === "super";
  const rows = teamTree((data ?? []).filter((t) => t.archived === (tab === "archived")));
  const archive = async (t: TeamRow) => {
    setBusy(true);
    try { await post(`/org/teams/${t.id}/archive`, { archived: !t.archived }); await mutate(); setClosing(null); toast({ tone: "ok", text: t.archived ? "Team restored" : "Team archived. Its people and records stay." }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <div>
      <PageHeader title="Teams" subtitle="Group people into teams, departments or work areas, as many and as deep as you like. Teams are optional and never change what a person may do." actions={isSuper && <Button icon={<Plus className="size-4" />} onClick={() => setEdit("new")}>New team</Button>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ key: "current", label: "Current" }, { key: "archived", label: `Archived (${(data ?? []).filter((t) => t.archived).length})` }]} /></div>
      {!data ? <Skeleton className="h-72" /> : !rows.length ? (
        <div className="card">{tab === "archived" ? <Empty icon={<Archive className="size-7" />} title="No archived teams" /> : <Empty icon={<Network className="size-7" />} title={isSuper ? "No teams yet" : "You do not look after a team yet"} text={isSuper ? "You can work without teams. Create them when you want Admins to look after a part of your people." : "A Super Admin decides which teams you look after."} action={isSuper ? <Button onClick={() => setEdit("new")}>Create a team</Button> : undefined} />}</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="tbl text-sm">
            <thead><tr><th>Team</th><th>Kind</th><th>Admins</th><th>People</th><th>RFQs</th><th>Bids</th><th>Records</th>{isSuper && <th />}</tr></thead>
            <tbody>{rows.map(({ team: t, depth }) => (
              <tr key={t.id}>
                <td><div style={{ paddingInlineStart: depth * 22 }}><div className="font-semibold" data-no-translate>{depth > 0 && <span className="me-1.5 muted">└</span>}{t.name}</div>{t.description && <div className="max-w-72 truncate text-xs muted" data-no-translate>{t.description}</div>}</div></td>
                <td><Badge>{TEAM_KIND[t.kind] ?? t.kind}</Badge></td>
                <td className="max-w-56" data-no-translate>{t.admins.length ? t.admins.map((a) => a.name).join(", ") : <span className="muted">–</span>}</td>
                <td><Link href={`/app/people?team=${t.id}`} className="font-semibold tabular-nums hover:text-(--accent)">{t.users}</Link></td>
                <td className="tabular-nums">{t.rfqs}</td><td className="tabular-nums">{t.bids}</td>
                <td className="text-xs">{t.shareRecords ? "Shared in the team" : <span className="muted">Own records only</span>}</td>
                {isSuper && <td><div className="flex justify-end gap-1">
                  {!t.archived && <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(t)}>Edit</Button>}
                  <Button size="sm" variant="ghost" icon={t.archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />} onClick={() => (t.archived ? archive(t) : setClosing(t))}>{t.archived ? "Restore" : "Archive"}</Button>
                </div></td>}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {edit && <TeamForm team={edit === "new" ? null : edit} teams={(data ?? []).filter((t) => !t.archived)} onClose={() => setEdit(null)} onDone={() => { setEdit(null); mutate(); }} />}
      <Modal open={!!closing} onClose={() => setClosing(null)} title="Archive this team?" footer={<><Button variant="ghost" onClick={() => setClosing(null)}>Cancel</Button><Button variant="danger" loading={busy} onClick={() => archive(closing!)}>Archive team</Button></>}>
        <p className="text-sm"><b data-no-translate>{closing?.name}</b></p>
        <p className="mt-2 text-sm muted">Its {closing?.users} people can still sign in. They have no team until you give them another one. RFQs, bids and history stay, and you can restore the team later.</p>
      </Modal>
    </div>
  );
}

function TeamForm({ team, teams, onClose, onDone }: { team: TeamRow | null; teams: TeamRow[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: team?.name ?? "", kind: team?.kind ?? "TEAM", description: team?.description ?? "", parentId: team?.parent?.id ?? "", shareRecords: team?.shareRecords ?? false });
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const below = (id: string): string[] => teams.filter((t) => t.parent?.id === id).flatMap((t) => [t.id, ...below(t.id)]);
  const blocked = new Set(team ? [team.id, ...below(team.id)] : []);
  const save = async () => {
    setBusy(true);
    const body = { ...f, description: f.description || null, parentId: f.parentId || null };
    try { if (team) await patch(`/org/teams/${team.id}`, body); else await post("/org/teams", body); toast({ tone: "ok", text: team ? "Team saved" : "Team created" }); onDone(); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={team ? "Edit team" : "New team"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={f.name.trim().length < 2} onClick={save}>{team ? "Save" : "Create team"}</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_160px]"><Field label="Name"><Input value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Kind"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(TEAM_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field></div>
        <Field label="Part of" hint="Admins of the upper team also look after the teams below it."><Select value={f.parentId} onChange={(e) => setF({ ...f, parentId: e.target.value })}><option value="">Nothing, it stands alone</option>{teamTree(teams.filter((t) => !blocked.has(t.id))).map(({ team: t, depth }) => <option key={t.id} value={t.id}>{`${"\u00a0\u00a0".repeat(depth)}${t.name}`}</option>)}</Select></Field>
        <Field label="Description"><Textarea className="min-h-20" maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="flex items-start gap-3 text-sm"><Toggle checked={f.shareRecords} onChange={(v) => setF({ ...f, shareRecords: v })} label="Share records in the team" /><div><div className="font-semibold">Share records in the team</div><div className="text-xs muted">Members of the team can read each other’s RFQs and bids. Changing a record stays with its owner.</div></div></div>
      </div>
    </Modal>
  );
}
