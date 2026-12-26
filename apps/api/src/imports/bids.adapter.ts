import { Injectable } from "@nestjs/common";
import type { Prisma, Rfq } from "@prisma/client";
import { cellValue, companyNameKey, countryOf, DUPLICATE_AT, duplicateScore, manyValues, masterKey, normText, ownerKey, titleTokens, type DupInput } from "@sampbidx/core";
import { rfqWhere } from "../common/scope";
import { PrismaService } from "../common/prisma.service";
import { NotifyService } from "../notifications/notify.service";
import { RFQ_FIELDS, RfqService, type RfqInput } from "../ops/rfq.service";
import { hubSettingsOf } from "../performance/news";
import { breathe } from "./file";
import type { ImportAdapter, Plan, PlanInput, RowResult } from "./kinds";

const PRIORITY: Record<string, "LOW" | "NORMAL" | "HIGH" | "URGENT"> = { critical: "URGENT", urgent: "URGENT", high: "HIGH", medium: "NORMAL", normal: "NORMAL", low: "LOW" };

/** Finds similar requests without comparing each row with every request: without a common word in the title two requests never count as the same. */
class Similar<T> {
  private words = new Map<string, Set<number>>(); private items: { input: DupInput; of: T }[] = [];
  private keys(title: string) { const t = titleTokens(title); return t.length ? t : [`= ${normText(title)}`]; }
  put(input: DupInput, of: T) { const n = this.items.push({ input, of }) - 1; for (const k of this.keys(input.title)) { const s = this.words.get(k) ?? new Set<number>(); s.add(n); this.words.set(k, s); } }
  find(input: DupInput): { of: T; score: number; reasons: string[] } | null {
    let best: { of: T; score: number; reasons: string[] } | null = null;
    for (const n of new Set(this.keys(input.title).flatMap((k) => [...(this.words.get(k) ?? [])]))) { const x = this.items[n], s = duplicateScore(input, x.input); if (s.score >= DUPLICATE_AT && s.score > (best?.score ?? 0)) best = { of: x.of, ...s }; }
    return best;
  }
}

/** Bids arrive as requests, exactly like those typed in: same numbers, same owner rules, same duplicate rule. Existing bids are never changed. */
@Injectable()
export class BidsAdapter implements ImportAdapter {
  constructor(private prisma: PrismaService, private rfqs: RfqService, private notify: NotifyService) {}
  lock(tx: Prisma.TransactionClient, tenantId: string) { return this.rfqs.lock(tx, tenantId); }

