import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { CustomField } from "@prisma/client";
import { CUSTOM_RECORDS, CUSTOM_TYPES, MASTER_LISTS, masterKey, masterList, type ControlScope, type Effect } from "@sampbidx/core";
import type { Change as Rule, Standing } from "../../controls/control.service";
import type { MasterDesk } from "../desk";
import { change, cols, date, edit, lines, num, only, options, pick, pieces, row, table, text, whole, why, words, yes, area, type Ask, type Command, type Field, type List, type Planned, type Values } from "../kit";

// ---------------------------------------------------------------- every part of the application
const STATE: Record<string, string> = { on: "Open", readonly: "Read only", locked: "Locked", off: "Off", not_included: "Not included" };
const KIND: Record<string, string> = { module: "Module", feature: "Feature", section: "Menu section", entry: "Menu entry", page: "Page", form: "Form", field: "Field", widget: "Widget", list: "List", operation: "Operation", item: "List entry" };
const SCOPE: Record<ControlScope, string> = { GLOBAL: "Everybody", PLAN: "One plan", TENANT: "One company", WORKSPACE: "One workspace", ROLE: "One role", USER: "One person" };
const ROLES = { super: "Super Admins", admin: "Admins", member: "Members" } as Record<string, string>;
const whom = (s: { scope: string; tenantName: string | null; targetName: string | null }) => [s.targetName, s.tenantName].filter(Boolean).join(", ") || SCOPE[s.scope as ControlScope];
const saidOf = (e: Effect | null) => (e ? [e.state && STATE[e.state], e.label && `Name: ${e.label}`, e.hint && `Hint: ${e.hint}`, e.required === undefined ? null : e.required ? "Required" : "Not required", ...(["level", "order", "default", "min", "max", "minLength", "maxLength"] as const).map((k) => (e[k] === undefined ? null : `${words(k)}: ${e[k]}`))].filter(Boolean).join("; ") : "As built");

