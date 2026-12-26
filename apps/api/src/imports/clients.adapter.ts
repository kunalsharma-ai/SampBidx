import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import type { Company, Contact, Prisma } from "@prisma/client";
import { companyDomain, contactCategory, contactMarks, identityKeys, MATCH_REASON, readClientRow, sameContact, type ClientRow, type CompanyIdentity, type ContactInput } from "@sampbidx/core";
import { ClientIntakeService, type CompanyIndex } from "../directory/client-intake.service";
import { lockCompanies } from "../directory/companies.service";
import { portions, type ImportAdapter, type Plan, type PlanInput, type RowResult } from "./kinds";

type Target = { id: string; row?: number; now: Record<string, unknown>; contacts: { name: string; email: string | null; altEmail?: string | null }[]; add: ContactInput[]; set: Record<string, unknown>; type?: "BOTH"; sources: string[] };
const target = (c: Company & { contacts: Contact[] }): Target => ({ id: c.id, now: { ...c }, contacts: c.contacts.map((x) => ({ name: x.name, email: x.email, altEmail: x.altEmail })), add: [], set: {}, sources: c.sources });
const LISTS: Record<string, string> = { industry: "industries", clientCategory: "businessCategories", entityType: "companyTypes", companySize: "companySizes", paymentTerms: "paymentTerms" };

/** The match rules a person left on for this file. */
export function findCompany(index: CompanyIndex, c: CompanyIdentity, rules: Set<string>) {
  const hit = index.find({ name: c.name, website: rules.has("website") ? c.website : null, taxId: rules.has("tax") ? c.taxId : null, registrationNo: rules.has("registration") ? c.registrationNo : null });
  return hit && (hit.reason !== "name" || rules.has("name")) ? hit : null;
}
export const rowKeys = (c: CompanyIdentity, rules: Set<string>) => identityKeys(c).filter((k) => rules.has(k.reason));

/** Free company numbers in one step, continuing the normal ones. */
export async function companyCodes(tx: Prisma.TransactionClient, tenantId: string, prefix: "CL" | "VN", n: number) {
  const year = new Date().getUTCFullYear(), name = `company:${year}`, out: string[] = [];
  while (out.length < n) {
    const want = n - out.length;
    const c = await tx.counter.upsert({ where: { tenantId_name: { tenantId, name } }, create: { tenantId, name, value: want }, update: { value: { increment: want } } });
    const list = Array.from({ length: want }, (_, i) => `${prefix}-${year}-${String(c.value - want + 1 + i).padStart(4, "0")}`);
    const taken = new Set((await tx.company.findMany({ where: { tenantId, code: { in: list } }, select: { code: true } })).map((x) => x.code));
    out.push(...list.filter((x) => !taken.has(x)));
  }
  return out;
}

@Injectable()
export class ClientsAdapter implements ImportAdapter {
  constructor(private intake: ClientIntakeService) {}
  lock(tx: Prisma.TransactionClient, tenantId: string) { return lockCompanies(tx, tenantId); }

