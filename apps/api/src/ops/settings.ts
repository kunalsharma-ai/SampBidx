import { DEFAULT_COST_LIMITS, type CostLimits, DEFAULT_APPROVAL_POLICY, DEFAULT_PROJECT_CATEGORIES, type ApprovalPolicy, type StageSettings } from "@sampbidx/core";
import type { PrismaService } from "../common/prisma.service";
import { ensureMaster } from "../master/master";

export interface BidOpsSettings {
  projectCategories: string[];
  departments: string[];
  stages: StageSettings;
  approval: ApprovalPolicy;
  /** Work points one person carries at 100% when nothing is set on the person. */
  defaultCapacity: number;
  /** Hours a pending approval may wait before Admins are reminded. */
  approvalReminderHours: number;
  /** Tax, fees and advance payment a new bid starts with. */
  quoteDefaults: QuoteDefaults;
  /** What needs approval in a costing, and which rate card goes first. */
  costing: CostLimits;
}
export interface QuoteDefaults {
  /** Tax by the client's country. A country may have several rows, such as CGST and SGST. */
  taxes: { country: string; label: string; rate: string }[];
  /** Project minimum fee, for the whole project or for each country. */
  pmf: { amount: string; currency: string; per: "project" | "country" } | null;
  setupFee: { amount: string; currency: string } | null;
  advancePercent: string | null;
}
export const DEFAULT_OPS: BidOpsSettings = { projectCategories: DEFAULT_PROJECT_CATEGORIES, departments: [], stages: {}, approval: DEFAULT_APPROVAL_POLICY, defaultCapacity: 10, approvalReminderHours: 24, quoteDefaults: { taxes: [], pmf: null, setupFee: null, advancePercent: null }, costing: DEFAULT_COST_LIMITS };

export async function opsSettings(prisma: PrismaService, tenantId: string): Promise<BidOpsSettings> {
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
  const s = ((t.settings as { bidOps?: Partial<BidOpsSettings> } | null)?.bidOps ?? {});
  // Project categories live in Master Data together with the other lists.
  await ensureMaster(prisma, tenantId);
  const cats = await prisma.masterItem.findMany({ where: { tenantId, list: "projectCategories", active: true }, select: { value: true }, orderBy: { value: "asc" } });
  return { ...DEFAULT_OPS, ...s, projectCategories: cats.map((c) => c.value), approval: { ...DEFAULT_APPROVAL_POLICY, ...(s.approval ?? {}) }, quoteDefaults: { ...DEFAULT_OPS.quoteDefaults, ...(s.quoteDefaults ?? {}) }, costing: { ...DEFAULT_COST_LIMITS, ...(s.costing ?? {}) } };
}
