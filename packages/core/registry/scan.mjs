/**
 * Reads the source code and writes down everything the Console Admin can control: menu, pages, forms, fields, dashboard
 * parts and API operations. The result is packages/core/src/registry.generated.ts; `pnpm registry` writes it, every build
 * runs it, and a test fails when it no longer matches the code. So a new page, form or field is under Console Admin
 * control without anyone registering it. docs/FEATURE-CONTROL.md explains the rest.
 */
import { createRequire } from "node:module";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const { fieldsOf, words, ts } = require("./fields.cjs");
/** Where a form is saved, for the few forms that hand their values to somebody else to save. */
const HINTS = require("./hints.json");
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = join(ROOT, "packages/core/src/registry.generated.ts");
const walk = (dir, ok) => readdirSync(dir).sort().flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p, ok) : ok(p) ? [p] : []; });
const parseFile = (p) => ts.createSourceFile(p, readFileSync(p, "utf8"), ts.ScriptTarget.Latest, true, /x$/.test(p) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const rel = (p) => relative(ROOT, p).split("\\").join("/");
const each = (n, f) => { f(n); ts.forEachChild(n, (c) => each(c, f)); };

// ================================================================== API
const API = join(ROOT, "apps/api/src");
const VERBS = { Get: "GET", Post: "POST", Put: "PUT", Patch: "PATCH", Delete: "DELETE", All: "ALL", Sse: "GET" };
const apiFiles = new Map(walk(API, (p) => /\.ts$/.test(p) && !/\.test\.ts$/.test(p)).map((p) => [p, parseFile(p)]));
const decorators = (n) => (ts.canHaveDecorators(n) ? ts.getDecorators(n) ?? [] : []).map((d) => (ts.isCallExpression(d.expression) ? { name: d.expression.expression.getText(), args: d.expression.arguments } : { name: d.expression.getText(), args: [] }));
const lit = (n) => (n && ts.isStringLiteralLike(n) ? n.text : "");

/** Top-level constants of a file, also those that come from an import. */
const constant = (file, name, seen = 0) => {
  const src = apiFiles.get(file); if (!src || seen > 4) return null;
  for (const s of src.statements) {
    if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (d.name.getText() === name && d.initializer) return { file, node: d.initializer };
    if (ts.isImportDeclaration(s) && s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings) && lit(s.moduleSpecifier).startsWith(".")) {
      const hit = s.importClause.namedBindings.elements.find((e) => e.name.text === name);
      if (hit) return constant(resolve(dirname(file), `${lit(s.moduleSpecifier)}.ts`), (hit.propertyName ?? hit.name).text, seen + 1);
    }
  }
  return null;
};
/** "?" when a field may be left out, "=" when leaving it out sets a usual value, "" when it is needed. */
function mayMiss(node, file, depth = 0) {
  if (!node || depth > 5) return "";
  if (ts.isIdentifier(node)) { const c = constant(file, node.text); return c ? mayMiss(c.node, c.file, depth + 1) : ""; }
  if (!ts.isCallExpression(node)) return ""; if (ts.isIdentifier(node.expression)) { const c = constant(file, node.expression.text); return c && ts.isArrowFunction(c.node) && !ts.isBlock(c.node.body) ? mayMiss(c.node.body, c.file, depth + 1) : ""; }
  if (!ts.isPropertyAccessExpression(node.expression)) return "";
  const how = node.expression.name.text; if (how === "optional" || how === "nullish") return "?"; if (how === "default" || how === "catch") return "=";
  return node.expression.expression.getText() === "z" ? (how === "optional" ? "?" : "") : mayMiss(node.expression.expression, file, depth + 1);
}
const bare = (k) => k.replace(/[?=]$/, "");
/** The property names of a zod object, followed through extend, partial, omit, spreads and constants. */
function keysOf(node, file, cls, depth = 0) {
  if (!node || depth > 8) return null;
  if (ts.isIdentifier(node)) { const c = constant(file, node.text); return c ? keysOf(c.node, c.file, null, depth + 1) : null; }
  if (ts.isPropertyAccessExpression(node)) {
    if (node.expression.kind === ts.SyntaxKind.ThisKeyword && cls) { const m = cls.members.find((x) => ts.isPropertyDeclaration(x) && x.name.getText() === node.name.text); return m ? keysOf(m.initializer, file, cls, depth + 1) : null; }
    if (node.name.text === "shape") return keysOf(node.expression, file, cls, depth + 1);
    return null;
  }
  if (ts.isObjectLiteralExpression(node)) {
    const out = [];
    for (const p of node.properties) { if (ts.isSpreadAssignment(p)) out.push(...(keysOf(p.expression, file, cls, depth + 1) ?? [])); else if (p.name) { const k = p.name.getText().replace(/^["']|["']$/g, ""); out.push(k + (ts.isPropertyAssignment(p) ? mayMiss(p.initializer, file) : "")); if (ts.isPropertyAssignment(p) && depth < 7) out.push(...inside(p.initializer, file, cls, depth + 1).map((x) => `${k}.${x}`)); } }
    return out;
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null;
  const how = node.expression.name.text, base = node.expression.expression;
  if (["object", "strictObject", "looseObject"].includes(how) && base.getText() === "z") return keysOf(node.arguments[0], file, cls, depth + 1);
  if (how === "discriminatedUnion" || how === "union") { const a = node.arguments[node.arguments.length - 1]; return a && ts.isArrayLiteralExpression(a) ? [...new Set(a.elements.flatMap((e) => keysOf(e, file, cls, depth + 1) ?? []))] : null; }
  if (how === "extend" || how === "merge") { const a = keysOf(base, file, cls, depth + 1), b = keysOf(node.arguments[0], file, cls, depth + 1); return a || b ? [...new Set([...(a ?? []), ...(b ?? [])])] : null; }
  if (how === "omit") { const gone = (keysOf(node.arguments[0], file, cls, depth + 1) ?? []).map(bare); return (keysOf(base, file, cls, depth + 1) ?? []).filter((k) => !gone.includes(bare(k))); }
  if (how === "partial") return (keysOf(base, file, cls, depth + 1) ?? []).map((k) => (k.includes(".") ? k : `${bare(k)}?`));
  if (how === "pick") { const take = (keysOf(node.arguments[0], file, cls, depth + 1) ?? []).map(bare); return (keysOf(base, file, cls, depth + 1) ?? []).filter((k) => take.includes(bare(k))); }
  if (how === "enum" || how === "array" || how === "record" || how === "string") return null;
  return keysOf(base, file, cls, depth + 1);
}
/** The fields of an object or of the rows of a list inside a schema: "country", "*.email". */
function inside(node, file, cls, depth) {
  if (depth > 7) return [];
  if (ts.isIdentifier(node)) { const c = constant(file, node.text); return c ? inside(c.node, c.file, null, depth + 1) : []; }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return [];
  const how = node.expression.name.text, base = node.expression.expression;
  if (base.getText() === "z") { if (how === "array" && node.arguments[0]) return inside(node.arguments[0], file, cls, depth + 1).map((k) => `*.${k}`); return ["object", "strictObject", "looseObject"].includes(how) ? keysOf(node, file, cls, depth + 1) ?? [] : []; }
  if (["extend", "merge", "omit", "pick"].includes(how)) return keysOf(node, file, cls, depth + 1) ?? [];
  return inside(base, file, cls, depth + 1);
}
const classes = new Map(); // class name -> { cls, file }
for (const [file, src] of apiFiles) for (const s of src.statements) if (ts.isClassDeclaration(s) && s.name) classes.set(s.name.text, { cls: s, file });
/** The class behind this.people in a class whose constructor has "private people: PeopleService". */
const typeOf = (cls, field) => { const c = cls.members.find(ts.isConstructorDeclaration); const p = c?.parameters.find((x) => x.name.getText() === field); return classes.get(p?.type?.getText() ?? ""); };
const memberOf = (cls, name) => cls.members.find((m) => m.name?.getText() === name && (ts.isMethodDeclaration(m) || (ts.isPropertyDeclaration(m) && m.initializer && ts.isArrowFunction(m.initializer))));
/** What an operation accepts: the schema its handler checks, or the one in the service the body is handed to. */
function bodyKeys(cls, member, file, depth = 0, given = []) {
  const fn = member.initializer ?? member; const found = new Set();
  const bodies = new Set(fn.parameters.filter((p, i) => (depth ? given[i] : decorators(p).some((d) => d.name === "Body"))).map((p) => p.name.getText()));
  if (!depth && !bodies.size) return [];
  each(fn.body ?? fn, (n) => {
    if (!ts.isCallExpression(n)) return; const name = n.expression.getText();
    const mentions = (x) => [...bodies].some((b) => new RegExp(`\\b${b}\\b`).test(x.getText()));
    if (/^(parse|parseChanges)$/.test(name) && n.arguments.length > 1 && mentions(n.arguments[1])) for (const k of keysOf(n.arguments[0], file, cls) ?? []) found.add(k);
    else if (depth < 3 && ts.isPropertyAccessExpression(n.expression) && /^this\b/.test(name) && n.arguments.some(mentions)) {
      const steps = name.split("."); const to = steps.length === 2 ? { cls, file } : typeOf(cls, steps[1]); const m = to && memberOf(to.cls, steps[steps.length - 1]);
      if (m && m !== member) for (const k of bodyKeys(to.cls, m, to.file, depth + 1, n.arguments.map(mentions))) found.add(k);
    } else if (depth < 3 && ts.isIdentifier(n.expression) && n.arguments.some(mentions)) {
      const c = constant(file, name); if (c && ts.isArrowFunction(c.node)) for (const k of bodyKeys(cls, { initializer: c.node }, c.file, depth + 1, n.arguments.map(mentions))) found.add(k);
    }
  });
  // The same name twice (two kinds of request at one address): the milder rule counts
  const out = new Map(); for (const k of found) if (!out.has(bare(k)) || /[?=]$/.test(k)) out.set(bare(k), k); return [...out.values()];
}
const operations = [];
for (const [file, src] of apiFiles) for (const s of src.statements) {
  if (!ts.isClassDeclaration(s)) continue;
  const cd = decorators(s), c = cd.find((d) => d.name === "Controller"); if (!c) continue;
  const base = lit(c.args[0]);
  for (const m of s.members) for (const d of decorators(m)) {
    if (!VERBS[d.name]) continue;
    const md = decorators(m), all = [...md, ...cd], paths = d.args[0] && ts.isArrayLiteralExpression(d.args[0]) ? d.args[0].elements.map(lit) : [lit(d.args[0])];
    for (const p of paths) {
      const path = `/${[base, p].filter(Boolean).join("/")}`.replace(/\/+/g, "/");
      const need = all.find((x) => x.name === "RequireFeature"); const kind = all.some((x) => x.name === "Platform") ? "console" : all.some((x) => x.name === "Public" || x.name === "ServerToServer") ? "public" : "app";
      operations.push({ method: VERBS[d.name], path, kind, ...(need ? { feature: lit(need.args[0]) } : {}), body: d.name === "Get" ? [] : bodyKeys(s, m, file), area: rel(file).replace("apps/api/src/", "").split("/")[0] });
    }
  }
}
for (const [k, b] of Object.entries(HINTS.bodies)) { const o = operations.find((x) => `${x.method} ${x.path}` === k), like = operations.find((x) => `${x.method} ${x.path}` === b.like); if (o) o.body = [...(like?.body ?? []), ...b.add]; }
operations.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));

// ================================================================== web
const WEB = join(ROOT, "apps/web");
const webFiles = new Map(["app", "components", "lib"].flatMap((d) => walk(join(WEB, d), (p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p))).map((p) => [p, parseFile(p)]));
const find = (from, spec) => {
  const at = spec.startsWith("@/") ? join(WEB, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null; if (!at) return null;
  return [at, `${at}.tsx`, `${at}.ts`, join(at, "index.tsx"), join(at, "index.ts")].find((p) => webFiles.has(p)) ?? null;
};
/** Every declaration of the web application with the API addresses it calls and the other declarations it uses. */
const units = new Map(), exportsOf = new Map(), stars = new Map();
const key = (file, name) => `${file}#${name}`;
/** "/companies/${id}/logo" becomes "/companies/ * /logo" without the blanks. */
const pattern = (n) => {
  const t = ts.isStringLiteralLike(n) ? n.text : ts.isTemplateExpression(n) ? n.head.text + n.templateSpans.map((s) => `\u0000${s.literal.text}`).join("") : null;
  // `${base}/users`: the first part is handed over, so only the end of the address is known
  if (t !== null && /^\u0000\/[a-z][a-z\u0000/-]*$/.test(t)) return `…${t.slice(1).split("/").map((s) => (s.includes("\u0000") ? "*" : s)).join("/")}`;
  if (t === null || !/^(\/api)?\/[a-z\u0000]/.test(t)) return null;
  const path = t.replace(/^\/api(?=\/)/, "").split(/[?#]/)[0].replace(/\/$/, "")
    // `/contracts${type ? `?type=${type}` : ""}`: what is stuck to the last word is a question, not a part of the address
    .replace(/([a-z])\u0000$/, "$1");
  return path.split("/").map((s) => (s.includes("\u0000") ? "*" : s)).join("/");
};
const SENDS = { post: "POST", put: "PUT", patch: "PATCH", del: "DELETE" }, READS = new Set(["useApi", "fetcher", "useSWR"]);
for (const [file, src] of webFiles) {
  const imports = new Map(), names = new Map();
  for (const s of src.statements) {
    if (ts.isImportDeclaration(s) && s.importClause) { const to = find(file, lit(s.moduleSpecifier)); if (to) { if (s.importClause.name) imports.set(s.importClause.name.text, [to, "default"]); const b = s.importClause.namedBindings; if (b && ts.isNamedImports(b)) for (const e of b.elements) imports.set(e.name.text, [to, (e.propertyName ?? e.name).text]); } }
    if (ts.isExportDeclaration(s) && s.moduleSpecifier) { const to = find(file, lit(s.moduleSpecifier)); if (to) { if (!s.exportClause) stars.set(file, [...(stars.get(file) ?? []), to]); else if (ts.isNamedExports(s.exportClause)) for (const e of s.exportClause.elements) exportsOf.set(key(file, e.name.text), [to, (e.propertyName ?? e.name).text]); } }
    const add = (name, node) => { names.set(name, node); };
    if (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) { if (s.name) add(s.name.text, s); if (s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) add("default", s); }
    if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) { if (ts.isIdentifier(d.name)) add(d.name.text, d); else each(d.name, (n) => { if (ts.isBindingElement(n) && ts.isIdentifier(n.name)) add(n.name.text, d); }); }
    if (ts.isExportAssignment(s)) add("default", s);
  }
  for (const [name, node] of names) {
    const uses = new Set(), calls = [];
    each(node, (n) => {
      if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) { if (imports.has(n.text)) uses.add(key(...imports.get(n.text))); else if (names.has(n.text) && n.text !== name) uses.add(key(file, n.text)); }
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) { const to = find(file, lit(n.arguments[0])); if (to) uses.add(key(to, "*")); }
      if (ts.isStringLiteralLike(n) || ts.isTemplateExpression(n)) {
        // Addresses made of placeholders alone say nothing, and links lead to pages, not to the API
        const p = pattern(n); if (!p || !/[a-z]/.test(p) || name === "MENU" || (ts.isJsxAttribute(n.parent) && n.parent.name.getText() === "href")) return;
        let call = n.parent; while (call && (ts.isConditionalExpression(call) || ts.isParenthesizedExpression(call) || ts.isBinaryExpression(call))) call = call.parent;
        const fn = call && ts.isCallExpression(call) ? call.expression.getText() : "";
        const how = call && ts.isCallExpression(call) && call.arguments[1] ? /method:\s*"([A-Z]+)"/.exec(call.arguments[1].getText())?.[1] : null;
        calls.push([SENDS[fn] ?? how ?? (READS.has(fn) || fn === "api" ? "GET" : "*"), p]);
      }
    });
    units.set(key(file, name), { file, name, uses, calls });
  }
}
const home = (k) => { let at = k, n = 0; while (n++ < 6) { if (units.has(at)) return at; const [f, name] = at.split("#"); const re = exportsOf.get(at); if (re) { at = key(...re); continue; } const s = (stars.get(f) ?? []).find((x) => units.has(key(x, name))); if (!s) return null; at = key(s, name); } return null; };
for (const u of units.values()) u.uses = new Set([...u.uses].map((k) => (k.endsWith("#*") ? k : home(k))).filter(Boolean));
const reach = (start) => { const seen = new Set(), todo = [...start]; while (todo.length) { const raw = todo.pop(); const list = raw.endsWith("#*") ? [...units.keys()].filter((k) => k.startsWith(raw.slice(0, -1))) : [home(raw)]; for (const k of list) if (k && !seen.has(k)) { seen.add(k); todo.push(...units.get(k).uses); } } return seen; };

/** The operations behind an address in the code. A fixed part of an address wins over a placeholder. */
const matches = new Map();
const operationsAt = (method, path) => {
  const id = `${method} ${path}`; if (matches.has(id)) return matches.get(id);
  if (path.startsWith("…")) { const end = path.slice(1).split("/").slice(1); const out = operations.filter((o) => { const h = o.path.split("/").slice(1); if ((method !== "*" && o.method !== method) || h.length <= end.length) return false; return h.slice(-end.length).every((x, i) => x === end[i] || (end[i] === "*" && x.startsWith(":"))); }).map((o) => `${o.method} ${o.path}`); matches.set(id, out); return out; }
  const want = path.split("/"); let best = [], score = -1;
  for (const o of operations) {
    if (method !== "*" && o.method !== method) continue; const have = o.path.split("/"); if (have.length !== want.length) continue;
    let n = 0; const fits = have.every((h, i) => { if (h === want[i]) { n += 2; return true; } if (want[i] === "*") { n += h.startsWith(":") ? 2 : 0; return true; } return h.startsWith(":"); });
    if (fits && (n > score || path.includes("*"))) { if (!path.includes("*") && n > score) best = []; score = Math.max(score, n); best.push([`${o.method} ${o.path}`, n]); }
  }
  // With a placeholder every fitting address counts; otherwise only the best
  const words = want.filter((w) => w && w !== "*").length, exact = best.filter(([k]) => { const h = k.split(" ")[1].split("/"); return want.filter((w, i) => w && w !== "*" && h[i] === w).length === words; });
  const out = (path.includes("*") ? (exact.length ? exact : best) : best.filter(([, n]) => n === score)).map(([k]) => k); matches.set(id, out); return out;
};

// ------------------------------------------------------------------ menu and pages
/** Runs a source file that holds only data. Everything it imports is replaced by an empty stand-in. */
const load = (file) => {
  const js = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const stand = () => new Proxy(function () {}, { get: (_t, k) => (k === "APP" ? "/app" : k === Symbol.toPrimitive ? () => "" : k === "__esModule" ? true : k === "name" ? "" : stand()), apply: () => stand() });
  const m = { exports: {} }; const req = (p) => { const to = find(file, p); return to && /i18n-/.test(to) ? load(to) : stand(); };
  vm.runInNewContext(js, { module: m, exports: m.exports, require: req, process: { env: {} }, console }); return m.exports;
};
const MENU = load(join(WEB, "components/shells/menu.tsx")).MENU;
const texts = {}; for (const f of ["i18n-menu.ts", "i18n-work.ts", "i18n-feedback.ts", "i18n-notes.ts", "i18n-guide.ts", "i18n-quotes.ts", "i18n-external.ts", "i18n-productivity.ts", "i18n-groups.ts", "i18n-extra.ts", "i18n-side.ts", "i18n.tsx"]) { try { for (const v of Object.values(load(join(WEB, "lib", f)))) if (v && typeof v === "object" && v.en) for (const [k, t] of Object.entries(v.en)) if (typeof t === "string") texts[k] ??= t; } catch { /* only files that hold data count */ } }
const say = (k) => texts[k] ?? words(String(k).replace(/^menu\.([a-z]{2}(?=[A-Z]))?/, ""));
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? [...v] : [v]);
const menu = []; const pages = new Map();
const files = walk(join(WEB, "app/app/(app)"), (p) => p.endsWith("page.tsx"));
const addressOf = (f) => `/${relative(join(WEB, "app/app/(app)"), dirname(f)).split("\\").join("/")}`.replace(/\/\[\[\.\.\.[^\]]+\]\]/g, "").replace(/\[([^\]]+)\]/g, ":$1").replace(/^\/$/, "") || "/";
for (const s of MENU) {
  menu.push({ key: s.key, kind: "section", name: say(s.key), parent: null });
  const add = (entry, p) => { const path = p.path || "/"; if (!pages.has(path)) pages.set(path, { path, name: say(p.label ?? s.key), entry, features: list(p.feature), needs: list(p.needs), also: list(p.also), deep: !!p.deep }); };
  if (s.home) add(s.key, s.home);
  for (const e of s.entries) { menu.push({ key: e.key, kind: "entry", name: say(e.key), parent: s.key }); for (const p of e.pages) add(e.key, p); }
}
/** Which menu page an address without an entry of its own belongs to: the longest one it lies below. */
const above = (path) => { let hit = null, n = 0; for (const p of pages.values()) for (const a of [p.path, ...p.also]) { const at = a.replace(/\/\*$/, ""); const len = at.length * 2 + (a.endsWith("/*") && path !== at ? 1 : 0); if (at !== "/" && (path === at || path.startsWith(`${at}/`)) && len > n) { hit = p.path; n = len; } } return hit; };
const users = new Map(); const unitPages = new Map(); const extra = [];
const shared = reach([key(join(WEB, "components/shells/AppShell.tsx"), "AppShell")]);
const collect = (path, start) => { for (const k of start) { unitPages.set(k, (unitPages.get(k) ?? new Set()).add(path)); if (!path.startsWith("!console")) for (const [m, p] of units.get(k).calls) for (const o of operationsAt(m, p)) users.set(o, (users.get(o) ?? new Set()).add(path)); } };
collect("*", shared);
for (const f of files) {
  const path = addressOf(f), text = readFileSync(f, "utf8"); if (/OldAddress|redirect\(/.test(text) && !pages.has(path)) continue;
  if (!pages.has(path)) extra.push({ path, name: words(path.replace(/\/:\w+/g, "").split("/").pop() || "Page") + (path.includes(":") ? " (one record)" : ""), entry: null, features: [], needs: [], also: [], deep: false, under: above(path) });
  collect(path, reach([key(f, "default")]));
}
// Pages outside the application (portals, sign-in) use operations too. The Console's own pages are for nobody else.
for (const f of walk(join(WEB, "app"), (p) => p.endsWith("page.tsx") && !p.includes(join("app", "app", "(app)")) && !/RecordLink|redirect\(/.test(readFileSync(p, "utf8")))) collect(`!${relative(join(WEB, "app"), dirname(f)).split("\\").join("/")}`, reach([key(f, "default")]));
for (const e of extra) pages.set(e.path, e);
/** The pages an address is used on. It stops when all of them are closed; one that is used around every page has none. */
const usedOn = (o) => { const at = [...(users.get(o) ?? [])]; return at.length && at.every((p) => pages.has(p)) ? at.sort() : null; };

// ------------------------------------------------------------------ forms, fields and dashboard parts
const forms = new Map(), widgets = new Map();
/** A field kept as "who" and sent as { ownerId: who } is saved as ownerId. */
const aliases = new Map();
const aliasOf = (file, prop) => {
  if (!aliases.has(file)) { const m = new Map(); each(webFiles.get(file), (n) => { if (ts.isPropertyAssignment(n) && !ts.isObjectLiteralExpression(n.initializer) && !ts.isArrowFunction(n.initializer)) { const to = n.name.getText().replace(/["']/g, ""); each(n.initializer, (x) => { if (ts.isIdentifier(x) && !(ts.isPropertyAccessExpression(x.parent) && x.parent.expression === x) && x.text !== to) m.set(x.text, (m.get(x.text) ?? new Set()).add(to)); }); } }); aliases.set(file, m); }
  const to = [...(aliases.get(file).get(prop) ?? [])]; return prop.length < 2 && to.length !== 1 ? [] : to;
};
const opKind = new Map(operations.map((o) => [`${o.method} ${o.path}`, o.kind]));
const opBody = new Map(operations.map((o) => [`${o.method} ${o.path}`, o.body.map(bare)]));
for (const file of webFiles.keys()) {
  const path = relative(WEB, file).split("\\").join("/"); if (!file.endsWith(".tsx")) continue;
  for (const f of fieldsOf(readFileSync(file, "utf8"), path)) {
    if (!forms.has(f.form)) {
      const unit = units.get(key(file, f.component)) ?? units.get(key(file, "default"));
      const at = [...(unit ? unitPages.get(key(file, unit.name)) ?? [] : [])]; const app = at.filter((p) => pages.has(p));
      // Buttons that save are often in the component around the fields
      const near = [...units.values()].filter((u) => u.file === file); 
      // Only addresses whose beginning is written out say for certain where a form is saved
      const own = (u) => u.calls.filter(([m, p]) => m !== "GET" && !p.startsWith("/*") && (m !== "*" || !p.includes("*")) && (!p.startsWith("…") || p.length > 3)).flatMap(([m, p]) => operationsAt(m, p)).filter((o) => !o.startsWith("GET") && opKind.get(o) === "app");
      const around = near.filter((u) => unit && (u === unit || u.uses.has(key(file, unit.name)) || unit.uses.has(key(file, u.name)))).flatMap(own); const all = near.flatMap(own);
      const up = (names, n) => { if (!n || !names.length) return []; const next = [...units.entries()].filter(([, u]) => names.some((k) => u.uses.has(k))).map(([k]) => k); return [...new Set([...next.flatMap((k) => own(units.get(k))), ...up(next.filter((k) => !shared.has(k)).slice(0, 40), n - 1)])]; };
      const users2 = unit ? up([key(file, unit.name)], 3) : [], below = unit ? [...unit.uses].map(home).filter(Boolean).flatMap((k) => own(units.get(k))) : [];
      forms.set(f.form, { key: f.form, name: words(f.component === "Page" || f.component === "Default" ? path.split("/").slice(-2)[0].replace(/[[\]().]/g, "") : f.component).replace(/ (form|dialog|modal|panel|editor)$/i, ""), pages: app.sort(), console: !app.length && at.some((p) => p.startsWith("!console")), outside: !app.length && !at.some((p) => p.startsWith("!console")) && !at.includes("*"), shell: at.includes("*"), sends: [HINTS.forms[f.form] ?? [], [...new Set(around)], [...new Set(all)], [...new Set(users2)], [...new Set(below)]], fields: [] });
    }
    const form = forms.get(f.form); const hits = (t, ok) => t.flatMap((o) => { const k = (opBody.get(o) ?? []).filter(ok); return k.length === 1 || k.includes(f.prop) ? [`${o} ${k.includes(f.prop) ? f.prop : k[0]}`] : []; });
    const every = [...new Set(form.sends.flat())], tiers = !f.prop ? [] : [[f.prop], aliasOf(file, f.prop)].flatMap((names) => [(k) => names.includes(k), (k) => names.some((n) => k.endsWith(`.${n}`))]).map((ok) => hits(every, ok));
    const saves = !f.prop ? [] : [[f.prop], aliasOf(file, f.prop)].flatMap((names) => [(k) => names.includes(k), (k) => names.some((n) => k.endsWith(`.${n}`))]).flatMap((ok) => form.sends.map((t) => hits(t, ok))).find((t) => t.length) ?? [];
    form.fields.push({ id: f.id, label: f.label, ...(f.prop ? { prop: f.prop } : {}), ...(f.list ? { list: f.list } : {}), ...(f.must ? { must: true } : {}), ...(f.control ? { control: f.control } : {}), ...(saves.length ? { saves } : {}), tiers });
  }
  each(webFiles.get(file), (n) => {
    if (!ts.isObjectLiteralExpression(n)) return; const p = Object.fromEntries(n.properties.filter((x) => ts.isPropertyAssignment(x)).map((x) => [x.name.getText(), x.initializer]));
    if (p.id && p.title && p.span && p.node && ts.isStringLiteralLike(p.id)) { const k = `${path.split("/").pop().replace(".tsx", "")}.${p.id.text}`; widgets.set(k, { key: k, id: p.id.text, name: lit(p.title) || words(p.id.text), console: /Console/.test(path) }); }
  });
}
/**
 * A rule for a field changes what is saved, so a doubtful connection is worse than none. When several fields of a form claim one
 * value, only those named like it keep it; and one lone match in a large request is a filter that happens to have the same name.
 */
const stems = (t) => t.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 2).map((x) => x.slice(0, 5));
for (const f of forms.values()) {
  if (/Filter|Period/.test(f.key)) for (const x of f.fields) delete x.saves;
  // A form is saved where most of its fields go. A field that also fits there is not saved at some other address.
  const count = new Map(); for (const x of f.fields) for (const o of new Set((x.saves ?? []).map((v) => v.split(" ").slice(0, 2).join(" ")))) count.set(o, (count.get(o) ?? 0) + 1);
  const top = Math.max(0, ...count.values()), main = new Set([...count].filter(([, n]) => top > 3 && n >= top * 0.4).map(([o]) => o));
  for (const x of f.fields) { const at = (l) => l.filter((v) => main.has(v.split(" ").slice(0, 2).join(" "))), home = x.tiers.map(at).find((l) => l.length); if (home) { const has = new Set(home.map((v) => v.split(" ").slice(0, 2).join(" "))); x.saves = [...home, ...x.tiers.flatMap(at).filter((v) => { const o = v.split(" ").slice(0, 2).join(" "); return !has.has(o) && has.add(o); })]; } delete x.tiers; }
  const claims = new Map(); for (const x of f.fields) for (const v of x.saves ?? []) claims.set(v, [...(claims.get(v) ?? []), x]);
  for (const [v, l] of claims) {
    if (new Set(l.map((x) => x.id)).size < 2) continue; const want = stems(v.split(" ")[2].split(".").pop());
    for (const x of l) if (!stems(x.label).some((t) => want.includes(t))) x.saves = x.saves.filter((y) => y !== v);
  }
  const per = new Map(); for (const x of f.fields) for (const v of x.saves ?? []) { const o = v.split(" ").slice(0, 2).join(" "); per.set(o, (per.get(o) ?? new Set()).add(x.id)); }
  for (const x of f.fields) if (x.saves) { x.saves = x.saves.filter((v) => { const o = v.split(" ").slice(0, 2).join(" "); return per.get(o).size > 1 || (opBody.get(o) ?? []).filter((k) => !k.includes(".")).length < 4; }); if (!x.saves.length) delete x.saves; }
}
for (const f of forms.values()) { f.sends = [...new Set(f.fields.flatMap((x) => (x.saves ?? []).map((o) => o.split(" ").slice(0, 2).join(" "))))]; if (!f.sends.length) delete f.sends; }

const out = {
  menu, pages: [...pages.values()],
  forms: [...forms.values()].filter((f) => !f.console).map(({ console: _c, ...f }) => f).sort((a, b) => a.key.localeCompare(b.key)),
  widgets: [...widgets.values()].filter((w) => !w.console).map(({ console: _c, ...w }) => w).sort((a, b) => a.key.localeCompare(b.key)),
  operations: operations.map(({ body, ...o }) => { const at = usedOn(`${o.method} ${o.path}`); return { ...o, ...(at ? { pages: at } : {}), ...(body.length ? { body } : {}) }; }),
};
const lines = (a) => a.map((x) => `  ${JSON.stringify(x)},`).join("\n");
const text = `// Written by packages/core/registry/scan.mjs. Do not edit; run "pnpm registry" after a change or a merge.
/* eslint-disable */
import type { Manifest } from "./controls";
const parts = ${"{"}
${Object.entries(out).map(([k, v]) => `${k}: [\n${lines(v)}\n],`).join("\n")}
${"}"};
export const REGISTRY = parts as unknown as Manifest;
`;
const check = process.argv.includes("--check"), before = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
if (process.argv.includes("--stats")) {
  const fields = out.forms.flatMap((f) => f.fields.map((x) => ({ ...x, form: f }))); const writable = fields.filter((f) => !f.saves);
  console.log({ menu: menu.length, pages: out.pages.length, forms: out.forms.length, fields: fields.length, bound: fields.length - writable.length, widgets: out.widgets.length, operations: operations.length, withBody: operations.filter((o) => o.body.length).length });
  if (process.argv.includes("--open")) for (const f of writable) console.log(f.id, "|", f.prop ?? "-", "|", f.control ?? "-", "|", f.form.outside ? "outside" : "");
}
if (check) { if (before !== text) { console.error('The feature registry does not match the code. Run "pnpm registry" and commit packages/core/src/registry.generated.ts.'); process.exit(1); } }
else if (before !== text) writeFileSync(OUT, text);