/** What the control centre says will happen, in the words of a preview. */
async function effect({ d, u, p }: Ask, c: Rule, from: Effect | null, label: string): Promise<Planned> {
  const w = await d.control.plan({ changes: [c] });
  return {
    label, basis: [from, w.companies.count], changes: [change("effect", `For ${c.scope === "GLOBAL" ? "everybody" : [w.changes[0].target, w.changes[0].company].filter(Boolean).join(", ") || SCOPE[c.scope].toLowerCase()}`, saidOf(from), saidOf(c.effect))],
    warnings: [`This concerns ${w.companies.count} ${w.companies.count === 1 ? "company" : "companies"} and ${w.people} ${w.people === 1 ? "person" : "people"}.`, ...w.warnings, ...(w.dependants.length ? [`These need it and close too: ${w.dependants.map((x) => x.name).join(", ").slice(0, 400)}`] : []), ...(w.pages.length ? [`Pages that close: ${w.pages.map((x) => x.name).join(", ").slice(0, 400)}`] : []), ...(w.kept ? [w.kept] : [])],
    // The preview is the look at the effect that the control centre asks for.
    run: async () => { await d.control.apply(u, { changes: [c], reason: p.reason ?? "", confirm: true }); },
  };
}
const control: List = {
  resource: "control", label: "Control centre", group: "Control", scope: "control.read", description: "Every module, feature, page, form and field. Search for a part to open, limit, lock, hide or rename it.",
  columns: cols({ name: ["Part"], kind: ["Kind"], where: ["Where"], state: ["For everybody", "status"], other: ["Other rules", "number"] }),
  page: (d, q) => pieces(q, 100, (page) => d.control.nodes({ ...(q.q ? { q: q.q.slice(0, 120) } : {}), page: String(page), size: "100" }), (l) => l.map((n) => row(n.key, n.name, { name: n.name, kind: KIND[n.kind] ?? n.kind, where: n.path.map((p) => p.name).join(" / "), state: STATE[n.state], other: n.others }))),
};
const rules: List = {
  resource: "control-rules", label: "Rules in force", group: "Control", scope: "control.read", description: "What differs from the way SampBidX was built, for whom and until when",
  columns: cols({ name: ["Part"], kind: ["Kind"], whom: ["For"], what: ["Rule"], exceptions: ["Exceptions allowed", "boolean"], from: ["From", "date"], until: ["Until", "date"], reason: ["Reason"], by: ["By"], kept: ["Kept in"] }),
  page: async (d, q) => whole((await d.control.rules()).map((s) => row(s.id, s.name, { name: s.name, kind: KIND[s.kind] ?? s.kind, whom: whom(s), what: saidOf(s.effect), exceptions: !s.strict, from: s.startsAt, until: s.until, reason: s.reason, by: s.by, kept: ({ rule: "Control centre", library: "Features", plan: "Plans", company: "Clients" })[s.source] })), q),
};
const history: List = {
  resource: "control-history", label: "History of changes", group: "Control", scope: "control.read",
  columns: cols({ at: ["When", "date"], who: ["Who"], name: ["Part"], what: ["What", "status"], whom: ["For"], reason: ["Reason"] }),
  page: (d, q) => pieces(q, 100, (page) => d.control.history({ ...(q.q ? { q: q.q.slice(0, 120) } : {}), page: String(page), size: "100" }), (l) => l.map((h) => row(h.id, h.nodeName, { at: h.at, who: h.byName, name: h.nodeName, what: words(h.kind), whom: whom(h), reason: h.reason }))),
};
const same = (c: Rule) => (s: Standing) => s.source === "rule" && s.scope === c.scope && (s.tenantId ?? null) === (c.tenantId ?? null) && (s.target ?? null) === (c.target ?? null);
const controlCommands: Command[] = [
  { type: "control.set", label: "Set a rule", description: "Opens, limits, locks, hides or renames this part for the people you choose", scope: "control.write", target: "control", sensitive: true,
    fields: [
      pick("scope", "For whom", { required: true, options: options({ GLOBAL: SCOPE.GLOBAL, PLAN: SCOPE.PLAN, TENANT: SCOPE.TENANT, ROLE: SCOPE.ROLE, USER: SCOPE.USER }) }), pick("plan", "Plan", { source: "plans", help: "For one plan" }), pick("client", "Company", { source: "organisations", help: "For one company, or one role in one company" }), pick("role", "Role", { options: options(ROLES), help: "For one role" }), pick("person", "Person", { source: "users", help: "For one person" }),
      pick("state", "State", { options: options({ on: STATE.on, readonly: STATE.readonly, locked: STATE.locked, off: STATE.off }), help: "Empty: stays as it is" }), text("label", "Another name"), text("hint", "Hint under a field"), pick("required", "A field is required", { options: options({ yes: "Yes", no: "No" }) }), date("startsAt", "From"), date("until", "Until", { help: "Empty: for good" }), yes("exceptions", "Narrower rules may say something else"), why(),
    ],
    async plan(a) {
      const { d, id, p } = a, scope = String(p.scope) as ControlScope, n = await d.prisma.controlNode.findUnique({ where: { key: id } }); if (!n || n.retiredAt) throw new NotFoundException("This part does not exist (any more)");
      const need = (k: string, m: string) => { if (!p[k]) throw new BadRequestException(m); return String(p[k]); }, c: Rule = { node: id, scope, effect: null };
      if (scope === "PLAN") c.target = need("plan", "Choose the plan");
      if (scope === "TENANT") c.tenantId = need("client", "Choose the company");
      if (scope === "ROLE") { c.target = need("role", "Choose the role"); if (p.client) c.tenantId = String(p.client); }
      if (scope === "USER") { const x = await d.prisma.user.findFirst({ where: { id: need("person", "Choose the person"), isPlatform: false }, select: { id: true, tenantId: true } }); if (!x?.tenantId) throw new NotFoundException("Person not found"); c.target = x.id; c.tenantId = x.tenantId; }
      const was = (await d.control.rules()).filter((s) => s.node === id).find(same(c)), e: Effect = { ...was?.effect, ...(p.state ? { state: p.state as Effect["state"] } : {}), ...(p.label ? { label: String(p.label) } : {}), ...(p.hint ? { hint: String(p.hint) } : {}), ...(p.required ? { required: p.required === "yes" } : {}) };
      if (!Object.keys(e).length) throw new BadRequestException("Choose a state or enter another name");
      return effect(a, { ...c, effect: e, strict: !p.exceptions, startsAt: p.startsAt ? new Date(String(p.startsAt)) : null, until: p.until ? new Date(`${p.until}T23:59:59.999Z`) : null }, was?.effect ?? null, n.name);
    } },
  { type: "control.clear", label: "End this rule", description: "Back to the way it was without it", scope: "control.write", target: "control-rules", sensitive: true, when: (r) => r.kept === "Control centre", fields: [why()],
    async plan(a) { const s = (await a.d.control.rules()).find((x) => x.id === a.id && x.source === "rule"); if (!s) throw new NotFoundException("This rule has ended already"); return effect(a, { node: s.node, scope: s.scope, tenantId: s.tenantId, target: s.target, effect: null }, s.effect, s.name); } },
  { type: "control.undo", label: "Take this change back", scope: "control.write", target: "control-history", sensitive: true, when: (r) => ["Rule", "Removed", "Ended"].includes(String(r.what)), fields: [],
    async plan({ d, u, id }) { const h = /^\d{1,18}$/.test(id) ? await d.prisma.controlChange.findUnique({ where: { id: BigInt(id) } }) : null; if (!h) throw new NotFoundException("This entry was not found"); const e = (v: unknown) => saidOf((v as { effect?: Effect } | null)?.effect ?? null); return { label: h.nodeName, basis: null, changes: [change("effect", `For ${whom(h)}`, e(h.after), e(h.before))], run: async () => { await d.control.undo(u, id, { confirm: true }); } }; } },
];