  async plan(i: PlanInput): Promise<Plan> {
    const { tx, tenantId, rules, u } = i;
    const read = i.rows.map((r) => {
      const x = readClientRow(r.cells, i.mapping);
      for (const [k, list] of Object.entries(LISTS)) if (x.company[k]) x.company[k] = i.spell(list, x.company[k] as string);
      if (x.contact?.department) x.contact.department = i.spell("departments", x.contact.department);
      return { row: r.row, ...x };
    });
    const index = await this.intake.index(tenantId); await this.intake.refresh(tx, tenantId, index);
    const hits = new Map(read.flatMap((r) => { const h = r.errors.length ? null : findCompany(index, r.company, rules); return h ? [[r.row, h] as const] : []; }));
    const known = new Map((await tx.company.findMany({ where: { tenantId, id: { in: [...new Set([...hits.values()].map((h) => h.company.id))] } }, include: { contacts: true } })).map((c) => [c.id, target(c)]));
    const fresh: Target[] = [], byKey = new Map<string, Target>(), results: RowResult[] = [];
    /** What the row adds to a company that is there already. Nothing written there is ever replaced. */
    const complete = (t: Target, r: ClientRow) => {
      let n = 0;
      for (const [k, v] of Object.entries(r.company)) if (v && k !== "type" && k !== "name" && !t.now[k]) { t.now[k] = v; t.set[k] = v; n++; }
      const person = !!r.contact && !t.contacts.some((c) => sameContact(c, r.contact as ContactInput));
      if (person) { t.contacts.push(r.contact as ContactInput); t.add.push(r.contact as ContactInput); }
      return { fields: n, person };
    };
    for (const r of read) {
      const base = { row: r.row, name: r.company.name, detail: r.contact?.name ?? "", notes: [...r.notes], bad: r.bad };
      if (r.errors.length) { results.push({ ...base, state: "error", notes: [...r.errors, ...r.notes] }); continue; }
      const choice = i.decisions[String(r.row)], hit = hits.get(r.row), t = hit && known.get(hit.company.id);
      const match = hit ? { id: hit.company.id, code: hit.company.code, name: hit.company.name, reason: MATCH_REASON[hit.reason] } : undefined;
      if (choice === "skip") { results.push({ ...base, state: "skip", match }); continue; }
      if (hit && t && choice !== "new") {
        // Two companies can share a name. With different websites nobody but a person can tell.
        const a = companyDomain(r.company.website), z = companyDomain(hit.company.website);
        if (hit.reason === "name" && a && z && a !== z && choice !== "fill") { results.push({ ...base, state: "check", match, notes: [`Same name, but another website (${z})`, ...base.notes] }); continue; }
        if (i.existing === "skip" && choice !== "fill") { results.push({ ...base, state: "same", match }); continue; }
        if (t.now.type === "VENDOR") { t.type = "BOTH"; t.now.type = "BOTH"; }
        const c = complete(t, r);
        results.push({ ...base, state: c.fields || c.person || t.type ? "fill" : "same", match, notes: [...(c.fields ? [`Completes ${c.fields} empty ${c.fields === 1 ? "field" : "fields"}`] : []), ...(c.person ? ["Adds the contact"] : []), ...base.notes] });
        continue;
      }
      const keys = rowKeys(r.company, rules), twin = choice === "new" ? undefined : keys.map((k) => byKey.get(k.key)).find(Boolean);
      if (twin) { const c = complete(twin, r); results.push({ ...base, state: c.person ? "person" : "same", sameAsRow: twin.row }); continue; }
      const made: Target = { id: randomUUID(), row: r.row, now: { ...r.company }, contacts: r.contact ? [r.contact] : [], add: r.contact ? [r.contact] : [], set: {}, sources: ["IMPORT"] };
      fresh.push(made); for (const k of keys) if (!byKey.has(k.key)) byKey.set(k.key, made);
      results.push({ ...base, state: "new", match });
    }
    const filled = [...known.values()].filter((t) => Object.keys(t.set).length || t.add.length || t.type);
    return {
      results, added: fresh.length, updated: filled.length, contacts: [...fresh, ...filled].reduce((a, t) => a + t.add.length, 0),
      save: async (db, step) => {
        let n = 0;
        const codes = fresh.length ? await companyCodes(db, tenantId, "CL", fresh.length) : [];
        for (const part of portions(fresh)) {
          await db.company.createMany({ data: part.map((t, x) => { const { currency, ...c } = t.now as Record<string, string | null>; return { ...(c as { name: string; type: "CLIENT" }), currency: currency ?? "USD", id: t.id, tenantId, code: codes[n + x], sources: t.sources, createdById: u.id }; }) });
          n += part.length; await step(n);
        }
        for (const t of filled) { await db.company.update({ where: { id: t.id }, data: { ...t.set, ...(t.type ? { type: t.type } : {}), sources: [...new Set([...t.sources, "IMPORT"])] } }); if (++n % 100 === 0) await step(n); }
        const contacts = [...fresh, ...filled].flatMap((t) => { const had = t.contacts.length - t.add.length; const lead = had ? -1 : Math.max(0, t.add.findIndex((c) => c.category === "PRIMARY")); return t.add.map((c, x) => ({ ...c, ...contactMarks(contactCategory(c), x === lead), tenantId, companyId: t.id, createdById: u.id })); });
        for (const part of portions(contacts, 1000)) await db.contact.createMany({ data: part });
      },
    };
  }
}
