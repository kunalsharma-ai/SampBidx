import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import type { Prisma } from "@prisma/client";
import { cellValue, companyNameKey, countryByCode, countryOf, identityKeys, manyValues, MATCH_REASON, normDomain, VENDOR_CHANNELS, VENDOR_COLUMNS, VENDOR_PRIORITIES, type ImportMode } from "@sampbidx/core";
import { ClientIntakeService } from "../directory/client-intake.service";
import { lockCompanies } from "../directory/companies.service";
import { companyCodes, findCompany } from "./clients.adapter";
import { portions, type ImportAdapter, type Plan, type PlanInput, type RowResult } from "./kinds";

const LABEL = new Map([...VENDOR_COLUMNS.map((c) => [c.k, c.label] as const), ["vendorStatus", "Status"] as const, ["vendorPriority", "Priority"] as const]);
const CHANNELS = new Map(Object.entries(VENDOR_CHANNELS).flatMap(([k, v]) => [[k.toLowerCase(), k], [v.toLowerCase(), k], [v.toLowerCase().replace("-", ""), k]]));
const okMail = (v: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(v);
type Value = string | number | string[];
interface Person { name: string; email: string; phone: string | null }
interface Known { id: string; code: string; name: string; type: string; priorityLocked: boolean; sources: string[]; now: Record<string, unknown>; emails: Set<string>; set: Record<string, Value>; add: Person[]; hadContact: boolean; join: boolean }
const show = (v: unknown) => (Array.isArray(v) ? (v.every((x) => typeof x === "string" && /^[A-Z]{2}$/.test(x) && countryByCode(x)) ? v.map((x) => countryByCode(x)!.name) : v).join(", ") : String(v ?? "")).slice(0, 80);
const empty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
const same = (a: unknown, b: unknown) => (Array.isArray(a) && Array.isArray(b) ? [...a].sort().join("|") === [...b].sort().join("|") : String(a ?? "") === String(b ?? ""));

@Injectable()
export class VendorsAdapter implements ImportAdapter {
  constructor(private intake: ClientIntakeService) {}
  lock(tx: Prisma.TransactionClient, tenantId: string) { return lockCompanies(tx, tenantId); }

  /** One row: what it says and what is wrong with it. */
  private read(cells: string[], i: PlanInput) {
    const errors: string[] = [], bad: string[] = [], no = (k: string, t: string) => { bad.push(k); errors.push(t); };
    const cell = (k: string) => (i.mapping[k] === undefined ? "" : cellValue(cells[i.mapping[k]]));
    for (const f of i.fields) if (cell(f.key).length > f.max) no(f.key, `${f.label} is longer than ${f.max} characters`);
    const name = cell("name").replace(/\s+/g, " "), email = cell("email").replace(/^mailto:/i, "").toLowerCase();
    if (name.length < 2) no("name", "Company name is missing");
    if (!email) no("email", "E-mail is missing"); else if (!okMail(email)) no("email", `"${email.slice(0, 60)}" is not a valid e-mail address`);
    const country = (k: string, v: string) => { const c = countryOf(v); if (!c) no(k, `Unknown country "${v.slice(0, 60)}"`); return c; };
    const home = cell("country") ? country("country", cell("country")) : null, covers = manyValues(cell("countriesCovered")).map((v) => country("countriesCovered", v)).filter((x): x is string => !!x);
    const audiences = manyValues(cell("audiences")).flatMap((x) => x.split("/")).map((x) => x.trim().toUpperCase()).filter(Boolean).map((x) => (["HEALTHCARE", "HEALTHCARE PROFESSIONALS", "PHYSICIANS"].includes(x) ? "HCP" : x));
    for (const x of audiences) if (!["B2B", "B2C", "HCP"].includes(x)) no("audiences", `Unknown audience "${x.slice(0, 40)}". Use B2B, B2C or HCP`);
    const currency = cell("currency").toUpperCase(); if (currency && !/^[A-Z]{3}$/.test(currency)) no("currency", `Currency "${cell("currency")}" is not a three-letter code`);
    const pr = cell("priority"), priority = pr.match(/^[pP]?(?:riority\s*)?([1-4])\b/)?.[1] ?? Object.entries(VENDOR_PRIORITIES).find(([, v]) => v.name.toLowerCase() === pr.toLowerCase())?.[0]; if (pr && !priority) no("priority", `Priority "${pr}" is not 1 to 4`);
    const st = cell("status").toLowerCase(), status = !st ? null : ["active", "yes", "1", "true"].includes(st) ? "ACTIVE" : ["inactive", "no", "0", "false"].includes(st) ? "INACTIVE" : undefined; if (status === undefined) no("status", `Status "${cell("status")}" is not Active or Inactive`);
    const panel = cell("panelSize").replace(/[, ]/g, ""); if (panel && !/^\d{1,9}$/.test(panel)) no("panelSize", `Panel size "${cell("panelSize")}" is not a whole number`);
    const channel = cell("preferredChannel") ? CHANNELS.get(cell("preferredChannel").toLowerCase()) : null; if (channel === undefined) no("preferredChannel", `Unknown way of communication "${cell("preferredChannel")}"`);
    if (cell("website") && !normDomain(cell("website"))) no("website", `Website "${cell("website").slice(0, 60)}" is not a web address`);
    const values: Record<string, Value> = {};
    if (!errors.length) {
      const list = (k: string, key: string, max: number) => [...new Set(manyValues(cell(k)).map((v) => i.spell(key, v.slice(0, max))))];
      const raw: Record<string, Value | null | undefined> = {
        name, website: cell("website"), country: home, state: cell("state"), city: cell("city"), registeredAddress: cell("registeredAddress"), taxId: cell("taxId"), registrationNo: cell("registrationNo"), services: list("services", "vendorTypes", 80),
        countriesCovered: [...new Set(covers)], methodologies: list("methodologies", "methodologies", 80), specializations: list("specializations", "industries", 120), audiences: [...new Set(audiences)], panelSize: panel ? Number(panel) : null, sampleCapabilities: cell("sampleCapabilities"),
        preferredChannel: channel, paymentTerms: cell("paymentTerms") && i.spell("paymentTerms", cell("paymentTerms")), currency, vendorStatus: status, vendorPriority: priority ? Number(priority) : null, notes: cell("notes"),
      };
      for (const [k, v] of Object.entries(raw)) if (!empty(v)) values[k] = v as Value; // an empty cell never wipes what is already known
    }
    return { name, code: cell("code").toLowerCase(), email, values, errors, bad, contact: { name: cell("contactName") || name.slice(0, 120), email, phone: cell("phone") || null } as Person };
  }

  async plan(i: PlanInput): Promise<Plan> {
    const { tx, tenantId, rules, u } = i;
    const index = await this.intake.index(tenantId); await this.intake.refresh(tx, tenantId, index);
    const all = await tx.company.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, code: true, contacts: { select: { email: true } } } });
    const byCode = new Map(all.map((k) => [k.code.toLowerCase(), k.id])), byMail = new Map(all.flatMap((k) => k.contacts.filter((c) => c.email).map((c) => [c.email!.toLowerCase(), k.id] as const)));
    const read = i.rows.map((r) => ({ row: r.row, ...this.read(r.cells, i) }));
    const hitOf = (r: (typeof read)[number]): { id: string; reason: string } | null => {
      if (r.errors.length) return null;
      const code = rules.has("code") && r.code ? byCode.get(r.code) : undefined; if (code) return { id: code, reason: "Same Vendor ID" };
      const mail = rules.has("email") ? byMail.get(r.email) : undefined; if (mail) return { id: mail, reason: "Same email" };
      const c = findCompany(index, { name: r.name, website: r.values.website as string, taxId: r.values.taxId as string, registrationNo: r.values.registrationNo as string }, rules);
      return c ? { id: c.company.id, reason: MATCH_REASON[c.reason] } : null;
    };
    const hits = new Map(read.flatMap((r) => { const h = hitOf(r); return h ? [[r.row, h] as const] : []; }));
    const known = new Map((await tx.company.findMany({ where: { tenantId, id: { in: [...new Set([...hits.values()].map((h) => h.id))] } }, include: { contacts: true } })).map((c) => [c.id, { id: c.id, code: c.code, name: c.name, type: c.type, priorityLocked: c.priorityLocked, sources: c.sources, now: { ...c } as Record<string, unknown>, emails: new Set(c.contacts.map((x) => x.email?.toLowerCase() ?? "")), set: {}, add: [], hadContact: !!c.contacts.length, join: false } satisfies Known as Known]));
    const inFile = new Map<string, number>(), results: RowResult[] = [], fresh: { id: string; data: Record<string, Value>; contact: Person }[] = [];
    for (const r of read) {
      const base = { row: r.row, name: r.name, detail: r.email, notes: [] as string[], bad: r.bad };
      if (r.errors.length) { results.push({ ...base, state: "error", notes: r.errors }); continue; }
      const choice = i.decisions[String(r.row)], hit = hits.get(r.row), t = hit && known.get(hit.id), match = hit && t ? { id: t.id, code: t.code, name: t.name, reason: hit.reason } : undefined;
      if (choice === "skip") { results.push({ ...base, state: "skip", match }); continue; }
      const ids = [...(rules.has("email") ? [`m:${r.email}`] : []), ...identityKeys({ name: r.name, website: r.values.website as string, taxId: r.values.taxId as string, registrationNo: r.values.registrationNo as string }).filter((k) => rules.has(k.reason)).map((k) => k.key)];
      if (!companyNameKey(r.name) && rules.has("name")) ids.push(`n:${r.name.toLowerCase()}`);
      const twin = choice === "new" ? undefined : ids.map((k) => inFile.get(k)).find(Boolean); for (const k of ids) if (!inFile.has(k)) inFile.set(k, r.row);
      if (twin) { results.push({ ...base, state: "same", sameAsRow: twin, match }); continue; }
      if (t && choice !== "new") {
        const vendor = t.type === "VENDOR" || t.type === "BOTH";
        if (!vendor && !choice) { results.push({ ...base, state: "check", match, notes: ["This company is one of your clients"] }); continue; }
        const mode: ImportMode = choice ?? i.existing; if (mode === "skip") { results.push({ ...base, state: "same", match }); continue; }
        const notes: string[] = []; let filled = 0;
        for (const [k, v] of Object.entries(r.values)) {
          if (k === "name" && mode !== "update") continue;
          if (k === "vendorPriority" && t.priorityLocked) { if (!same(t.now[k], v)) notes.push("The priority is locked and stays"); continue; }
          const old = t.now[k]; if (same(old, v)) continue;
          if (empty(old)) { filled++; t.set[k] = v; t.now[k] = v; }
          else if (mode === "update" ) { notes.push(`${LABEL.get(k) ?? k}: ${show(old)} → ${show(v)}`); t.set[k] = v; t.now[k] = v; }
        }
        if (!vendor) { t.join = true; notes.push("Becomes a client and a vendor"); }
        const person = !t.emails.has(r.email); if (person) { t.emails.add(r.email); t.add.push(r.contact); }
        const changed = Object.keys(t.set).length > 0 || person || t.join;
        results.push({ ...base, state: changed ? "fill" : "same", match, notes: [...(filled ? [`Completes ${filled} empty ${filled === 1 ? "field" : "fields"}`] : []), ...(person ? ["Adds the contact"] : []), ...notes] });
        continue;
      }
      fresh.push({ id: randomUUID(), data: r.values, contact: r.contact }); results.push({ ...base, state: "new", match });
    }
    const changed = [...known.values()].filter((t) => Object.keys(t.set).length || t.add.length || t.join);
    return {
      results, added: fresh.length, updated: changed.length, contacts: fresh.length + changed.reduce((a, t) => a + t.add.length, 0),
      save: async (db, step) => {
        let n = 0;
        const codes = fresh.length ? await companyCodes(db, tenantId, "VN", fresh.length) : [];
        for (const part of portions(fresh)) {
          await db.company.createMany({ data: part.map((f, x) => ({ vendorPriority: 3, ...(f.data as { name: string }), id: f.id, type: "VENDOR" as const, tenantId, code: codes[n + x], sources: ["IMPORT"], createdById: u.id })) });
          await db.contact.createMany({ data: part.map((f) => ({ ...f.contact, tenantId, companyId: f.id, isPrimary: true })) });
          await db.vendorActivity.createMany({ data: part.map((f) => ({ tenantId, vendorId: f.id, kind: "REGISTERED", text: `Imported from ${i.fileName}`, byId: u.id })) });
          n += part.length; await step(n);
        }
        for (const t of changed) {
          await db.company.update({ where: { id: t.id }, data: { ...t.set, ...(t.join ? { type: "BOTH" as const } : {}), sources: [...new Set([...t.sources, "IMPORT"])] } });
          if (t.add.length) await db.contact.createMany({ data: t.add.map((c, x) => ({ ...c, tenantId, companyId: t.id, isPrimary: !t.hadContact && !x })) });
          await db.vendorActivity.create({ data: { tenantId, vendorId: t.id, kind: "UPDATED", text: `Updated from ${i.fileName}`, details: { fields: Object.keys(t.set) }, byId: u.id } });
          if (++n % 50 === 0) await step(n);
        }
      },
    };
  }
}
