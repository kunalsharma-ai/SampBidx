import type { Change, Perf } from "./visuals";

export type Count = { key: string; label: string; count: number };
export type Slot = { key: string; from: string; to: string; count: number };
export type Grain = "day" | "week" | "month";
export type Summary = {
  figures: Record<string, number>; compare: { days: number | null; values: Record<string, Change> }; sparks: Record<string, number[]>; winRate: number | null;
  statuses: (Count & { stages: string[] })[]; received: Record<Grain, Slot[]>; submitted: Record<Grain, Slot[]>; closures: { month: string; closed: number; won: number; lost: number }[]; conversion: (Count & { stages: string[] })[];
  methodologies: Perf[]; categories: Count[]; countries: Count[]; clients: Perf[]; executives: Perf[]; managers: Perf[];
  value: { currency: string; missingRates: string[]; submitted: number; won: number; lost: number; open: number; months: { month: string; value: number; count: number }[]; top: { id: string; bidId: string; ref: string; title: string; client: string | null; stage: string; value: number }[] } | null;
};
export type Row = {
  id: string; ref: string; bidId: string | null; title: string; contact: string | null; client: string | null; clientId: string | null; receivedAt: string; studyType: string | null; methodology: string | null; countries: string[]; audience: string | null; sample: string | null; ir: string | null; loi: string | null;
  vendorCosting: { quoted: number; total: number } | null; internalCosting: string; managers: string[]; executive: string | null; assigneeId: string | null; instructions: string | null; internalDeadline: string | null; stage: string; stageLabel: string; stageChangedAt: string; dueAt: string | null;
  submittedAt: string | null; submissionMethod: string | null; lastActivityAt: string; value?: string | null; currency?: string | null; outcome: string | null; priority: string; open: boolean;
};
export type Show = (next: Record<string, string | undefined>) => void;
