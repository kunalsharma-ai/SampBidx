"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "motion/react";
import { Calculator } from "lucide-react";
import { padReopen } from "@sampbidx/core";
import { useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { Bubble, Panel, startOf } from "./Panel";
import { useCalcText } from "./text";
import { useCalculator, type Calc } from "./state";
import { isNumberField } from "./insert";
import { sheetOpened, useOtherSheet } from "./useFloat";
import "./quickcalc.css";

const OPEN = "sbx:quickcalc";
/** Opens the calculator from anywhere in the application, if wanted with a calculation in it. The command palette uses it. */
export const openQuickCalc = (expression?: string) => window.dispatchEvent(new CustomEvent(OPEN, { detail: expression }));

/** The calculator button of the header and, over every page, the calculator itself. Mounted once, in HeaderTools. */
export function QuickCalc() {
  const { data: me } = useMe();
  return me ? <Mounted key={me.id} userId={me.id} /> : null;
}

/** Light or dark: the person's choice for the calculator, or whatever the workspace shows at the moment. */
function useDark(host: Element | null, mode: Calc["settings"]["mode"]) {
  const [app, setApp] = useState(false), [system, setSystem] = useState(false);
  useEffect(() => {
    if (!host) return;
    const f = () => setApp(host.classList.contains("mode-dark"));
    f();
    const o = new MutationObserver(f);
    o.observe(host, { attributes: true, attributeFilter: ["class"] });
    return () => o.disconnect();
  }, [host]);
  useEffect(() => {
    const m = window.matchMedia("(prefers-color-scheme: dark)"), f = () => setSystem(m.matches);
    f(); m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return mode === "app" ? app : mode === "system" ? system : mode === "dark";
}

function Mounted({ userId }: { userId: string }) {
  const t = useCalcText();
  const calc = useCalculator(userId);
  const button = useRef<HTMLButtonElement>(null);
  const [host, setHost] = useState<Element | null>(null);
  const [field, setField] = useState<HTMLInputElement | null>(null);
  const dark = useDark(host, calc.settings.mode);
  const { view, setView, setPad, change } = calc;
  // The colours are defined on the open workspace, so the calculator lives inside it, outside the header.
  useEffect(() => { setHost(button.current?.closest(".ws") ?? null); }, []);

  useOtherSheet("calculator", () => { if (view === "open") setView("closed"); });
  useEffect(() => { if (view === "open") sheetOpened("calculator"); }, [view]);

  const toggle = useCallback(() => {
    const panel = document.querySelector<HTMLElement>("[data-quickcalc=panel]");
    if (view !== "open") setView("open");
    // Open, but the person is working on the page: the shortcut leads into the calculator first
    else if (panel && !panel.contains(document.activeElement)) startOf(panel)?.focus();
    else setView("min");
  }, [view, setView]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      // AltGr reports Ctrl and Alt together and stays free for typing
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.code !== "KeyC" || e.repeat) return;
      e.preventDefault(); toggle();
    };
    const o = (e: Event) => { const x = (e as CustomEvent<string | undefined>).detail; if (x) { setPad((p) => padReopen(p, x)); change({ tab: "calc" }); } setView("open"); };
    window.addEventListener("keydown", k); window.addEventListener(OPEN, o);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener(OPEN, o); };
  }, [toggle, setView, setPad, change]);

  // The number field used last, for Insert
  useEffect(() => {
    const f = (e: FocusEvent) => { if (isNumberField(e.target)) setField(e.target); };
    document.addEventListener("focusin", f);
    return () => document.removeEventListener("focusin", f);
  }, []);

  const look = { "data-mode": dark ? "dark" : "light", "data-colours": calc.settings.colours, dir: t.dir, "data-no-translate": true };
  return (
    <>
      <button ref={button} type="button" data-quickcalc="button" onClick={() => setView(view === "open" ? "min" : "open")} aria-label={`${t("title")} (Alt+C)`} title={`${t("title")} · Alt+C`} aria-expanded={view === "open"} aria-keyshortcuts="Alt+C"
        className={cx("qc-launch", view === "open" && "is-open")} data-no-translate>
        <Calculator className="size-[18px]" />
      </button>
      {host && createPortal(
        <AnimatePresence>
          {view === "open" && <Panel key="panel" calc={calc} look={look} field={field} button={button} />}
          {view === "min" && <Bubble key="bubble" calc={calc} look={look} />}
        </AnimatePresence>, host)}
    </>
  );
}