// ---------------------------------------------------------------- own fields
const RECORDS = options(CUSTOM_RECORDS), TYPES = options(CUSTOM_TYPES);
const fieldForm = (f: CustomField): Values => ({ label: f.label, hint: f.hint, options: f.options.join("\n"), required: f.required, order: f.order });
const FIELD: Field[] = [text("label", "Name", { required: true }), text("hint", "Hint"), area("options", "Choices", { help: "For a choice from a list, one per line" }), yes("required", "Required"), num("order", "Place", { min: 0, max: 999 })];
const ownField = async (d: MasterDesk, id: string) => { const f = await d.prisma.customField.findUnique({ where: { id } }); if (!f) throw new NotFoundException("Field not found"); return f; };
const customFields: List = {
  resource: "custom-fields", label: "Own fields", group: "Control", scope: "control.read", description: "Fields added to the forms, for everybody or for one company",
  columns: cols({ label: ["Field"], record: ["On"], type: ["Kind"], client: ["For"], required: ["Required", "boolean"], status: ["Status", "status"] }),
  page: async (d, q) => whole((await d.control.fields()).items.map((f) => row(f.id, f.label, { label: f.label, record: CUSTOM_RECORDS[f.record as keyof typeof CUSTOM_RECORDS], type: CUSTOM_TYPES[f.type as keyof typeof CUSTOM_TYPES], client: f.tenantName ?? "Every company", required: f.required, status: f.archivedAt ? "Taken off" : "In use" }, fieldForm(f))), q),
};
const body = (n: Values) => ({ ...("label" in n ? { label: n.label } : {}), ...("hint" in n ? { hint: n.hint ?? "" } : {}), ...("options" in n ? { options: lines(n.options) } : {}), ...("required" in n ? { required: n.required ?? false } : {}), ...("order" in n ? { order: n.order ?? 0 } : {}) });
const shelve = (type: string, label: string, archived: boolean): Command => ({ type: `custom-field.${type}`, label, scope: "control.write", target: "custom-fields", sensitive: archived, when: (r) => (r.status === "In use") === archived, fields: [], async plan({ d, u, id }) { const f = await ownField(d, id); return { label: f.label, basis: f.updatedAt, changes: [change("status", "Status", f.archivedAt ? "Taken off" : "In use", archived ? "Taken off" : "In use")], warnings: archived ? ["What was entered in it stays and is there again when it comes back."] : [], run: async () => { await d.control.changeField(u, id, { archived }); } }; } });
const fieldCommands: Command[] = [
  { type: "custom-field.create", label: "Add a field", scope: "control.write", target: null, list: "custom-fields", fields: [pick("record", "On", { required: true, options: RECORDS }), pick("type", "Kind", { required: true, options: TYPES }), ...FIELD, pick("client", "Only for this company", { source: "organisations", help: "Empty: for every company" })], plan: async ({ d, u, p }) => ({ label: String(p.label), basis: null, changes: [change("label", "Field", null, p.label), change("record", "On", null, CUSTOM_RECORDS[p.record as keyof typeof CUSTOM_RECORDS])], run: async () => { await d.control.addField(u, { record: p.record, type: p.type, ...body(p), tenantId: p.client ?? null }); } }) },
  edit({ type: "custom-field.update", label: "Edit field", scope: "control.write", target: "custom-fields", fields: FIELD, read: async (d, id) => { const f = await ownField(d, id); return { label: f.label, now: fieldForm(f) }; }, save: async ({ d, u, id }, n, c) => { await d.control.changeField(u, id, body(only(n, c))); } }),
  shelve("archive", "Take off", true), shelve("restore", "Put back", false),
];

