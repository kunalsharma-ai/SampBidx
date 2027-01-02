import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { CATALOGUE_FIELD_TYPES, CATALOGUE_KINDS, SHARED_ONE_BY_ONE, type CatalogueKind, type EntryData } from "@sampbidx/core";
import type { MasterDesk } from "../desk";
import { area, change, cols, edit, lines, list, many, options, pick, row, text, whole, yes, type Choices, type Command, type Field, type List, type Values } from "../kit";

const KINDS = Object.keys(CATALOGUE_KINDS) as CatalogueKind[], one = (k: string) => CATALOGUE_KINDS[k as CatalogueKind].one, called = (k: string) => { const o = one(k); return o.charAt(0).toUpperCase() + o.slice(1); };
type Entry = { name: string; description?: string | null; industryKeys: string[]; categoryKey?: string | null; parentKey?: string | null; serviceKeys: string[]; productKeys: string[]; data: unknown };
const entryForm = (e: Entry): Values => { const d = e.data as EntryData; return { name: e.name, description: e.description ?? null, industryKeys: e.industryKeys.join(","), categoryKey: e.categoryKey ?? null, parentKey: e.parentKey ?? null, serviceKeys: e.serviceKeys.join(","), productKeys: e.productKeys.join(","), aka: d.aka ?? null, methodology: d.methodology ?? null, hint: d.hint ?? null, type: d.type ?? null, options: d.options?.map((o) => o.value).join("\n") ?? null, required: d.required ?? false }; };
const DATA = ["aka", "methodology", "hint", "type", "options", "required"];
const HAS: Record<CatalogueKind, string[]> = { INDUSTRY: ["aka"], CATEGORY: ["industryKeys"], PRODUCT: ["industryKeys", "aka"], SERVICE: ["industryKeys", "categoryKey", "productKeys", "methodology", "aka"], SUBSERVICE: ["parentKey"], FIELD: ["type", "options", "required", "hint", "industryKeys", "serviceKeys", "productKeys"] };
const FIELDS = (kind: CatalogueKind) => (c: Choices): Field[] => [
  text("name", "Name", { required: true }), area("description", "Description"),
  ...[many("industryKeys", "Industries", { options: c.catalogue.INDUSTRY, required: ["CATEGORY", "PRODUCT", "SERVICE"].includes(kind) }), pick("categoryKey", "Category", { options: c.catalogue.CATEGORY }), pick("parentKey", "Belongs to the service", { source: "catalogue", required: true }), many("serviceKeys", "Services", { options: c.catalogue.SERVICE }), many("productKeys", "Products", { options: c.catalogue.PRODUCT }),
    pick("type", "Kind of field", { required: true, options: options(CATALOGUE_FIELD_TYPES) }), area("options", "Choices", { help: "One per line" }), yes("required", "Required"), text("hint", "Hint"), text("methodology", "Method"), text("aka", "Other names", { help: "Found by the search too" })].filter((f) => HAS[kind].includes(f.key)),
];
const KEYS = ["industryKeys", "serviceKeys", "productKeys"];
function body(n: Values, had: EntryData = {}) {
  const out: Record<string, unknown> = {}, data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(n)) {
    if (k === "options") data.options = lines(v).map((value) => had.options?.find((o) => o.value === value) ?? { value });
    else if (k === "required") data.required = v ?? false;
    else if (DATA.includes(k)) data[k] = v ?? "";
    else out[k] = KEYS.includes(k) ? list(v) : v || null;
  }
  return { ...out, ...(Object.keys(data).length ? { data } : {}) };
}
const entry = async (d: MasterDesk, key: string) => { const e = await d.prisma.catalogueEntry.findUnique({ where: { key } }); if (!e) throw new NotFoundException("This entry was not found"); return e; };
const SHARE = pick("share", "Give it to", { options: options({ industry: "Clients that have its industry", all: "Every client" }), help: "Empty: to nobody yet" });

