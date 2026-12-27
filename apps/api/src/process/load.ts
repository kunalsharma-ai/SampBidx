import { BadRequestException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { cleanStages, gateProblems, isOpenState, nextStages, processFor, processProgress, STANDARD_STAGES, STANDARD_VERSION, WHOLE_COMPANY, type OrgRole, type ProcessProgress, type ProcessRef, type ProcessScope, type ProcessStage, type ProcessVersionRef, type RoleLevel } from "@sampbidx/core";
import type { PrismaService } from "../common/prisma.service";
import { loadCases, type ProcessCase } from "./facts";

export const ROLE_OF: Record<RoleLevel, OrgRole> = { super: "SUPER_ADMIN", admin: "ADMIN", member: "MEMBER" };

// ------------------------------------------------------------------ Workflows of an organisation
export interface Version extends ProcessVersionRef { name: string; stages: ProcessStage[]; note: string | null; byId: string | null }
export interface Workflow extends ProcessRef { name: string; description: string | null; versions: Version[] }
export const STANDARD: Version = { ...STANDARD_VERSION, name: "Standard process", stages: STANDARD_STAGES, note: null, byId: null };
export const scopeOf = (v: unknown): ProcessScope => ({ ...WHOLE_COMPANY, ...(v as Partial<ProcessScope> | null) });

export async function loadWorkflows(prisma: PrismaService, tenantId: string): Promise<Workflow[]> {
  const rows = await prisma.processWorkflow.findMany({ where: { tenantId }, include: { versions: { orderBy: { number: "asc" } } }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  return rows.map((w) => ({ id: w.id, name: w.name, description: w.description, isDefault: w.isDefault, createdAt: w.createdAt, archivedAt: w.archivedAt, pauses: (w.pauses ?? []) as unknown as { from: string; to: string }[], versions: w.versions.map((v) => ({ id: v.id, workflowId: w.id, number: v.number, at: v.createdAt, scope: scopeOf(v.scope), name: w.name, stages: cleanStages(v.stages), note: v.note, byId: v.createdById })) }));
}

export interface Followed extends ProcessCase { version: Version; /** Moved to this version by a person */ pinned: boolean; progress: ProcessProgress }
/** Every bid with the version it follows and its progress. */
export async function followed(prisma: PrismaService, tenantId: string, where: Prisma.RfqWhereInput, now = new Date(), workflows?: Workflow[]): Promise<Followed[]> {
  const [list, cases] = await Promise.all([workflows ?? loadWorkflows(prisma, tenantId), loadCases(prisma, tenantId, where)]);
  const byId = new Map(list.flatMap((w) => w.versions).map((v) => [v.id, v])), pins = new Map((cases.length && list.length ? await prisma.processPin.findMany({ where: { tenantId, rfqId: { in: cases.map((c) => c.row.id) } }, orderBy: { at: "asc" } }) : []).map((p) => [p.rfqId, p]));
  return cases.map((c) => {
    const pin = pins.get(c.row.id); const auto = processFor(list, { createdAt: c.row.createdAt, industryKey: c.bid?.industryKey ?? null, serviceKeys: c.bid?.serviceKeys ?? [], category: c.row.projectCategory });
    const version = (pin && (pin.versionId === null ? STANDARD : byId.get(pin.versionId))) || byId.get(auto.id) || STANDARD;
    return { ...c, version, pinned: !!pin, progress: processProgress(version.stages, c.facts, now) };
  });
}

/** The quotation is not handed in while a stage the organisation asks for before the approval is open. */
export async function assertProcessGates(prisma: PrismaService, tenantId: string, rfqId: string | null) {
  if (!rfqId) return; const list = await loadWorkflows(prisma, tenantId); if (!list.some((w) => w.versions.some((v) => v.stages.some((s) => s.enabled && s.gate)))) return;
  const [c] = await followed(prisma, tenantId, { id: rfqId }, new Date(), list); const open = c ? gateProblems(c.version.stages, c.progress) : [];
  if (open.length) throw new BadRequestException(`Your organisation's process asks for this first: ${open.join("; ")}.`);
}

// ------------------------------------------------------------------ Who acts next
/** Who looks after a team, answered from memory for many bids. The same rule as `teamAdmins`. */
export async function managersOf(prisma: PrismaService, tenantId: string) {
  const [people, teams] = await Promise.all([prisma.user.findMany({ where: { tenantId, deletedAt: null, status: "ACTIVE", role: { in: ["ADMIN", "SUPER_ADMIN"] } }, select: { id: true, role: true, workspaceId: true, manageScope: true, managedTeamIds: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }), prisma.workspace.findMany({ where: { tenantId }, select: { id: true, parentId: true } })]);
  const parents = new Map(teams.map((t) => [t.id, t.parentId])), known = new Map<string, string[]>(); const admins = people.filter((p) => p.role === "ADMIN");
  const of = (teamId: string | null | undefined): string[] => {
    const k = teamId ?? ""; const had = known.get(k); if (had) return had; const chain: string[] = []; for (let id: string | null | undefined = teamId; id && !chain.includes(id); id = parents.get(id)) chain.push(id);
    // The Admin closest to the team comes first, those for the whole organisation last.
    const near = (a: (typeof admins)[number]) => { const i = [a.workspaceId, ...a.managedTeamIds].map((x) => (x ? chain.indexOf(x) : -1)).filter((x) => x >= 0); return i.length ? Math.min(...i) : a.manageScope === "ORG" ? 1000 : -1; };
    const out = admins.map((a) => [a.id, near(a)] as const).filter(([, n]) => n >= 0).sort((a, b) => a[1] - b[1]).map(([id]) => id); known.set(k, out); return out;
  };
  return { of, supers: people.filter((p) => p.role === "SUPER_ADMIN").map((p) => p.id) };
}
export type Managers = Awaited<ReturnType<typeof managersOf>>;
export interface NextAct { stage: string; /** What has to happen */ action: string; people: string[]; /** Somebody outside the organisation */ outside: "CLIENT" | "VENDOR" | null; since: Date | string | null; dueAt: Date | string | null; late: boolean }
/** Who has to do what now on a bid. Several entries when stages run side by side. */
export function nextActs(c: Followed, m: Managers): NextAct[] {
  const owner = c.row.assigneeId, team = c.bid?.workspaceId ?? c.row.workspaceId, managers = m.of(team).length ? m.of(team) : m.supers; const s = c.facts.signals;
  return c.version.stages.filter((x) => x.enabled).flatMap((x): NextAct[] => {
    const p = c.progress.stages.find((y) => y.key === x.key)!; if (!isOpenState(p.state)) return [];
    const has = (k: string) => x.activities.some((y) => y.signal === k && y.needed); const role = (r: OrgRole[]) => (r.includes("MEMBER") && owner ? [owner] : r.includes("ADMIN") || r.includes("MEMBER") ? managers : m.supers);
    const todo = x.activities.find((y) => y.needed && y.signal && !p.activities.find((z) => z.key === y.key)?.done) ?? x.activities.find((y) => !p.activities.find((z) => z.key === y.key)?.done);
    const say = (action: string, people: string[], outside: NextAct["outside"] = null): NextAct[] => [{ stage: x.key, action, people: [...new Set(people)], outside, since: p.startedAt, dueAt: p.dueAt, late: p.state === "delayed" }];
    if (p.state === "blocked") return say(c.facts.onHold ? "Take the bid off hold" : "Remove what blocks the stage", c.facts.onHold && owner ? [owner] : managers);
    if (p.state === "rejected") return say(p.byHand ? "Correct what was returned and confirm again" : "Change the quotation and hand it in again", role(["MEMBER"]));
    if (has("approved")) return c.pending ? say("Approve or return the quotation", (c.pending.level === "SUPER" ? m.supers : managers).filter((id) => id !== c.pending!.requestedById || m.supers.includes(id))) : say("Hand in the quotation for approval", role(["MEMBER"]));
    if (p.byHand && c.facts.marks.filter((y) => y.stageKey === x.key).at(-1)?.action === "DONE") return say("Approve this stage", x.approval === "SUPER_ADMIN" ? m.supers : managers);
    if (has("assigned") && !owner) return say("Assign the bid to somebody", managers);
    if (has("vendor_quoted") && c.vendorWaiting) return say("Send the quotation", [], "VENDOR");
    if ((has("response") || has("decided")) && s.sent && !c.facts.negotiating) return [...say(has("decided") ? "Decide about the quotation" : "Answer the quotation", [], "CLIENT")];
    return say(todo?.label ?? x.name, role(todo?.roles.length ? todo.roles : x.roles));
  });
}
export const nameOfStage = (v: Version, key: string) => v.stages.find((s) => s.key === key)?.name ?? key;
export const following = (v: Version, key: string) => nextStages(v.stages, key).map((s) => ({ key: s.key, name: s.name }));

// ------------------------------------------------------------------ Lists and figures use the same rules
export const VIEWS = {
  active: { label: "Active bids", is: (c: Followed) => !c.facts.closed },
  unassigned: { label: "Awaiting assignment", is: (c: Followed) => !c.facts.closed && !c.row.assigneeId },
  in_process: { label: "In process", is: (c: Followed) => !c.facts.closed && !!c.row.assigneeId && !c.facts.signals.sent && !c.pending },
  approval: { label: "Pending approvals", is: (c: Followed) => !c.facts.closed && (!!c.pending || c.progress.stages.some((s) => s.state === "waiting")) },
  awaiting_client: { label: "Awaiting the client", is: (c: Followed) => !c.facts.closed && !!c.facts.signals.sent && !c.facts.negotiating },
  negotiating: { label: "In negotiation or revision", is: (c: Followed) => !c.facts.closed && c.facts.negotiating },
  delayed: { label: "Delayed", is: (c: Followed) => !c.facts.closed && c.progress.delayed },
  blocked: { label: "Blocked or on hold", is: (c: Followed) => !c.facts.closed && c.progress.stages.some((s) => s.state === "blocked") },
  returned: { label: "Returned for changes", is: (c: Followed) => !c.facts.closed && c.progress.stages.some((s) => s.state === "rejected") },
  submitted: { label: "Submitted to the client", is: (c: Followed) => !!c.firstSentAt },
  won: { label: "Won", is: (c: Followed) => won(c) }, lost: { label: "Lost", is: (c: Followed) => c.facts.result === "lost" }, closed: { label: "Closed", is: (c: Followed) => c.facts.closed },
} as const;
export type View = keyof typeof VIEWS;
export const won = (c: Followed) => ["won", "partially_won", "converted_to_project"].includes(c.facts.result ?? "");
