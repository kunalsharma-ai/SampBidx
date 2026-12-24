import { DEFAULT_APPROVAL_POLICY, DEFAULT_PROJECT_CATEGORIES, type ApprovalPolicy, type StageSettings } from "@sampbidx/core";
import type { PrismaService } from "../common/prisma.service";

export interface BidOpsSettings {
  projectCategories: string[];
  departments: string[];
  stages: StageSettings;
  approval: ApprovalPolicy;
  /** Work points one person carries at 100% when nothing is set on the person. */
  defaultCapacity: number;
  /** Hours a pending approval may wait before managers are reminded. */
  approvalReminderHours: number;
}
export const DEFAULT_OPS: BidOpsSettings = { projectCategories: DEFAULT_PROJECT_CATEGORIES, departments: [], stages: {}, approval: DEFAULT_APPROVAL_POLICY, defaultCapacity: 10, approvalReminderHours: 24 };

export async function opsSettings(prisma: Pick<PrismaService, "tenant">, tenantId: string): Promise<BidOpsSettings> {
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
  const s = ((t.settings as { bidOps?: Partial<BidOpsSettings> } | null)?.bidOps ?? {});
  return { ...DEFAULT_OPS, ...s, approval: { ...DEFAULT_APPROVAL_POLICY, ...(s.approval ?? {}) } };
}
