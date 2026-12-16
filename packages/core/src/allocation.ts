/**
 * Smart sample allocation (spec section 23). Totals always match the target exactly:
 * rounding uses the largest-remainder method, never silent truncation.
 */
export interface AllocationCountry {
  code: string;
  /** Weight: population, feasibility, budget or client-defined. Ignored for "equal". */
  weight?: number;
  min?: number;
  max?: number;
  /** Fixed manual override. */
  fixed?: number;
}

export interface AllocationResult {
  allocations: Record<string, number>;
  total: number;
  feasible: boolean;
  issues: string[];
}

export function allocateSample(target: number, countries: AllocationCountry[], mode: "equal" | "weighted"): AllocationResult {
  const issues: string[] = [];
  if (!Number.isInteger(target) || target < 0) throw new Error("Target sample must be a whole number of zero or more");
  if (!countries.length) throw new Error("Select at least one country");
  const codes = new Set<string>();
  for (const c of countries) {
    if (codes.has(c.code)) throw new Error(`Country ${c.code} is listed twice`);
    codes.add(c.code);
    if (c.min !== undefined && c.max !== undefined && c.min > c.max) issues.push(`${c.code}: minimum is above maximum`);
    if (mode === "weighted" && c.fixed === undefined && (c.weight === undefined || c.weight < 0)) throw new Error(`${c.code} needs a weight of zero or more`);
  }

  const alloc: Record<string, number> = {};
  let remaining = target;
  let free = countries.filter((c) => c.fixed === undefined);
  for (const c of countries) {
    if (c.fixed !== undefined) {
      alloc[c.code] = c.fixed;
      remaining -= c.fixed;
    }
  }
  if (remaining < 0) issues.push("Manual overrides exceed the target sample");

  // Iteratively assign, clamping to min/max, until stable.
  for (let iter = 0; iter < countries.length + 1 && free.length; iter++) {
    const weights = free.map((c) => (mode === "equal" ? 1 : c.weight ?? 0));
    const wsum = weights.reduce((a, b) => a + b, 0);
    const raw = free.map((c, i) => (wsum === 0 ? remaining / free.length : (remaining * weights[i]) / wsum));
    const clamped = free.find((c, i) => (c.min !== undefined && raw[i] < c.min) || (c.max !== undefined && raw[i] > c.max));
    if (!clamped) {
      const floors = raw.map((r) => Math.floor(Math.max(0, r)));
      let left = Math.max(0, remaining) - floors.reduce((a, b) => a + b, 0);
      const order = raw.map((r, i) => ({ i, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem || a.i - b.i);
      for (const o of order) {
        if (left <= 0) break;
        const c = free[o.i];
        if (c.max !== undefined && floors[o.i] + 1 > c.max) continue;
        floors[o.i]++;
        left--;
      }
      free.forEach((c, i) => (alloc[c.code] = floors[i]));
      remaining = 0;
      free = [];
      break;
    }
    const i = free.indexOf(clamped);
    const value = clamped.min !== undefined && raw[i] < clamped.min ? clamped.min : (clamped.max as number);
    alloc[clamped.code] = value;
    remaining -= value;
    free = free.filter((c) => c !== clamped);
  }

  const total = Object.values(alloc).reduce((a, b) => a + b, 0);
  for (const c of countries) {
    const v = alloc[c.code] ?? 0;
    if (c.min !== undefined && v < c.min) issues.push(`${c.code}: ${v} is below the minimum of ${c.min}`);
    if (c.max !== undefined && v > c.max) issues.push(`${c.code}: ${v} is above the maximum of ${c.max}`);
  }
  if (total !== target) issues.push(`Allocated ${total} but the target is ${target}`);
  return { allocations: alloc, total, feasible: issues.length === 0, issues };
}
