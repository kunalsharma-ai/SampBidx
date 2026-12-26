import { BadRequestException, CallHandler, Controller, ExecutionContext, ForbiddenException, Get, Injectable, NotFoundException, Param, type NestInterceptor } from "@nestjs/common";
import type { CustomField } from "@prisma/client";
import { customValue, type ControlView, type CustomFieldDef, type CustomRecord } from "@sampbidx/core";
import { concatMap, from, map, Observable } from "rxjs";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import { can, type AuthUser } from "../common/context";
import { CurrentUser } from "../common/decorators";
import { bidWhere } from "../common/scope";

type Req = { method: string; route?: { path?: string }; params: Record<string, string>; body?: Record<string, unknown>; user?: AuthUser };
type Kind = "company" | "bid" | "contact";
/** Where records with own fields are saved. `made`: the record is new, so its id comes with the answer. */
const SAVES: Record<string, { kind: Kind; made?: boolean; id?: string; /** Where the answer has the id */ key?: string }> = {
  "POST /companies": { kind: "company", made: true }, "PATCH /companies/:id": { kind: "company", id: "id" }, "POST /desk/vendors": { kind: "company", made: true },
  "POST /bids": { kind: "bid", made: true }, "PATCH /bids/:id": { kind: "bid", id: "id" },
  "POST /companies/:companyId/contacts": { kind: "contact", made: true }, "POST /bid-form/clients/:id/contacts": { kind: "contact", made: true, key: "contactId" }, "PATCH /companies/:companyId/contacts/:id": { kind: "contact", id: "id" },
};
const sides = (type: string): CustomRecord[] => (type === "BOTH" ? ["client", "vendor"] : type === "VENDOR" ? ["vendor"] : ["client"]);
export const fieldView = (f: CustomField): CustomFieldDef => ({ id: f.id, record: f.record as CustomRecord, key: f.key, label: f.label, hint: f.hint, type: f.type as CustomFieldDef["type"], options: f.options, required: f.required, order: f.order });

@Injectable()
export class CustomFieldsService {
  constructor(private prisma: PrismaService, private catalog: CatalogService) {}
  /** The fields the Console added for an organisation, in their order. */
  fields = (tenantId: string | null, records?: CustomRecord[]) => this.catalog.controls.customFields.filter((f) => !f.archivedAt && (!f.tenantId || f.tenantId === tenantId) && (!records || records.includes(f.record as CustomRecord)));

  /** Checks what was sent. A new record needs every required field; a change only what it touches. */
  check(tenantId: string, records: CustomRecord[], given: unknown, fresh: boolean): { fieldId: string; record: string; value: string | null }[] {
    const box = (given && typeof given === "object" && !Array.isArray(given) ? given : {}) as Record<string, unknown>, out: { fieldId: string; record: string; value: string | null }[] = [], bad: { path: string; message: string }[] = [];
    for (const f of this.fields(tenantId, records)) {
      if (!fresh && !(f.id in box)) continue; const r = customValue(fieldView(f), box[f.id]);
      if ("problem" in r) bad.push({ path: `extraFields.${f.id}`, message: r.problem }); else if (f.id in box) out.push({ fieldId: f.id, record: f.record, value: r.value });
    }
    if (bad.length) throw new BadRequestException({ message: bad[0].message, fields: bad }); return out;
  }
  async save(u: AuthUser, recordId: string, values: { fieldId: string; record: string; value: string | null }[]) {
    for (const v of values) {
      const at = { record: v.record, recordId, fieldId: v.fieldId };
      if (v.value === null) await this.prisma.customValue.deleteMany({ where: at });
      else await this.prisma.customValue.upsert({ where: { record_recordId_fieldId: at }, create: { ...at, tenantId: u.tenantId as string, value: v.value, byId: u.id }, update: { value: v.value, byId: u.id } });
    }
  }
}

