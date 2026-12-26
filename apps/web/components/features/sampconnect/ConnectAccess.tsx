"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { Badge, Button, Modal, Select, Skeleton, Toggle, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { teamTree, type TeamRow } from "@/lib/people";

interface Row { id: string; name: string; email: string; role: string; active: boolean; team: { id: string; name: string } | null; off: boolean; account: "PENDING" | "READY" | "FAILED" | "OFF"; error: string | null }
const ACCOUNT: Record<Row["account"], { text: string; tone: "ok" | "bad" | "neutral" | "warn" }> = {
  READY: { text: "Ready", tone: "ok" }, PENDING: { text: "Being prepared", tone: "neutral" }, FAILED: { text: "Not ready", tone: "bad" }, OFF: { text: "Off", tone: "neutral" },
};

/** People > SampConnect access: a Super Admin switches SampConnect off or on for a person or a team. There is nothing else to set up. */
export function ConnectAccess({ teams, onClose }: { teams: TeamRow[]; onClose: () => void }) {
  const toast = useToast();
  const { data, mutate, error } = useApi<Row[]>("/sampconnect/access", { dedupingInterval: 0 });
  const [q, setQ] = useState("");
  const [team, setTeam] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const live = teamTree(teams.filter((t) => !t.archived));
  const save = async (key: string, body: object, text: string) => {
    setBusy(key);
    try { await mutate(await put<Row[]>("/sampconnect/access", body), { revalidate: false }); toast({ tone: "ok", text }); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(null);
  };
  const rows = (data ?? []).filter((r) => r.active && `${r.name} ${r.email} ${r.team?.name ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Modal open wide onClose={onClose} title="SampConnect access">
      <p className="mb-4 text-sm muted">Accounts are made automatically. Switching someone off closes their SampConnect at once; their messages are kept.</p>
      {live.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-(--surface-2) p-3">
          <Select aria-label="Team" className="h-9! min-w-48 flex-1 py-0! text-sm" value={team} onChange={(e) => setTeam(e.target.value)}><option value="">Choose a team</option>{live.map(({ team: t, depth }) => <option key={t.id} value={t.id} data-no-translate>{`${"– ".repeat(depth)}${t.name}`}</option>)}</Select>
          <Button size="sm" variant="outline" disabled={!team || !!busy} loading={busy === "off"} onClick={() => save("off", { teamId: team, off: true }, "Switched off for the team")}>Switch team off</Button>
          <Button size="sm" variant="outline" disabled={!team || !!busy} loading={busy === "on"} onClick={() => save("on", { teamId: team, off: false }, "Switched on for the team")}>Switch team on</Button>
        </div>
      )}
      <div className="flex items-center gap-2 border-b px-1 pb-2"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, e-mail or team" aria-label="Search people" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></div>
      {error && !data ? <p className="py-6 text-center text-sm">{errorText(error)}</p> : !data ? <Skeleton className="mt-3 h-64" /> : (
        <ul className="scroll-thin max-h-[50vh] divide-y overflow-y-auto">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-1 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold" data-no-translate>{r.name}</div>
                <div className="truncate text-xs muted" data-no-translate>{[r.email, r.team?.name].filter(Boolean).join(" · ")}</div>
                {r.account === "FAILED" && r.error && <div className="text-xs text-(--bad)" data-no-translate>{r.error}</div>}
              </div>
              <Badge tone={ACCOUNT[r.off ? "OFF" : r.account].tone}>{ACCOUNT[r.off ? "OFF" : r.account].text}</Badge>
              <Toggle checked={!r.off} disabled={!!busy} label={`SampConnect for ${r.name}`} onChange={(v) => save(r.id, { userIds: [r.id], off: !v }, v ? "Switched on" : "Switched off")} />
            </li>
          ))}
          {!rows.length && <li className="py-6 text-center text-sm muted">Nobody to show</li>}
        </ul>
      )}
    </Modal>
  );
}
