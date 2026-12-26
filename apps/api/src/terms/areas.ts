import { completeTermsSettings, type TermsArea, type TermsSettings } from "@sampbidx/core";
import { CatalogueService } from "../catalogue/catalogue.service";
import type { PrismaService } from "../common/prisma.service";

export async function termsSettings(prisma: Pick<PrismaService, "tenant">, tenantId: string): Promise<TermsSettings> {
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
  return completeTermsSettings((t.settings as { terms?: Partial<TermsSettings> } | null)?.terms);
}
/** The industries and services terms can be made for: what the Console shares with this organisation and it has not switched off. Templates and rules keep the keys. */
export async function termsAreas(prisma: PrismaService, tenantId: string): Promise<TermsArea[]> {
  const on = await new CatalogueService(prisma).enabled(tenantId); const services = on.filter((e) => e.kind === "SERVICE");
  return on.filter((e) => e.kind === "INDUSTRY").map((i) => ({ key: i.key, name: i.name, services: services.filter((s) => s.industryKeys.includes(i.key)).map((s) => ({ key: s.key, name: s.name })) }));
}
export const termsProducts = async (prisma: PrismaService, tenantId: string) => (await new CatalogueService(prisma).enabled(tenantId)).filter((e) => e.kind === "PRODUCT");
