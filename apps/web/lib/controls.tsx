"use client";
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { fieldSlug, stricter, type ControlView, type Effect } from "@sampbidx/core";
import type { Me } from "./types";

/**
 * What the Console Admin decided about menu, pages, forms, fields, dashboard parts and lists, for the person who is signed in.
 * It comes with /auth/me and only changes what is shown; the server applies the same rules to every request.
 * Outside the application (Console, sign-in, shared forms) there is none.
 */
const Ctx = createContext<ControlView | null>(null);
export function ControlsProvider({ me, children }: { me: Me | undefined; children: ReactNode }) { return <Ctx.Provider value={me?.controls ?? null}>{children}<ClosedForm /></Ctx.Provider>; }
export const useControls = () => useContext(Ctx);

/** The name of a field in the feature registry. The build writes it into every field (packages/core/registry/field-loader.cjs). */
export interface Registered { reg?: string; regIn?: string }
/** Closed forms on the screen: how many of their fields are shown, and whether they can still be read. */
const shown = new Map<string, { fields: number; state: string }>(), listeners = new Set<() => void>(); let note = "";
const count = (form: string, state: string, by: 1 | -1) => {
  const fields = (shown.get(form)?.fields ?? 0) + by; if (fields > 0) shown.set(form, { fields, state }); else shown.delete(form);
  const next = [...shown.values()].map((x) => x.state).sort().join(); if (next !== note) { note = next; for (const f of listeners) f(); }
};
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
/** Says once on the page, above dialogs too, why nothing can be entered. */
function ClosedForm() {
  const now = useSyncExternalStore(subscribe, () => note, () => ""); if (!now) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[110] md:bottom-6 flex justify-center px-4">
      <p role="status" className="flex max-w-xl items-center gap-2 rounded-full bg-[#7c2d12] px-4 py-2 text-sm font-semibold text-[#fff] shadow-lg"><Lock aria-hidden className="size-4 shrink-0" />{/off|locked/.test(now) ? "This form is switched off by the platform. Nothing can be saved here." : "This form is read only, set by the platform. Changes are not saved."}</p>
    </div>
  );
}

/** The registered name of the field around a control, so that the control can look at the fields beside it. */
export const FieldId = createContext<string | undefined>(undefined);

export interface FieldControl extends Effect { hidden: boolean; closed: boolean }
const FREE: FieldControl = { hidden: false, closed: false };
export function useFieldControl({ reg, regIn }: Registered, label?: string): FieldControl {
  const view = useContext(Ctx); const id = reg ?? (regIn && label ? `${regIn}.${fieldSlug(label)}` : undefined);
  const form = id?.slice(0, id.lastIndexOf(".")) ?? ""; const state = view?.forms[form]?.state; const shut = !!state && state !== "on";
  useEffect(() => { if (!shut) return; count(form, state, 1); return () => count(form, state, -1); }, [shut, form, state]);
  return useMemo(() => {
    const e = id ? view?.fields[id] : undefined; if (!e && !shut) return FREE; const s = stricter(e?.state, shut ? "readonly" : "on");
    return { ...e, hidden: s === "off", closed: s === "readonly" || s === "locked" };
  }, [view, id, shut]);
}

/** A part of the application that is a feature of its own, such as the calculator. True until the person's access is known. */
export const featureOn = (me: Me | undefined, key: string) => !me || me.isPlatform || !me.access[key] || me.access[key].state === "active";
