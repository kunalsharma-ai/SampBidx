import type { Prisma } from "@prisma/client";
import { DEFAULT_RULES, TERMINAL_STAGES, addTat, tatMoment, tatRuleFor, tatSettings, TAT_BANDS, type RfqStage, type TatBasis, type TatFacts, type TatSettings, type WorkingRules } from "@sampbidx/core";
import type { PrismaService } from "../common/prisma.service";

type Tx = Prisma.TransactionClient | PrismaService;
const DAY = 86400_000;

/** Keeps the TAT clock of a bid. Nothing here looks at vendors: their response time is a different clock (VendorInvite.dueAt). */
export async function tatConfig(db: Tx, tenantId: string): Promise<TatSettings> {
  const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
  const s = t.settings as { tat?: Partial<TatSettings>; scheduling?: Partial<WorkingRules> };
  // Until somebody saves TAT rules, the time zone and holidays of the scheduling settings apply.
  const own = s.scheduling ? { timezone: s.scheduling.timezone ?? DEFAULT_RULES.timezone, ...(s.scheduling.holidays?.length ? { holidays: s.scheduling.holidays } : {}) } : {};
  return tatSettings({ ...own, ...(s.tat ?? {}) });
}

const list = (v: unknown): string[] => (typeof v === "string" ? v.split(/\s*,\s*/) : Array.isArray(v) ? v.map(String) : []).filter(Boolean);
/** Lists imported from files or another system can be old. Their requests get no clock that would start out overdue. */
const FROM_LIST = ["UPLOAD", "SAMPFORCE"];

/** Starts the clock of a new bid, or picks the fitting rule once more details are known. The start never changes. */
export async function applyTat(tx: Tx, rfqId: string, byId: string | null) {
  const r = await tx.rfq.findUnique({ where: { id: rfqId }, include: { bids: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, take: 1, include: { countries: true } } } });
  if (!r || r.tatManual || r.tatEndedAt || TERMINAL_STAGES.includes(r.stage as RfqStage) || r.submittedAt) return;
  if (r.tatDeadline && r.tatOriginalAt && +r.tatDeadline !== +r.tatOriginalAt) return; // extended by a person
  const s = await tatConfig(tx, r.tenantId);
  const now = new Date();
  if (!r.tatStartedAt && (!s.enabled || (FROM_LIST.includes(r.source) && +now - +r.receivedAt > DAY))) return;
  // Bids from before the clock existed keep going without one.
  if (!r.tatStartedAt && +now - +r.createdAt > 60_000) return;
  const spec = (r.spec ?? {}) as Record<string, unknown>; const bid = r.bids[0];
  const rows = bid?.countries.flatMap((c) => { const v = c.values as Record<string, unknown>; return [v, ...Object.values((v.groups as Record<string, Record<string, unknown>>) ?? {})]; }) ?? [];
  const facts: TatFacts = {
    category: bid?.category ?? null, countries: bid?.countries.length || r.countries.length, clientId: bid?.clientId ?? r.clientId, industry: bid?.industry ?? r.industry,
    methodologies: [...new Set([...rows.flatMap((v) => list(v.methodology)), ...list(spec.methodology), ...(r.projectCategory ? [r.projectCategory] : [])])],
    audience: [...rows.map((v) => String(v.audience ?? "")), String(spec.audience ?? ""), r.projectCategory ?? ""].join(" "),
  };
  const rule = tatRuleFor(s, facts);
  if (r.tatStartedAt && r.tatRuleId === rule.id && r.tatMinutes === rule.minutes) return;
  await setClock(tx, r, { startedAt: r.tatStartedAt ?? new Date(Math.min(+r.receivedAt, +now)), minutes: rule.minutes, basis: rule.basis, ruleId: rule.id, ruleName: rule.name, manual: false, byId, reason: null }, s);
}

interface Row { id: string; tenantId: string; tatStartedAt: Date | null; tatDeadline: Date | null; tatOriginalAt: Date | null }
export async function setClock(tx: Tx, r: Row, o: { startedAt: Date; minutes: number; basis: TatBasis; ruleId: string | null; ruleName: string; manual: boolean; byId: string | null; reason: string | null }, s: TatSettings) {
  const deadline = addTat(o.startedAt, o.minutes, o.basis, s);
  await tx.rfq.update({ where: { id: r.id }, data: { tatStartedAt: o.startedAt, tatRuleId: o.ruleId, tatRuleName: o.ruleName, tatMinutes: o.minutes, tatBasis: o.basis, tatOriginalAt: deadline, tatDeadline: deadline, tatWarnAt: tatMoment(o.startedAt, deadline, TAT_BANDS.approaching, o.basis, s), tatManual: o.manual } });
  await tx.tatEvent.create({ data: { tenantId: r.tenantId, rfqId: r.id, kind: o.manual ? "SET" : r.tatStartedAt ? "RULE" : "STARTED", fromDeadline: r.tatDeadline, toDeadline: deadline, minutes: o.minutes, ruleName: o.ruleName, reason: o.reason, byId: o.byId } });
  await endTat(tx, r.id);
}

/** A time chosen by a person. A bid without a clock starts now; a running one keeps its start. */
export async function customTat(tx: Tx, rfqId: string, minutes: number, byId: string, reason: string) {
  const r = await tx.rfq.findUniqueOrThrow({ where: { id: rfqId } });
  const s = await tatConfig(tx, r.tenantId);
  await setClock(tx, r, { startedAt: r.tatStartedAt ?? new Date(), minutes, basis: r.tatBasis === "working" || r.tatBasis === "elapsed" ? r.tatBasis : s.basis, ruleId: null, ruleName: "Custom", manual: true, byId, reason }, s);
}

/** Stops the clock when the bid is submitted or closed, and lets it run on when a closed bid is opened again. */
export async function endTat(tx: Tx, rfqId: string) {
  const r = await tx.rfq.findUnique({ where: { id: rfqId }, select: { tatDeadline: true, tatEndedAt: true, tatResult: true, submittedAt: true, closedAt: true, stage: true } });
  if (!r?.tatDeadline) return;
  const end = r.submittedAt ?? (TERMINAL_STAGES.includes(r.stage as RfqStage) ? r.closedAt ?? new Date() : null);
  const result = !end ? null : !r.submittedAt && ["CANCELLED", "NO_BID"].includes(r.stage) ? "STOPPED" : end <= r.tatDeadline ? "MET" : "MISSED";
  if (result !== r.tatResult || +(end ?? 0) !== +(r.tatEndedAt ?? 0)) await tx.rfq.update({ where: { id: rfqId }, data: { tatEndedAt: end, tatResult: result } });
}

export const CLOCK = { tatStartedAt: true, tatDeadline: true, tatOriginalAt: true, tatMinutes: true, tatBasis: true, tatRuleName: true, tatEndedAt: true, tatResult: true, tatManual: true } as const;
/** What the web app needs to draw the countdown. It counts on by itself. */
export function clockOf(r: { tatStartedAt: Date | null; tatDeadline: Date | null; tatOriginalAt: Date | null; tatMinutes: number | null; tatBasis: string | null; tatRuleName: string | null; tatEndedAt: Date | null; tatResult: string | null }) {
  return r.tatStartedAt && r.tatDeadline ? { startedAt: r.tatStartedAt, deadline: r.tatDeadline, endedAt: r.tatEndedAt, cancelled: r.tatResult === "STOPPED", basis: r.tatBasis, minutes: r.tatMinutes, rule: r.tatRuleName, extended: +r.tatDeadline !== +(r.tatOriginalAt ?? r.tatDeadline), result: r.tatResult } : null;
}
