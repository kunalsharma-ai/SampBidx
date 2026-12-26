"use client";
import { createContext, useContext, useEffect, useId, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { fieldSlug, stricter, type ControlView, type Effect } from "@sampbidx/core";
import type { Me } from "./types";

/**
 * What the Console Admin decided about menu, pages, forms, fields, dashboard parts and lists, for the person who is signed in.
 * It comes with /auth/me and only changes what is shown; the server applies the same rules to every request.
 * Outside the application (Console, sign-in, shared forms) there is none.
 */
const Ctx = createContext<ControlView | null>(null);
export function ControlsProvider({ me, children }: { me: Me | undefined; children: ReactNode }) { return <Ctx.Provider value={me?.controls ?? null}>{children}</Ctx.Provider>; }
export const useControls = () => useContext(Ctx);

/** The name of a field in the feature registry. The build writes it into every field (packages/core/registry/field-loader.cjs). */
export interface Registered { reg?: string; regIn?: string }
/** The first field of a closed form says why it is closed. */
const firsts = new Map<string, string[]>(), listeners = new Set<() => void>(); const tell = () => { for (const f of listeners) f(); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

export interface FieldControl extends Effect { hidden: boolean; closed: boolean; /** Shown once above the first field of a closed form */ notice: string | null }
const FREE: FieldControl = { hidden: false, closed: false, notice: null };
export function useFieldControl({ reg, regIn }: Registered, label?: string): FieldControl {
  const view = useContext(Ctx), me = useId(); const id = reg ?? (regIn && label ? `${regIn}.${fieldSlug(label)}` : undefined);
  const form = id?.slice(0, id.lastIndexOf(".")) ?? ""; const state = view?.forms[form]?.state; const shut = !!state && state !== "on";
  useEffect(() => { if (!shut) return; firsts.set(form, [...(firsts.get(form) ?? []), me]); tell(); return () => { firsts.set(form, (firsts.get(form) ?? []).filter((x) => x !== me)); tell(); }; }, [shut, form, me]);
  const first = useSyncExternalStore(subscribe, () => shut && firsts.get(form)?.[0] === me, () => false);
  return useMemo(() => {
    const e = id ? view?.fields[id] : undefined; if (!e && !shut) return FREE; const s = stricter(e?.state, shut ? "readonly" : "on");
    return { ...e, hidden: s === "off", closed: s === "readonly" || s === "locked", notice: first ? (state === "readonly" ? "This form is read only, set by the platform. Changes are not saved." : "This form is switched off by the platform. Nothing can be saved here.") : null };
  }, [view, id, shut, first, state]);
}

/** A part of the application that is a feature of its own, such as the calculator. True until the person's access is known. */
export const featureOn = (me: Me | undefined, key: string) => !me || me.isPlatform || !me.access[key] || me.access[key].state === "active";
