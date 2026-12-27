import { Controller, Get, Query } from "@nestjs/common";
import { COUNTRIES, COUNTRY_GROUPS, HELP, searchHelp, THEMES, PALETTES, LANGUAGES, BID_CATEGORIES, BID_STATUS_LABELS } from "@sampbidx/core";
import { Public } from "../common/decorators";
import { DesignService } from "../design/design.service";
import { PrismaService } from "../common/prisma.service";

@Controller("meta")
export class MetaController {
  constructor(private prisma: PrismaService, private design: DesignService) {}

  @Get("reference")
  reference() {
    return { countries: COUNTRIES, countryGroups: COUNTRY_GROUPS, themes: THEMES, palettes: PALETTES, languages: LANGUAGES, categories: BID_CATEGORIES, statuses: BID_STATUS_LABELS };
  }

  @Get("help")
  help(@Query("q") q?: string) {
    return q ? searchHelp(q) : Object.entries(HELP).map(([id, entry]) => ({ id, entry }));
  }

  /** Public branding for a client's login page (name and logo only). */
  @Public()
  @Get("workspace-brand")
  async brand(@Query("slug") slug?: string) {
    const state = await this.prisma.systemState.findUnique({ where: { id: 1 } });
    if (!slug) return { platformName: state?.platformName ?? "SampBidX" };
    const t = await this.prisma.tenant.findUnique({ where: { slug: slug.toLowerCase() }, select: { id: true, name: true, branding: true, status: true } });
    if (!t) return { platformName: state?.platformName ?? "SampBidX", notFound: true };
    const br = t.branding as { displayName?: string; logoUrl?: string; accent?: string };
    return { platformName: state?.platformName ?? "SampBidX", name: br.displayName || t.name, logoUrl: br.logoUrl || null, accent: br.accent || null, look: await this.design.look(t.id, null) };
  }
}