  async plan(i: PlanInput): Promise<Plan> {
    const { tx, tenantId, u } = i;
    const companies = await tx.company.findMany({ where: { tenantId, type: { not: "VENDOR" }, archivedAt: null }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
    const exact = new Map([...companies].reverse().map((c) => [c.name.trim().toLowerCase(), c.id])), loose = new Map([...companies].reverse().map((c) => [companyNameKey(c.name), c.id]));
    const people = await tx.relationshipOwner.findMany({ where: { tenantId, active: true }, select: { id: true, nameKey: true } }), owners = new Map(people.map((p) => [p.nameKey, p.id])), mustOwn = people.length > 0 && (await hubSettingsOf(this.prisma, tenantId)).requireOwner;
    const owned = new Set(mustOwn ? (await tx.company.findMany({ where: { tenantId, relationshipOwnerId: { in: people.map((p) => p.id) } }, select: { id: true } })).map((c) => c.id) : []);
    const cats = new Map((await tx.masterItem.findMany({ where: { tenantId, list: "projectCategories", active: true }, select: { value: true, valueKey: true } })).map((c) => [c.valueKey, c.value]));
    const known = new Similar<{ id: string; ref: string; title: string }>(); for (const r of await this.rfqs.pool(tx, tenantId)) known.put(r.input, { id: r.id, ref: r.ref, title: r.title });
    const inFile = new Similar<number>(), results: RowResult[] = [], fresh: { data: RfqInput; duplicateOf: string | null }[] = [], refs = new Map<RowResult, { id: string; ref: string; title: string; reasons: string[] }>();
    for (const [n, r] of i.rows.entries()) {
      if (n % 100 === 99) await breathe();
      const errors: string[] = [], bad: string[] = [], notes: string[] = [], no = (k: string, t: string) => { bad.push(k); errors.push(t); };
      const cell = (k: string) => (i.mapping[k] === undefined ? "" : cellValue(r.cells[i.mapping[k]]));
      for (const f of i.fields) if (cell(f.key).length > f.max) no(f.key, `${f.label} is longer than ${f.max} characters`);
      const date = (k: string, label: string) => {
        const v = cell(k); if (!v) return undefined;
        if (/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.test(v)) { no(k, `${label}: write the date as YYYY-MM-DD ("${v}" can be read two ways)`); return undefined; }
        const d = new Date(v); if (isNaN(+d) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100) { no(k, `${label}: "${v.slice(0, 40)}" is not a date`); return undefined; } return d;
      };
      const number = (k: string, label: string, test: RegExp, max: number, say: string) => { const v = cell(k).replace(/[, %]/g, ""); if (!v) return null; if (!test.test(v) || parseFloat(v) > max) { no(k, `${label} "${cell(k).slice(0, 40)}" ${say}`); return null; } return parseFloat(v); };
      const countries: string[] = []; for (const v of manyValues(cell("countries")).flatMap((x) => x.split("/")).map((x) => x.trim()).filter(Boolean)) { const c = countryOf(v); if (c) countries.push(c); else no("countries", `Unknown country "${v.slice(0, 60)}"`); }
      const pr = cell("priority").toLowerCase(); if (pr && !PRIORITY[pr]) no("priority", `Unknown priority "${cell("priority")}". Use Critical, High, Medium or Low`);
      const category = cell("projectCategory"); let projectCategory: string | null = null;
      if (category) { projectCategory = cats.get(masterKey(category)) ?? i.spell("projectCategories", category); }
      const budget = cell("budget").replace(/[, ]/g, ""); if (budget && !/^\d{1,14}(\.\d{1,2})?$/.test(budget)) no("budget", `Budget "${cell("budget").slice(0, 40)}" is not a number`);
      const money = (k: string, label: string) => { const v = cell(k).replace(/[, ]/g, ""); if (v && !/^\d{1,14}(\.\d{1,2})?$/.test(v)) { no(k, `${label} "${cell(k).slice(0, 40)}" is not a number`); return null; } return v || null; }, estimatedValue = money("estimatedValue", "Estimated project value"), expectedRevenue = money("expectedRevenue", "Expected revenue");
      const currency = cell("currency").toUpperCase(); if (currency && !/^[A-Z]{3}$/.test(currency)) no("currency", `Currency "${cell("currency").slice(0, 20)}" is not a three-letter code`);
      const sampleSize = number("sampleSize", "Sample size", /^\d+$/, 10_000_000, "is not a whole number"), loi = number("loi", "LOI", /^\d+(\.\d+)?(min(utes?)?)?$/i, 600, "is not a number of minutes"), ir = number("ir", "IR", /^\d+(\.\d+)?$/, 100, "is not a percentage");
      const client = cell("client"), clientId = exact.get(client.toLowerCase()) ?? (client ? loose.get(companyNameKey(client)) : undefined) ?? null;
      const owner = cell("relationshipOwner"), relationshipOwnerId = owner ? owners.get(ownerKey(owner)) ?? null : null;
      if (owner && !relationshipOwnerId) no("relationshipOwner", `"${owner.slice(0, 60)}" is not an active person in the Relationship Owner Directory`); else if (!owner && mustOwn && !owned.has(clientId ?? "")) no("relationshipOwner", "Business Relationship Owner is missing");
      const words = (k: string, list: string) => manyValues(cell(k)).map((v) => i.spell(list, v)).join(", ") || null, one = (k: string, list: string) => (cell(k) ? i.spell(list, cell(k)) : null);
      const spec = { sampleSize, audience: one("audience", "audiences"), methodology: words("methodology", "methodologies"), loi, ir, languages: words("languages", "languages"), timeline: one("timeline", "timelines") };
      const base = { row: r.row, name: cell("title"), detail: client, bad };
      const p = RFQ_FIELDS.safeParse({
        title: cell("title"), clientId, clientCompany: client || null, contactName: cell("contactName"), contactEmail: cell("contactEmail"), contactPhone: cell("contactPhone"), countries, industry: one("industry", "industries"), projectCategory, priority: PRIORITY[pr] ?? "NORMAL",
        receivedAt: date("receivedAt", "Received date"), dueAt: date("dueAt", "Submission deadline"), description: cell("description"), budget: errors.length ? null : budget || null, currency: /^[A-Z]{3}$/.test(currency) ? currency : null, relationshipOwnerId, estimatedValue, expectedRevenue, source: "UPLOAD", spec: Object.values(spec).some((x) => x !== null) ? Object.fromEntries(Object.entries(spec).filter(([, x]) => x !== null)) : undefined,
      });
      if (!p.success) for (const x of p.error.issues) no(String(x.path[0] === "spec" ? x.path[1] : x.path[0]), x.message);
      if (errors.length || !p.success) { results.push({ ...base, state: "error", notes: [...new Set(errors)] }); continue; }
      if (client && !clientId) notes.push("This client is not in your list, so its name is kept as text");
      const choice = i.decisions[String(r.row)], input = this.rfqs.dupInput(p.data), on = i.rules.has("similar"), twin = on ? inFile.find(input) : null, hit = on ? known.find(input) : null;
      if (choice === "skip") { results.push({ ...base, state: "skip", notes }); continue; }
      inFile.put(input, r.row);
      const row: RowResult = { ...base, state: (twin || hit) && choice !== "new" ? "check" : "new", notes, ...(twin ? { sameAsRow: twin.of } : {}) };
      if (hit) refs.set(row, { ...hit.of, reasons: hit.reasons });
      if (row.state === "new") fresh.push({ data: p.data, duplicateOf: hit?.of.id ?? null });
      results.push(row);
    }
    // Someone who may not open the other bid learns its number, not its title.
    const ids = [...new Set([...refs.values()].map((x) => x.id))], open = new Set(ids.length ? (await tx.rfq.findMany({ where: await rfqWhere(this.prisma, u, { id: { in: ids } }), select: { id: true } })).map((x) => x.id) : []);
    for (const [row, x] of refs) row.match = { id: open.has(x.id) ? x.id : null, code: x.ref, name: open.has(x.id) ? x.title : "", reason: open.has(x.id) ? x.reasons.join(", ") : "Similar bid" };
    const made: Rfq[] = [];
    return {
      results, added: fresh.length, updated: 0, contacts: 0,
      save: async (db, step) => { for (const f of fresh) { made.push(await this.rfqs.write(db, u, f.data, { duplicateOf: f.duplicateOf })); if (made.length % 10 === 0) await step(made.length); } },
      after: async () => {
        for (const r of made) await this.rfqs.announce(u, r, true);
        if (made.length) await this.notify.send((await this.rfqs.managers(tenantId, u.workspaceId)).filter((x) => x !== u.id), { category: "rfq_received", type: "rfq.imported", params: { count: made.length }, link: "/rfqs", tenantId });
      },
    };
  }
}