// ---------------------------------------------------------------- the lists people choose from
const PLACES = ["states", "cities"];
const entriesOf = async (d: MasterDesk, list: string) => { const out: { value: string; central: boolean; rules: { scope: string; effect: unknown }[] }[] = []; for (let page = 1; page <= 2; page++) { const r = await d.control.entries(list, { page: String(page), size: "100" }); out.push(...r.items); if (page * 100 >= r.total) break; } return out; };
const valueRow = (l: (typeof MASTER_LISTS)[number]) => row(l.key, l.label, { label: l.label, hint: l.hint });
const values: List = {
  resource: "value-lists", label: "Lists to choose from", group: "Control", scope: "control.read", description: "Industries, currencies, units and the other lists every company starts with",
  columns: cols({ label: ["List"], hint: ["Used for"] }),
  page: async (_d, q) => whole(MASTER_LISTS.filter((l) => !PLACES.includes(l.key)).map(valueRow), q),
  async one(d, id) {
    const l = masterList(id); if (!l || PLACES.includes(id)) throw new NotFoundException("List not found"); const e = await entriesOf(d, id);
    return { row: valueRow(l), sections: [table(e.length === 200 ? "Entries (the first 200)" : "Entries", cols({ value: ["Entry"], from: ["From"], state: ["For everybody", "status"] }), e.map((x) => ({ value: x.value, from: x.central ? "Console" : "SampBidX", state: (x.rules.find((r) => r.scope === "GLOBAL")?.effect as Effect | undefined)?.state === "off" ? "Off" : "On" })))] };
  },
};
const known = (id: string) => { const l = masterList(id); if (!l || PLACES.includes(id)) throw new NotFoundException("List not found"); return l; };
const item = async (d: MasterDesk, list: string, value: unknown) => { const key = masterKey(String(value)), x = await d.prisma.masterItem.findFirst({ where: { list, valueKey: key, origin: { in: ["DEFAULT", "PREDEFINED", "CONSOLE"] } }, select: { value: true } }); if (!x) throw new NotFoundException(`"${value}" is not in this list`); return { key, value: x.value }; };
const ENTRY = text("entry", "Entry", { required: true, help: "Exactly as it stands in the list" });
const valueCommands: Command[] = [
  { type: "value-list.add", label: "Add an entry", description: "For every company, also for those that join later", scope: "control.write", target: "value-lists", fields: [text("value", "Entry", { required: true }), text("note", "Note")], async plan({ d, u, id, p }) { const l = known(id); return { label: l.label, basis: null, changes: [change("value", "New entry", null, p.value)], run: async () => { const n = (await d.control.addEntry(u, id, p)).companies; return `It was added for ${n} ${n === 1 ? "company" : "companies"}.`; } }; } },
  { type: "value-list.rename", label: "Rename an entry", description: "In every company. Records keep the wording they were saved with.", scope: "control.write", target: "value-lists", fields: [ENTRY, text("value", "New name", { required: true })], async plan({ d, u, id, p }) { const l = known(id), x = await item(d, id, p.entry); return { label: l.label, basis: x, changes: [change("value", "Entry", x.value, p.value)], run: async () => { await d.control.renameEntry(u, id, { valueKey: x.key, value: p.value }); } }; } },
  ...([["off", "Switch an entry off"], ["on", "Switch an entry on"]] as const).map(([state, label]): Command => ({ type: `value-list.${state}`, label, description: "For everybody. Records that use it keep it.", scope: "control.write", target: "value-lists", fields: [ENTRY, why()], async plan(a) { const l = known(a.id), x = await item(a.d, a.id, a.p.entry), node = `item:${a.id}:${x.key}`, was = (await a.d.control.rules()).find((s) => s.node === node && s.scope === "GLOBAL")?.effect ?? null; return effect(a, { node, scope: "GLOBAL", effect: state === "on" ? null : { state } }, was, `${x.value} (${l.label})`); } })),
];
export const CONTROL_LISTS = [control, rules, history, customFields, values];
export const CONTROL_COMMANDS = [...controlCommands, ...fieldCommands, ...valueCommands];
