import { DEFAULT_AREAS, completeTermsSettings, type TermsArea, type TermsSettings } from "@sampbidx/core";
import type { PrismaService } from "../common/prisma.service";

export async function termsSettings(prisma: Pick<PrismaService, "tenant">, tenantId: string): Promise<TermsSettings> {
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
  return completeTermsSettings((t.settings as { terms?: Partial<TermsSettings> } | null)?.terms);
}
/**
 * The industries and services terms can be made for: the only place that knows where they come from.
 * Templates and rules keep the keys, so a list from elsewhere can take over without changing any of them.
 */
export async function termsAreas(prisma: Pick<PrismaService, "tenant">, tenantId: string): Promise<TermsArea[]> {
  return (await termsSettings(prisma, tenantId)).areas ?? DEFAULT_AREAS;
}
