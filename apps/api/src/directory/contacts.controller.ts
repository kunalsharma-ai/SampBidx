import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { CurrentUser, RequireFeature } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { ContactsService } from "./contacts.service";

/** The Contact Directory of a client. The people of vendors are changed through CompaniesController. */
@RequireFeature("client_contacts", "view")
@Controller("companies/:companyId/contacts")
export class ContactsController {
  constructor(private contacts: ContactsService) {}

  @Get()
  directory(@CurrentUser() u: AuthUser, @Param("companyId") companyId: string) { return this.contacts.directory(u, companyId); }

  @Post()
  async add(@CurrentUser() u: AuthUser, @Param("companyId") companyId: string, @Body() body: unknown) { return this.contacts.view(await this.contacts.add(u, companyId, body)); }

  @Get(":id/history")
  history(@CurrentUser() u: AuthUser, @Param("companyId") companyId: string, @Param("id") id: string) { return this.contacts.history(u, companyId, id); }

  @Patch(":id")
  async change(@CurrentUser() u: AuthUser, @Param("companyId") companyId: string, @Param("id") id: string, @Body() body: unknown) { return this.contacts.view(await this.contacts.change(u, companyId, id, body)); }

  @HttpCode(200)
  @Post(":id/primary")
  async primary(@CurrentUser() u: AuthUser, @Param("companyId") companyId: string, @Param("id") id: string) { await this.contacts.makePrimary(u, companyId, id); return { ok: true }; }

  @HttpCode(200)
  @Post(":id/status")
  async status(@CurrentUser() u: AuthUser, @Param("companyId") companyId: string, @Param("id") id: string, @Body() body: unknown) {
    await this.contacts.setActive(u, companyId, id, parse(z.object({ active: z.boolean(), reason: z.string().trim().max(500).nullish(), newPrimaryId: z.string().uuid().nullish() }), body)); return { ok: true };
  }

  @Delete(":id")
  async remove(@CurrentUser() u: AuthUser, @Param("companyId") companyId: string, @Param("id") id: string) { await this.contacts.remove(u, companyId, id); return { ok: true }; }
}
