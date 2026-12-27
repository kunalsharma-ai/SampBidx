import { Injectable } from "@nestjs/common";
import type { CustomField } from "@prisma/client";
import { ControlMap, indexRules, masterKey, settleRules, type ControlRule, type ControlViewer, type RuleIndex } from "@sampbidx/core";
import { REGISTRY } from "@sampbidx/core/dist/registry.generated";
import { PrismaService } from "./prisma.service";

const STAYS = /^(GET \/auth\/me|POST \/auth\/(login|logout|change-password|mfa\/verify|activate.*|forgot-password|reset-password)|GET \/events|GET \/health)$/;
/** Without these nobody could sign in, or see why something is closed. The Console cannot switch them off. */
export const alwaysOpen = (operation: string) => STAYS.test(operation);

/**
 * The Console Admin's rules in memory. The highest number of the control history tells whether they changed, also when
 * another server wrote them, so a change applies to the very next request everywhere.
 */
@Injectable()
export class ControlStore {
  readonly map = new ControlMap(REGISTRY);
  index: RuleIndex = new Map();
  rules: ControlRule[] = [];
  customFields: CustomField[] = [];
  version = "";
  /** Rules that differ between the people of one organisation */
  personal = false;
  /** Rules with a beginning or an end: the result depends on the time */
  timed = false;
  private at = 0;
  private running: Promise<void> | null = null;
  private listeners: (() => void)[] = [];
  constructor(private prisma: PrismaService) {}

  onChange(f: () => void) { this.listeners.push(f); }

  /** @param maxAge how old the answer may be, in milliseconds. Requests of people use 0. */
  async ensure(maxAge = 0) {
    if (maxAge && Date.now() - this.at < maxAge) return;
    // Somebody else's check may have read before the change this request must see, so only wait for it, then look again.
    if (this.running) await this.running.catch(() => undefined);
    this.running = this.check().finally(() => { this.running = null; });
    await this.running;
  }
  private async check() {
    const [row] = await this.prisma.$queryRaw<{ v: bigint | null }[]>`SELECT max(id) AS v FROM "ControlChange"`; const version = String(row?.v ?? 0);
    if (version !== this.version) {
      const [rules, customFields] = await Promise.all([this.prisma.controlRule.findMany(), this.prisma.customField.findMany({ orderBy: [{ order: "asc" }, { label: "asc" }] })]);
      this.rules = rules as unknown as ControlRule[]; this.index = indexRules(this.rules); this.customFields = customFields;
      this.personal = rules.some((r) => ["WORKSPACE", "ROLE", "USER"].includes(r.scope) && /^(feature|module):/.test(r.node)); this.timed = rules.some((r) => r.startsAt || r.until);
      this.version = version; for (const f of this.listeners) f();
    }
    this.at = Date.now();
  }

  /** The workspace of a person and those above it. Only looked up when a rule for workspaces of this organisation exists. */
  async workspacesOf(tenantId: string | null, workspaceId: string | null | undefined): Promise<string[]> {
    if (!tenantId || !workspaceId) return [];
    if (!this.rules.some((r) => r.scope === "WORKSPACE" && r.tenantId === tenantId)) return [workspaceId];
    const up = new Map((await this.prisma.workspace.findMany({ where: { tenantId }, select: { id: true, parentId: true } })).map((w) => [w.id, w.parentId]));
    const out: string[] = []; for (let id: string | null | undefined = workspaceId; id && !out.includes(id); id = up.get(id)) out.push(id); return out;
  }

  /** What applies to one node for somebody, or null when no rule speaks about it. */
  state(node: string, v: ControlViewer) { const l = this.index.get(node); return l ? settleRules(l, v) : null; }

  /** Where forms save what was chosen from a list: "POST /companies" -> industry comes from "industries" */
  readonly choices = this.choicesOf();
  private choicesOf() {
    const out = new Map<string, { path: string[]; list: string; label: string }[]>();
    for (const { field } of this.map.fields.values()) if (field.list) for (const s of field.saves ?? []) {
      const [m, p, k] = s.split(" "); if (m !== "POST") continue; const op = `${m} ${p}`, had = out.get(op) ?? []; if (!had.some((x) => x.path.join(".") === k)) out.set(op, [...had, { path: k.split("."), list: field.list, label: field.label }]);
    }
    return out;
  }
  /** New records cannot be made with entries the Console switched off, also when they are sent past the form. */
  closedChoice(operation: string, body: unknown, v: ControlViewer): { path: string; message: string } | null {
    const fields = this.choices.get(operation); if (!fields || ![...this.index.keys()].some((k) => k.startsWith("item:"))) return null;
    const values = (box: unknown, path: string[]): string[] => { if (box === null || box === undefined) return []; if (!path.length) return (Array.isArray(box) ? box : [box]).filter((x): x is string => typeof x === "string"); if (path[0] === "*") return Array.isArray(box) ? box.slice(0, 1000).flatMap((x) => values(x, path.slice(1))) : []; return typeof box === "object" ? values((box as Record<string, unknown>)[path[0]], path.slice(1)) : []; };
    for (const f of fields) for (const x of values(body, f.path)) if (this.entryHidden(f.list, x, v)) return { path: f.path.join("."), message: `${f.label}: "${x}" is not available any more. Choose another entry.` };
    return null;
  }

  /** Entries of a list the Console switched off for somebody, by their key. */
  hiddenEntries(list: string, v: ControlViewer): string[] {
    const start = `item:${list}:`, out: string[] = [];
    for (const [node, rules] of this.index) if (node.startsWith(start) && (settleRules(rules, v)?.state ?? "on") === "off") out.push(node.slice(start.length));
    return out;
  }
  entryHidden = (list: string, value: string, v: ControlViewer) => this.state(`item:${list}:${masterKey(value)}`, v)?.state === "off";
}