const catalogue: List = {
  resource: "catalogue", label: "Catalogue", group: "Catalogue", scope: "catalogue.read", description: "Industries, products, services and fields that clients can choose from",
  columns: cols({ name: ["Entry"], kind: ["Kind"], within: ["Belongs to"], clients: ["Clients with it", "number"], owner: ["Added by"], status: ["Status", "status"] }),
  async page(d, q) {
    const { entries } = await d.catalogue.all(), names = new Map(entries.map((e) => [e.key, e.name]));
    return whole(entries.map((e) => row(e.key, e.name, { name: e.name, kind: called(e.kind), within: [e.parentKey ?? "", e.categoryKey ?? "", ...e.industryKeys].map((k) => names.get(k)).filter(Boolean).join(", "), clients: e.sharedWith, owner: e.owner ?? "SampBidX", status: e.locked ? "Locked" : e.active ? "On" : "Off" }, entryForm(e))), q);
  },
};
const flip = (type: string, label: string, b: { active?: boolean; locked?: boolean }, when: string, to: string, warning?: string): Command => ({ type: `catalogue.${type}`, label, scope: "catalogue.write", target: "catalogue", fields: [], when: (r) => r.status === when, async plan({ d, u, id }) { const e = await entry(d, id); return { label: e.name, basis: e.version, changes: [change("status", "Status", e.locked ? "Locked" : e.active ? "On" : "Off", to)], warnings: warning ? [warning] : [], run: async () => { await d.catalogue.change(u, id, b); } }; } });
const shares = (r: Values) => SHARED_ONE_BY_ONE.some((k) => called(k) === r.kind) && r.owner === "SampBidX";
const entryCommands: Command[] = [
  ...KINDS.map((kind): Command => ({ type: `catalogue.add-${kind.toLowerCase()}`, label: `Add ${/^[aeiou]/.test(one(kind)) ? "an" : "a"} ${one(kind)}`, scope: "catalogue.write", target: null, list: "catalogue", fields: (c) => [...FIELDS(kind)(c), ...(SHARED_ONE_BY_ONE.includes(kind) ? [SHARE] : [])],
    plan: async ({ d, u, p: { share, ...p } }) => ({ label: String(p.name), basis: null, changes: [change("name", called(kind), null, p.name)], run: async () => { const r = await d.catalogue.create(u, { kind, ...body(p), share: { mode: share ?? "none" } }); return SHARED_ONE_BY_ONE.includes(kind) ? `It was added and given to ${r.sharedWith} ${r.sharedWith === 1 ? "client" : "clients"}.` : undefined; } }) })),
  ...KINDS.map((kind): Command => edit({ type: `catalogue.edit-${kind.toLowerCase()}`, label: `Edit ${one(kind)}`, scope: "catalogue.write", target: "catalogue", when: (r) => r.kind === called(kind) && r.status !== "Locked", fields: FIELDS(kind),
    read: async (d, id) => { const e = await entry(d, id); if (e.kind !== kind) throw new BadRequestException("This is another kind of entry"); return { label: e.name, basis: e.version, now: entryForm(e) }; },
    save: async ({ d, u, id }, n, c) => { const e = await entry(d, id); await d.catalogue.change(u, id, body(Object.fromEntries(c.map((k) => [k, n[k]])), e.data as EntryData)); } })),
  flip("on", "Switch on", { active: true }, "Off", "On"), flip("off", "Switch off", { active: false }, "On", "Off", "Nobody can choose it any more. What uses it already keeps it."), flip("lock", "Lock", { locked: true }, "On", "Locked", "It cannot be changed or deleted until it is unlocked."), flip("unlock", "Unlock", { locked: false }, "Locked", "On"),
  { type: "catalogue.share", label: "Give to clients", scope: "catalogue.write", target: "catalogue", when: shares, fields: [{ ...SHARE, required: true, help: undefined }], async plan({ d, u, id, p }) { const e = await entry(d, id); return { label: e.name, basis: e.version, changes: [change("share", "Given to", null, p.share === "all" ? "Every client" : "Clients that have its industry")], run: async () => `It was given to ${(await d.catalogue.shareNow(u, id, { mode: p.share })).sharedWith} clients.` }; } },
  { type: "catalogue.publish", label: "Take into the catalogue", description: "A client added it for itself. The client keeps it, and nobody else gets it by that.", scope: "catalogue.write", target: "catalogue", when: (r) => r.owner !== "SampBidX", fields: [], async plan({ d, u, id }) { const e = await entry(d, id); return { label: e.name, basis: e.version, changes: [change("owner", "Part of", "One client", "The global catalogue")], run: async () => { await d.catalogue.publish(u, id); } }; } },
  { type: "catalogue.delete", label: "Delete", description: "Only what nobody uses", scope: "catalogue.write", target: "catalogue", sensitive: true, when: (r) => r.status !== "Locked", fields: [],
    async plan({ d, u, id }) { const e = await entry(d, id); return { label: e.name, basis: e.version, changes: [change("name", called(e.kind), e.name, null)], run: async () => {
      // The reason SampBidX gives can count the work of its clients, and that is not for the Master Console.
      try { await d.catalogue.drop(u, id); } catch (x) { if (x instanceof ConflictException && (await d.prisma.catalogueEntry.count({ where: { key: id } }))) throw new BadRequestException("It is in use, so it cannot be deleted. Switch it off instead."); throw x; }
    } }; } },
];

