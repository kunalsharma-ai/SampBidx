"use client";
import { useEffect, useState } from "react";

/**
 * Translates the page text that the screens write in English (headings, labels, buttons, hints, placeholders)
 * into the language set on <html lang>. Translations are static phrase lists in /public/i18n/<lang>.json:
 * nothing is sent anywhere and no AI runs. Only text that exactly matches a known phrase changes, so names,
 * numbers, prices and anything people typed stay as they are. Switching back to English restores the originals.
 * Mark an element with data-no-translate to keep it untouched.
 */
const ATTRS = ["placeholder", "title", "aria-label"] as const;
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE", "NOSCRIPT"]);
const cache = new Map<string, Promise<Record<string, string>>>();

function load(lang: string) {
  if (!cache.has(lang)) cache.set(lang, fetch(`/i18n/${lang}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  return cache.get(lang)!;
}

type Seen = { en: string; out: string };
const textState = new WeakMap<Text, Seen>();
const attrState = new WeakMap<Element, Record<string, Seen>>();

function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.hasAttribute("data-no-translate") || (e as HTMLElement).isContentEditable) return true;
  }
  return false;
}

function swap(cur: string, prev: Seen | undefined, dict: Record<string, string> | null): Seen {
  // If React changed the text after we translated it, the current value is the new English
  const en = prev && prev.out === cur ? prev.en : cur;
  const key = en.trim();
  const tr = dict && key ? dict[key] : undefined;
  return { en, out: tr ? en.replace(key, tr) : en };
}

function doText(n: Text, dict: Record<string, string> | null) {
  const cur = n.nodeValue ?? "";
  if (!cur.trim() && !textState.has(n)) return;
  const s = swap(cur, textState.get(n), dict);
  textState.set(n, s);
  if (s.out !== cur) n.nodeValue = s.out;
}

function doAttrs(el: Element, dict: Record<string, string> | null) {
  for (const a of ATTRS) {
    const cur = el.getAttribute(a);
    if (cur === null) continue;
    const all = attrState.get(el) ?? {};
    const s = swap(cur, all[a], dict);
    all[a] = s;
    attrState.set(el, all);
    if (s.out !== cur) el.setAttribute(a, s.out);
  }
}

function walk(root: Node, dict: Record<string, string> | null) {
  if (root.nodeType === Node.TEXT_NODE) {
    if (!skipped(root.parentElement)) doText(root as Text, dict);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE || skipped(root as Element)) return;
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === Node.ELEMENT_NODE && (SKIP.has((n as Element).tagName) || (n as Element).hasAttribute("data-no-translate")) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  doAttrs(root as Element, dict);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) doText(n as Text, dict);
    else doAttrs(n as Element, dict);
  }
}

export function PageTranslator() {
  useEffect(() => {
    let dict: Record<string, string> | null = null;
    let lang = "en";
    let pending = new Set<Node>();
    let frame = 0;
    const flush = () => {
      frame = 0;
      const nodes = pending;
      pending = new Set();
      for (const n of nodes) if (n.isConnected) walk(n, dict);
    };
    const queue = (n: Node) => {
      pending.add(n);
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const setLang = async () => {
      const next = document.documentElement.lang || "en";
      if (next === lang) return;
      lang = next;
      const d = next === "en" ? null : await load(next);
      if (lang !== next) return;
      dict = d;
      walk(document.body, dict);
    };
    const mo = new MutationObserver((list) => {
      for (const m of list) {
        if (m.target === document.documentElement) { void setLang(); continue; }
        if (m.type === "childList") m.addedNodes.forEach(queue);
        else queue(m.target);
      }
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
    void setLang();
    return () => { mo.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, []);
  return null;
}

const PUBLIC_KEY = "sbx-public-lang";
const PUBLIC_LANGS = [
  { code: "en", label: "English" }, { code: "hi", label: "हिन्दी" }, { code: "fr", label: "Français" },
  { code: "es", label: "Español" }, { code: "ar", label: "العربية" }, { code: "de", label: "Deutsch" },
];

function applyLang(code: string) {
  document.documentElement.lang = code;
  document.documentElement.dir = code === "ar" ? "rtl" : "ltr";
}

/** Language choice for pages opened without an account (client portal, vendor portal, onboarding forms). */
export function PublicLanguagePicker({ className }: { className?: string }) {
  const [value, setValue] = useState("en");
  useEffect(() => {
    const saved = localStorage.getItem(PUBLIC_KEY);
    if (saved && PUBLIC_LANGS.some((l) => l.code === saved)) { applyLang(saved); setValue(saved); }
  }, []);
  return (
    <select
      data-no-translate
      aria-label="Language"
      className={className ?? "rounded-lg border border-[var(--line)] bg-transparent px-2 py-1 text-sm"}
      value={value}
      onChange={(e) => { localStorage.setItem(PUBLIC_KEY, e.target.value); setValue(e.target.value); applyLang(e.target.value); }}
    >
      {PUBLIC_LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
    </select>
  );
}

const PUBLIC_PATHS = [/^\/p\//, /^\/f\//, /^\/v\//, /^\/d\//, /^\/w\//, /^\/login/, /^\/console\/login/, /^\/verify/, /^\/create-password/];

/** Shows the language picker in a corner of pages that are used without an account. */
export function PublicLanguageCorner({ pathname }: { pathname: string }) {
  if (!PUBLIC_PATHS.some((r) => r.test(pathname))) return null;
  return <div className="fixed bottom-4 end-4 z-50 rounded-xl bg-white/90 p-1 shadow-lg ring-1 ring-black/10 backdrop-blur dark:bg-slate-900/90"><PublicLanguagePicker className="bg-transparent px-2 py-1 text-sm text-slate-800 outline-none dark:text-slate-100" /></div>;
}