/** Gives a record its own fields, and takes out of answers what the Console Admin hid. */
@Injectable()
export class ControlInterceptor implements NestInterceptor {
  constructor(private prisma: PrismaService, private custom: CustomFieldsService, private catalog: CatalogService) {}

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (ctx.getType() !== "http") return next.handle();
    const req = ctx.switchToHttp().getRequest<Req>(), u = req.user, operation = `${req.method} ${(req.route?.path ?? "").replace(/^\/api(?=\/)/, "")}`; if (!u?.tenantId) return next.handle();
    const hidden = Object.entries(u.controls?.view.fields ?? {}).some(([, e]) => e.state === "off") ? hiddenPaths(u.controls!.view, operation, this.savesOf) : [];
    const seen = (v: unknown) => (hidden.length ? without(v, hidden) : v);
    const at = SAVES[operation]; if (!at || !req.body || typeof req.body !== "object") return hidden.length ? next.handle().pipe(map(seen)) : next.handle();
    const given = req.body.extraFields; delete req.body.extraFields; if (given === undefined && !at.made) return next.handle().pipe(map(seen));
    const type = at.kind !== "company" ? "" : at.made ? (operation === "POST /desk/vendors" ? "VENDOR" : String(req.body.type ?? "CLIENT")) : (await this.prisma.company.findFirst({ where: { id: req.params[at.id as string], tenantId: u.tenantId }, select: { type: true } }))?.type ?? "CLIENT";
    const values = this.custom.check(u.tenantId, at.kind === "company" ? sides(type) : [at.kind], given, !!at.made);
    return next.handle().pipe(concatMap((v) => from((async () => { const id = at.made ? (v as Record<string, string | undefined> | null)?.[at.key ?? "id"] : req.params[at.id as string]; if (id && values.length) await this.custom.save(u, id, values); return seen(v); })())));
  }
  private savesOf = (id: string) => this.catalog.controls.map.fields.get(id)?.field.saves ?? [];
}

/** Names of hidden values in the answers of the same part of the API: a client's tax number in "/companies" and "/companies/:id". */
function hiddenPaths(view: ControlView, operation: string, saves: (id: string) => string[]): string[] {
  // A list of parts of the program: "name" and "state" there are not the ones of the company profile
  if (operation === "GET /company/features") return [];
  const part = (op: string) => op.split(" ")[1].split("/")[1], out = new Set<string>();
  for (const [id, e] of Object.entries(view.fields)) if (e.state === "off") for (const s of saves(id)) { const [m, p, k] = s.split(" "); if (part(`${m} ${p}`) === part(operation) && !k.includes(".")) out.add(k); }
  return [...out];
}
const empty = (v: unknown) => (typeof v === "string" ? "" : Array.isArray(v) ? [] : null);
/** Empties the values in the record itself and in the rows of a list. The kind of value stays, so that no page breaks. */
function without(v: unknown, keys: string[]): unknown {
  const one = (x: unknown): unknown => { if (!x || typeof x !== "object" || Array.isArray(x) || x instanceof Date || Buffer.isBuffer(x)) return x; const o = { ...(x as Record<string, unknown>) }; for (const k of keys) if (k in o) o[k] = empty(o[k]); return o; };
  if (Array.isArray(v)) return v.map(one); if (!v || typeof v !== "object" || Buffer.isBuffer(v) || (v as object).constructor !== Object) return v;
  const o = one(v) as Record<string, unknown>; for (const k of ["items", "rows"]) if (Array.isArray(o[k])) o[k] = (o[k] as unknown[]).map(one); return o;
}

@Controller("extra-fields")
export class CustomFieldsController {
  constructor(private prisma: PrismaService, private custom: CustomFieldsService) {}
  /** The added fields of one record with their values. Whoever may open the record sees them. */
  @Get(":kind/:id")
  async one(@CurrentUser() u: AuthUser, @Param("kind") kind: string, @Param("id") id: string) {
    const tenantId = u.tenantId as string; if (!tenantId) throw new ForbiddenException("Console accounts cannot open client business data"); let records: CustomRecord[] = [];
    const side = async (companyId: string) => { const c = await this.prisma.company.findFirst({ where: { id: companyId, tenantId }, select: { type: true } }); if (!c) throw new NotFoundException("Not found"); const s = sides(c.type).filter((x) => can(u, x === "client" ? "clients" : "vendors")); if (!s.length) throw new ForbiddenException("You cannot open this record"); return s; };
    if (kind === "company") records = await side(id);
    else if (kind === "bid") { if (!can(u, "bids") || !(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), select: { id: true } }))) throw new NotFoundException("Not found"); records = ["bid"]; }
    else if (kind === "contact") { const c = await this.prisma.contact.findFirst({ where: { id, tenantId }, select: { companyId: true } }); if (!c) throw new NotFoundException("Not found"); await side(c.companyId); records = ["contact"]; }
    else throw new NotFoundException("Not found");
    const fields = this.custom.fields(tenantId, records), values = new Map((await this.prisma.customValue.findMany({ where: { tenantId, recordId: id, fieldId: { in: fields.map((f) => f.id) } } })).map((v) => [v.fieldId, v.value]));
    return fields.map((f) => ({ ...fieldView(f), value: values.get(f.id) ?? null }));
  }
}
