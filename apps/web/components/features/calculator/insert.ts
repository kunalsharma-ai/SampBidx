import { calcRound } from "@sampbidx/core";

/** Putting a result into a number field of the page. Only ever after a click, never by itself, and it never submits anything. */

export function isNumberField(el: EventTarget | null): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement) || el.closest("[data-quickcalc]")) return false;
  if (el.disabled || el.readOnly || el.autocomplete === "one-time-code" || el.type === "password") return false;
  return el.type === "number" || (["text", ""].includes(el.type) && ["decimal", "numeric"].includes(el.inputMode));
}

/** What the page calls the field. */
export function fieldName(el: HTMLInputElement): string | null {
  const cell = el.closest("td");
  const column = cell ? cell.closest("table")?.tHead?.rows[0]?.cells[cell.cellIndex]?.textContent : null;
  const label = el.getAttribute("aria-label") || column || el.labels?.[0]?.querySelector("span")?.textContent || el.labels?.[0]?.textContent || el.placeholder;
  const s = label?.replace(/\s+/g, " ").replace(/\*$/, "").trim();
  return s ? (s.length > 40 ? `${s.slice(0, 39)}…` : s) : null;
}

/** How many decimals the field takes; null when it does not say. */
function decimalsOf(el: HTMLInputElement): number | null {
  if (el.type !== "number") return el.inputMode === "numeric" ? 0 : null;
  const step = el.getAttribute("step");
  if (!step || step === "any" || !(Number(step) > 0)) return null;
  return (step.split(".")[1] ?? "").length;
}

export interface Plan { /** the values to choose from, best first */ options: string[]; /** decimals the field is limited to */ limit?: number }

/** Which values the field takes. An empty list means it takes none of them. */
export function planInsert(el: HTMLInputElement, value: string): Plan {
  if (/e/i.test(value)) return { options: [] };
  const limit = decimalsOf(el), places = (value.split(".")[1] ?? "").length;
  const wanted = limit !== null && places > limit ? [calcRound(value, limit)] : places > 2 ? [calcRound(value, 2), value] : [value];
  // A copy of the field answers whether the number fits: smallest and largest value, length and pattern
  const fits = (v: string) => {
    const probe = el.cloneNode() as HTMLInputElement;
    probe.value = v;
    const s = probe.validity;
    if (el.maxLength >= 0 && v.length > el.maxLength) return false;
    return probe.value !== "" && !s.rangeOverflow && !s.rangeUnderflow && !s.patternMismatch && !(el.hasAttribute("step") && s.stepMismatch);
  };
  return { options: [...new Set(wanted)].filter(fits), ...(limit !== null && places > limit ? { limit } : {}) };
}

/** Writes the value the way typing would, so the form notices it. Answers whether the field kept it. */
export async function putInto(el: HTMLInputElement, value: string): Promise<boolean> {
  if (!el.isConnected || !isNumberField(el)) return false;
  el.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  return Number(el.value.replace(/,/g, "")) === Number(value);
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* no secure connection: the older way */ }
  const back = document.activeElement as HTMLElement | null, a = document.createElement("textarea");
  a.value = text; a.style.cssText = "position:fixed;opacity:0"; document.body.append(a); a.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* refused */ }
  a.remove(); back?.focus();
  return ok;
}