const clients: List = {
  resource: "catalogue-clients", label: "Catalogue per client", group: "Catalogue", scope: "catalogue.read", description: "Which industries and products each client can use",
  columns: cols({ client: ["Client"], industries: ["Industries"], products: ["Products"], services: ["Services", "number"], own: ["Own entries", "number"], mayAdd: ["May add services", "boolean"] }),
  async page(d, q) { const { clients: l, entries } = await d.catalogue.all(), names = new Map(entries.map((e) => [e.key, e.name])), said = (k: string[]) => k.map((x) => names.get(x)).filter(Boolean).join(", "); return whole(l.map((c) => row(c.id, c.name, { client: c.name, industries: said(c.industries), products: said(c.products), services: c.services, own: c.own, mayAdd: c.mayAddServices }, access(entries, c))), q); },
};
const access = (entries: { key: string; ownerTenantId?: string | null }[], c: { industries: string[]; products: string[]; mayAddServices: boolean }): Values => { const shared = new Set(entries.filter((e) => !e.ownerTenantId).map((e) => e.key)); return { industries: c.industries.filter((k) => shared.has(k)).join(","), products: c.products.filter((k) => shared.has(k)).join(","), mayAddServices: c.mayAddServices }; };
const mine = async (d: MasterDesk, id: string) => { const { clients: l, entries } = await d.catalogue.all(), c = l.find((x) => x.id === id); if (!c) throw new NotFoundException("Client not found"); return { label: c.name, client: { id, name: c.name }, now: access(entries, c) }; };
const everything = (on: boolean): Command => ({ type: `catalogue-client.${on ? "all" : "none"}`, label: on ? "Give everything" : "Take everything away", scope: "catalogue.write", target: "catalogue-clients", sensitive: true, fields: [], async plan({ d, u, id }) { const m = await mine(d, id); return { label: m.label, client: m.client, basis: m.now, changes: [change("catalogue", "Industries, products and services", null, on ? "All" : "None")], run: async () => { await d.catalogue.everything(u, id, { on }); } }; } });
const clientCommands: Command[] = [
  edit({ type: "catalogue-client.update", label: "Choose industries and products", description: "An industry comes and goes with its services", scope: "catalogue.write", target: "catalogue-clients", fields: (c) => [many("industries", "Industries", { options: c.catalogue.INDUSTRY }), many("products", "Products", { options: c.catalogue.PRODUCT }), yes("mayAddServices", "May add services of its own")], read: mine,
    async save({ d, u, id }, n) { const { now } = await mine(d, id), moved = (k: string, more: object) => { const was = list(now[k]), is = list(n[k]); return [...is.filter((x) => !was.includes(x)).map((key) => ({ key, on: true, ...more })), ...was.filter((x) => !is.includes(x)).map((key) => ({ key, on: false, ...more }))]; }; await d.catalogue.setClient(u, id, { changes: [...moved("industries", { withServices: true }), ...moved("products", {})], policy: { mayAddServices: n.mayAddServices } }); } }),
  everything(true), everything(false),
];
export const CATALOGUE_LISTS = [catalogue, clients];
export const CATALOGUE_COMMANDS = [...entryCommands, ...clientCommands];
