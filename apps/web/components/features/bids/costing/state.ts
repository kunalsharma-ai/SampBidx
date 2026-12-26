"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Adjustment, CalcCharge, CostKind, CostLimits, CostMethod, CostPlan, Markup, RowSource } from "@sampbidx/core";
import { errorText } from "@/components/ui";
import { ApiError, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";

/** Everything a person may not see arrives as null or is missing: the server takes it out. */
export interface Row { key: string; label: string; country?: string; group?: string; component?: string; quantity: string; unit?: string; rate: string | null; sourceRate: string | null; total: string | null; changed: (Adjustment & { difference: string; percent: string | null })[]; source: Partial<Omit<Extract<RowSource, { type: "CARD" }>, "type">> & Partial<Omit<Extract<RowSource, { type: "VENDOR" }>, "type">> & { type: RowSource["type"]; note?: string }; methodology?: string | null; loi?: number | null; ir?: number | null }
export interface Calc {
  currency: string; costKnown: boolean; rows: Row[]; charges: CalcCharge[]; rowsTotal: string | null; base: string | null; expenses: { id: string; kind: CostKind; label: string; amount: string; percent?: boolean; total: string }[]; expensesTotal: string | null;
  contingency: string | null; costBase: string | null; markup: (Markup & { amount: string; percent: string | null; margin: string | null }) | null; price: string; lines?: { id: string; label: string; quantity: string; value: string }[]; exceptions?: string[];
}
export interface CardChoice { id: string; name: string; version: number; scope: string; basis: string; fits: boolean; hasRate: boolean; reasons: { criterion: string; state: "match" | "any" | "no" | "missing"; text: string }[] }
export interface Part { key: string; label: string; quantity: number | string | null; card: string | null; byHand: boolean; missing: string[]; cards: CardChoice[] }
export interface Problem { key: string | null; label: string; code: string; text: string }
export type ScenarioResult = { id: string; name: string; markup: Markup; costBase: string; profit: string; price: string; margin: string | null; percent: string | null };
export type Plan = Partial<CostPlan>;
export interface View { calc: Calc | null; plan: Plan; problems: Problem[]; parts: Part[]; notices: string[]; exceptions: string[]; scenarios: ScenarioResult[]; method: CostMethod }
export interface Difference { rows: { key: string; label: string; before: { rate: string; quantity: string; total: string } | null; after: { rate: string; quantity: string; total: string } | null; difference: string }[]; base: { before: string; after: string; difference: string } | null; price: { before: string; after: string; difference: string } }
export interface Version { number: number; method: CostMethod; price: string; costBase: string | null; currency: string; by: string | null; at: string; reason: string | null }
export interface Rights { MANUAL: boolean; VENDOR: boolean; adjust: { MANUAL: boolean; VENDOR: boolean }; choose: boolean; markup: boolean; costs: boolean; margins: boolean; cards: boolean }
export interface State { method: CostMethod | null; applied: { number: number; method: CostMethod; stale: boolean } | null; version: number; currency: string; status: string; open: boolean; canEdit: boolean; rights: Rights; handPriced: boolean; now: View | null; newer: Difference | null; versions: Version[]; limits: CostLimits | null }

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The costing of one bid. What a person changes is calculated by the server at once and stored a moment later, so nothing is
 * lost by going to another step. The price of the bid itself only changes with `apply`.
 */
export function useCosting(bidId: string, editable: boolean, onApplied: () => void) {
  const { data: s, error, mutate } = useApi<State>(`/bids/${bidId}/costing`); const [patch, setPatch] = useState<Plan>({}); const [view, setView] = useState<View | null>(null);
  const [problem, setProblem] = useState<string | null>(null); const [busy, setBusy] = useState<string | null>(null); const [stored, setStored] = useState(true); const run = useRef(0); const latest = useRef(patch); latest.current = patch;
  const method = s?.method ?? null; const can = !!s?.canEdit && editable; const now = view ?? s?.now ?? null; const dirty = Object.keys(patch).length > 0;
  const change = useCallback((p: Plan) => { setPatch((x) => ({ ...x, ...p })); setStored(false); }, []);

  const save = useCallback(async (force?: boolean) => {
    const sent = latest.current; if (!method || (!force && !Object.keys(sent).length)) return true;
    try {
      const next = await put<State>(`/bids/${bidId}/costing`, { method, plan: sent, version: s?.version || undefined }); await mutate(next, { revalidate: false });
      setPatch((x) => Object.fromEntries(Object.entries(x).filter(([k, v]) => !same(v, sent[k as keyof Plan]))) as Plan); setView(null); setStored(true); setProblem(null); return true;
    } catch (e) { setProblem(errorText(e)); return false; }
  }, [bidId, method, mutate, s?.version]);

  useEffect(() => {
    if (!dirty || !method) return; const mine = ++run.current;
    const calc = setTimeout(async () => { try { const v = await post<View>(`/bids/${bidId}/costing/calculate`, { method, plan: patch }); if (mine === run.current) { setView(v); setProblem(null); } } catch (e) { if (mine === run.current) setProblem(errorText(e)); } }, 300);
    const keep = can ? setTimeout(() => { if (mine === run.current) void save(); }, 1800) : null;
    return () => { clearTimeout(calc); if (keep) clearTimeout(keep); };
  }, [patch, dirty, method, bidId, can, save]);

  const choose = async (m: CostMethod) => {
    if (m === method) return; setBusy(m);
    try { if (dirty && !(await save())) return; await mutate(await put<State>(`/bids/${bidId}/costing`, { method: m, plan: {}, version: s?.version || undefined }), { revalidate: false }); setPatch({}); setView(null); setProblem(null); } catch (e) { setProblem(errorText(e)); } finally { setBusy(null); }
  };
  /** Gives the bid this price. Answers with a question when it replaces a price that is there already. */
  const apply = async (o: { confirm?: boolean; reason?: string } = {}): Promise<{ ok: boolean; ask?: string }> => {
    if (!method || !now?.calc) return { ok: false }; setBusy("apply"); run.current++;
    try { const r = await post<{ state: State }>(`/bids/${bidId}/costing/apply`, { method, plan: patch, version: s?.version || undefined, price: now.calc.price, ...o }); await mutate(r.state, { revalidate: false }); setPatch({}); setView(null); setStored(true); setProblem(null); onApplied(); return { ok: true }; }
    catch (e) { if (e instanceof ApiError && e.body.confirm) return { ok: false, ask: e.message }; setProblem(errorText(e)); return { ok: false }; } finally { setBusy(null); }
  };
  const release = async () => { setBusy("release"); try { await mutate(await post<State>(`/bids/${bidId}/costing/release`, {}), { revalidate: false }); setPatch({}); setView(null); onApplied(); } catch (e) { setProblem(errorText(e)); } finally { setBusy(null); } };

  const plan: Plan = { ...(now?.plan ?? {}), ...patch }; const last = s?.applied ? s.versions.find((v) => v.number === s.applied!.number) ?? null : null;
  /** The bid already has exactly this price. */
  const current = !!last && !s!.applied!.stale && last.method === method && !!now?.calc && Number(now.calc.price) === Number(last.price) && !dirty;
  return { s, error, method, now, plan, change, choose, apply, release, save, reload: mutate, busy, problem, can, stored, dirty, last, current };
}
export type Costing = ReturnType<typeof useCosting>;
