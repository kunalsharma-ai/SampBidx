import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { cellValue, countryOf, manyValues, masterKey, masterLooseKey, masterProblem, masterTidy, PLACE_LISTS } from "@sampbidx/core";
import { can } from "../common/context";
import { placeId, plainText } from "../master/places";
import { portions, type ImportAdapter, type Plan, type PlanInput, type RowResult } from "./kinds";

/** Entries for one list of Master Data. An entry that is there already, also in another spelling, stays as it is. */
@Injectable()
export class MasterAdapter implements ImportAdapter {
  lock(tx: Prisma.TransactionClient, tenantId: string) { return tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`; }

  async plan(i: PlanInput): Promise<Plan> {
    const { tx, tenantId, u } = i, list = i.list as string, place = PLACE_LISTS.includes(list), prices = can(u, "view_selling");
    const read = i.rows.map((r) => {
      const errors: string[] = [], bad: string[] = [], notes: string[] = [], no = (k: string, t: string) => { bad.push(k); errors.push(t); };
      const cell = (k: string) => (i.mapping[k] === undefined ? "" : cellValue(r.cells[i.mapping[k]]));
      for (const f of i.fields) if (cell(f.key).length > f.max) no(f.key, `${f.label} is longer than ${f.max} characters`);
      const value = masterTidy(list, cell("value").replace(/\s+/g, " ")), problem = value ? masterProblem(list, value) : null; if (!value) no("value", "Name is missing"); else if (problem) no("value", problem);
      const data: Record<string, unknown> = {}; let key = masterKey(value);
      if (place) {
        const country = countryOf(cell("country")); if (!country) no("country", cell("country") ? `Unknown country "${cell("country").slice(0, 60)}"` : "Country is missing");
        const state = list === "cities" ? cell("state") : ""; key = placeId(list, country ?? "", state, value);
        Object.assign(data, { country, state, timeZone: cell("timeZone") ? i.spell("timeZones", cell("timeZone")) : "", search: plainText(value) });
      }
      if (list === "departments") data.ref = value;
      if (list === "designations") { const d = manyValues(cell("departments")).map((x) => i.spell("departments", x)); if (d.length) data.departments = d.slice(0, 20); }
      if (list === "products") {
        const price = cell("price").replace(/[, ]/g, ""), currency = cell("currency").toUpperCase();
        if (price && !/^\d{1,12}(\.\d{1,4})?$/.test(price)) no("price", `Selling price "${cell("price").slice(0, 40)}" is not a number`); else if (price && !prices) notes.push("You may not set selling prices, so the price is left out");
        if (currency && !/^[A-Z]{3}$/.test(currency)) no("currency", `Currency "${cell("currency").slice(0, 20)}" is not a three-letter code`);
        for (const [k, v] of [["sku", cell("sku")], ["unit", cell("unit")], ["price", prices ? price : ""], ["currency", currency]]) if (v) data[k] = v;
      }
      return { row: r.row, value, key, data, note: cell("note") || null, detail: place ? [cell("state"), cell("country")].filter(Boolean).join(", ") : cell("note").slice(0, 80), errors, bad, notes };
    });
    const have = await tx.masterItem.findMany({ where: { tenantId, list }, select: { id: true, value: true, valueKey: true, active: true } });
    const byKey = new Map(have.map((x) => [x.valueKey, x])), byLoose = place ? new Map<string, (typeof have)[number]>() : new Map(have.map((x) => [masterLooseKey(x.value), x]));
    const shared = new Set<string>(); if (place) for (const part of portions(read, 2000)) for (const p of await tx.place.findMany({ where: { id: { in: part.map((r) => r.key) } }, select: { id: true } })) shared.add(p.id);
    const inFile = new Map<string, number>(), results: RowResult[] = [], fresh: typeof read = [], back: string[] = [];
    for (const r of read) {
      const base = { row: r.row, name: r.value, detail: r.detail, notes: r.notes, bad: r.bad };
      if (r.errors.length) { results.push({ ...base, state: "error", notes: r.errors }); continue; }
      const choice = i.decisions[String(r.row)]; if (choice === "skip") { results.push({ ...base, state: "skip" }); continue; }
      const loose = place ? r.key : masterLooseKey(r.value) || r.key, twin = inFile.get(loose); if (twin && choice !== "new") { results.push({ ...base, state: "same", sameAsRow: twin }); continue; }
      const old = byKey.get(r.key) ?? (choice === "new" ? undefined : byLoose.get(loose));
      const match = old ? { id: null, code: "", name: old.value, reason: old.active ? "Already in the list" : "Was deactivated earlier" } : undefined;
      if (!inFile.has(loose)) inFile.set(loose, r.row);
      if (old?.active || (!old && shared.has(r.key))) { results.push({ ...base, state: "same", match: match ?? { id: null, code: "", name: r.value, reason: "Already in the list" } }); continue; }
      // Somebody removed it on purpose, so it only comes back when a person says so.
      if (old) { if (choice === "fill" || (i.existing === "fill" && !choice)) { back.push(old.id); results.push({ ...base, state: "fill", match, notes: ["Becomes active again", ...r.notes] }); } else results.push({ ...base, state: "check", match }); continue; }
      fresh.push(r); byKey.set(r.key, { id: "", value: r.value, valueKey: r.key, active: true }); results.push({ ...base, state: "new" });
    }
    return {
      results, added: fresh.length, updated: back.length, contacts: 0,
      save: async (db, step) => {
        let n = 0;
        for (const part of portions(fresh, 1000)) { await db.masterItem.createMany({ data: part.map((r) => ({ tenantId, list, value: r.value, valueKey: r.key, note: r.note, data: r.data as object, createdById: u.id })), skipDuplicates: true }); n += part.length; await step(n); }
        if (back.length) await db.masterItem.updateMany({ where: { tenantId, id: { in: back } }, data: { active: true } });
      },
    };
  }
}
