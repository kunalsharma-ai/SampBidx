import { Prisma } from "@prisma/client";
import { DEFAULT_FORMULA, type ConfirmedBasis, type FxPolicy } from "@sampbidx/core";
import { z } from "../common/zod";

/** What the hub can tell people about, and whom it tells at the start. */
export const NEWS = {
  attributed: { label: "New business attributed", to: ["OWNER"] }, handover: { label: "Business handed over", to: ["OWNER"] }, collection: { label: "Money collected", to: ["OWNER"] },
  target_achieved: { label: "Target achieved", to: ["OWNER", "SUPER"] }, target_near: { label: "Target close to its end", to: ["OWNER"] }, commission: { label: "Commission waiting, approved or paid", to: ["OWNER", "SUPER"] }, incentive: { label: "Incentive waiting, approved or paid", to: ["OWNER", "SUPER"] },
  sender: { label: "Unknown sender from SampForce", to: ["SUPER"] },
  rank: { label: "Rank reached (Number 1, Top 3, 5, 10, moved up)", to: ["OWNER"] }, badge: { label: "Badge or recognition received", to: ["OWNER"] }, champion: { label: "Champions announced", to: ["OWNER", "SUPER"] }, finalised: { label: "Ranking period finalised", to: ["OWNER", "SUPER"] },
} as const;
export type NewsKind = keyof typeof NEWS;
export const AUDIENCES = ["OWNER", "MANAGERS", "SUPER"] as const;

const news = z.object({ on: z.boolean(), to: z.array(z.enum(AUDIENCES)).max(3) });
export const SETTINGS = z.object({
  confirmedBasis: z.enum(["INVOICED", "COLLECTED", "AWARDED", "CONFIRMED"]).default("INVOICED"), fxPolicy: z.enum(["LATEST", "EVENT"]).default("LATEST"),
  /** NEW: a request marked as a duplicate counts once somebody takes it up. NEVER: it never counts. */
  duplicates: z.enum(["NEW", "NEVER"]).default("NEW"), excludedCategories: z.array(z.string().max(40)).max(20).default([]), requireOwner: z.boolean().default(true),
  ranking: z.object({ on: z.boolean().default(true), /** What people without the right to see others may see of them */ names: z.enum(["ALL", "TOP3", "OWN"]).default("ALL"), amounts: z.boolean().default(false), compare: z.boolean().default(true), teams: z.boolean().default(true), hiddenBadges: z.array(z.string().max(60)).max(60).default([]), excludedOwners: z.array(z.string().uuid()).max(500).default([]) }).default({ on: true, names: "ALL", amounts: false, compare: true, teams: true, hiddenBadges: [], excludedOwners: [] }),
  news: z.partialRecord(z.enum(Object.keys(NEWS) as [NewsKind]), news).default({}),
});
export type HubSettings = z.infer<typeof SETTINGS> & { confirmedBasis: ConfirmedBasis; fxPolicy: FxPolicy };
/** Stored settings with the defaults filled in. A broken value never stops the page: the defaults apply. */
export function hubSettings(tenantSettings: unknown): HubSettings { const v = (tenantSettings as { performance?: unknown } | null)?.performance ?? {}; const r = SETTINGS.safeParse(v); return (r.success ? r.data : SETTINGS.parse({})) as HubSettings; }
export const newsRule = (s: HubSettings, k: NewsKind) => s.news[k] ?? { on: true, to: [...NEWS[k].to] };

type Tx = Prisma.TransactionClient;
/** The formula that applied on a day. Version 0 stands for the built-in one. */
export async function formulaOn(tx: Tx, tenantId: string, day: string) {
  const r = await tx.rankingFormula.findFirst({ where: { tenantId, from: { lte: new Date(`${day}T00:00:00Z`) } }, orderBy: [{ from: "desc" }, { version: "desc" }] });
  return r ? { version: r.version, formula: { ...DEFAULT_FORMULA, ...(r.formula as object) } as typeof DEFAULT_FORMULA } : { version: 0, formula: DEFAULT_FORMULA };
}
