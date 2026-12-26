/**
 * Finds the form fields of one source file and gives each of them its name in the feature registry.
 *
 * Used twice, so that the registry and the running application can never disagree:
 *   scan.mjs          writes the list the Console Admin controls (packages/core/src/registry.generated.ts)
 *   field-loader.cjs  hands every field its name while the web application is built
 *
 * Nobody has to register a field by hand. Whoever writes <Field label="Tax ID"> has registered it.
 */
const ts = require("typescript");

/** Elements that stand for one input with its label. The attribute that names it comes first. */
const FIELD_TAGS = { Field: ["label"], ToggleRow: ["label"], Input: ["aria-label"], Select: ["aria-label"], Textarea: ["aria-label"], Toggle: ["label"] };
/** An input inside a labelled field is part of it, not a field of its own. */
const insideField = (n) => { for (let p = n.parent; p; p = p.parent) { if (ts.isJsxElement(p) && p.openingElement !== n && p.openingElement.tagName.getText() === "Field") return true; if (ts.isFunctionDeclaration(p)) return false; } return false; };
const slug = (s) => s.normalize("NFKD").replace(/['’]/g, "").replace(/\s*(\*|\(optional\))$/i, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase().slice(0, 60);
const words = (s) => { const w = s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); };

/** The component a piece of code stands in. */
function ownerOf(node) {
  let name = null;
  for (let n = node.parent; n; n = n.parent) {
    if (ts.isFunctionDeclaration(n) && n.name && /^[A-Z]/.test(n.name.text)) name = { name: n.name.text, node: n };
    else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && /^[A-Z][a-z]/.test(n.name.text)) name = { name: n.name.text, node: n };
    else if (ts.isFunctionDeclaration(n) && !n.name && !name) name = { name: "Page", node: n };
    if (name && n.parent && ts.isSourceFile(n.parent)) break;
  }
  return name;
}
const attr = (el, name) => el.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText() === name);
/** The text of an attribute: a plain string, or the first text of a choice such as edit ? "New password" : "Password". */
function textOf(a) {
  if (!a || !a.initializer) return null;
  if (ts.isStringLiteral(a.initializer)) return a.initializer.text;
  let found = null;
  const look = (n) => { if (found !== null) return; if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) { if (/[A-Za-z]{2}/.test(n.text)) found = n.text; return; } if (ts.isTemplateExpression(n)) { const t = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(" ").trim(); if (/[A-Za-z]{2}/.test(t)) found = t; return; } if (ts.isCallExpression(n) && !/^(t|tr)$/.test(n.expression.getText())) return; if (ts.isConditionalExpression(n)) { look(n.whenTrue); look(n.whenFalse); return; } ts.forEachChild(n, look); };
  look(a.initializer);
  return found;
}
const literalArg = (n) => { let hit = null; const look = (x) => { if (hit) return; if (ts.isCallExpression(x) && x.arguments[0] && ts.isStringLiteral(x.arguments[0]) && /^[a-z][A-Za-z0-9]*$/.test(x.arguments[0].text)) { hit = x.arguments[0].text; return; } ts.forEachChild(x, look); }; look(n); return hit; };
const LISTS = new Set(["replace", "toFixed", "toUpperCase", "concat", "map", "split", "join", "filter", "slice", "toString", "trim", "includes", "length", "find", "some"]);
/** The property behind value={f.taxId} or checked={rules.on}. */
function propOf(expr) {
  let hit = null;
  const look = (n) => {
    if (hit) return;
    if (ts.isPropertyAccessExpression(n)) { const p = n.name.text; if (LISTS.has(p) || p === "current" || p === "data") { look(n.expression); return; } if (p === "value" && ts.isIdentifier(n.expression)) { hit = n.expression.text; return; } hit = p; return; }
    if (ts.isElementAccessExpression(n) && ts.isStringLiteral(n.argumentExpression)) { hit = n.argumentExpression.text; return; }
    if (ts.isIdentifier(n) && !["undefined", "String", "Number", "null"].includes(n.text)) { hit = n.text; return; }
    if (ts.isCallExpression(n)) { if (ts.isPropertyAccessExpression(n.expression)) { look(n.expression); if (hit) return; } for (const x of n.arguments) look(x); return; }
    if (ts.isConditionalExpression(n)) { look(n.whenTrue); look(n.whenFalse); look(n.condition); return; }
    ts.forEachChild(n, look);
  };
  look(expr);
  return hit;
}
function boundTo(el) {
  let hit = null, list = null, kind = null;
  const look = (n) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText();
      if (!kind && /^[A-Z]|^(input|select|textarea)$/.test(tag) && !["Fragment"].includes(tag)) kind = tag;
      const l = attr(n, "list"); if (!list && l && l.initializer && ts.isStringLiteral(l.initializer)) list = l.initializer.text;
      for (const name of ["value", "checked", "values", "picked"]) { const v = attr(n, name); if (!hit && v && v.initializer && ts.isJsxExpression(v.initializer) && v.initializer.expression) hit = propOf(v.initializer.expression); }
      // {...text("taxId")} and onChange={set("taxId")}
      if (!hit) for (const a of n.attributes.properties) if (!hit && (ts.isJsxSpreadAttribute(a) || /^on(Change|Files)$/.test(a.name?.getText() ?? ""))) hit = literalArg(a);
    }
    ts.forEachChild(n, look);
  };
  if (ts.isJsxElement(el.parent)) el.parent.children.forEach(look); else look(el);
  return { prop: hit, list, control: kind };
}

/**
 * One <Field label={label}> inside a small helper stands for many fields. Their names are where the helper is used:
 * text("taxId", "Tax ID"), <Num label="Hours" />, or a list of names that is walked through with map.
 */
function manyOf(src, n, labelAttr) {
  const e = labelAttr?.initializer && ts.isJsxExpression(labelAttr.initializer) ? labelAttr.initializer.expression : null; if (!e || !ts.isIdentifier(e)) return [];
  for (let f = n.parent; f; f = f.parent) {
    if (!ts.isArrowFunction(f) && !ts.isFunctionDeclaration(f) && !ts.isFunctionExpression(f)) continue;
    const out = []; const add = (label, prop) => out.push({ label, prop });
    for (const [i, p] of f.parameters.entries()) {
      if (ts.isIdentifier(p.name) && p.name.text === e.text) {
        const name = f.name?.text ?? (f.parent && ts.isVariableDeclaration(f.parent) ? f.parent.name.getText() : null); if (!name) return [];
        const see = (x) => { if (ts.isCallExpression(x) && x.expression.getText() === name && x.arguments[i] && ts.isStringLiteralLike(x.arguments[i])) add(x.arguments[i].text, x.arguments.find((a, j) => j !== i && ts.isStringLiteralLike(a) && /^[a-z][A-Za-z0-9]*$/.test(a.text))?.text ?? null); ts.forEachChild(x, see); }; see(src); return out;
      }
      if (ts.isObjectBindingPattern(p.name) && p.name.elements.some((x) => x.name.getText() === e.text && !x.propertyName) && ts.isFunctionDeclaration(f) && f.name) {
        const see = (x) => { if ((ts.isJsxSelfClosingElement(x) || ts.isJsxOpeningElement(x)) && x.tagName.getText() === f.name.text) { const l = attr(x, e.text); if (l?.initializer && ts.isStringLiteral(l.initializer)) add(l.initializer.text, boundTo(x).prop); } ts.forEachChild(x, see); }; see(src); return out;
      }
      if (ts.isArrayBindingPattern(p.name)) {
        const at = p.name.elements.findIndex((x) => ts.isBindingElement(x) && x.name.getText() === e.text); if (at < 0) continue;
        let list = f.parent && ts.isCallExpression(f.parent) && ts.isPropertyAccessExpression(f.parent.expression) ? f.parent.expression.expression : null; while (list && (ts.isAsExpression(list) || ts.isParenthesizedExpression(list))) list = list.expression;
        if (list && ts.isIdentifier(list)) { const nm = list.text; list = null; const see = (x) => { if (ts.isVariableDeclaration(x) && x.name.getText() === nm && x.initializer) { let v = x.initializer; while (ts.isAsExpression(v) || ts.isParenthesizedExpression(v)) v = v.expression; list = v; } ts.forEachChild(x, see); }; see(src); }
        if (!list || !ts.isArrayLiteralExpression(list)) return [];
        for (const row of list.elements) if (ts.isArrayLiteralExpression(row) && row.elements[at] && ts.isStringLiteralLike(row.elements[at])) add(row.elements[at].text, row.elements.find((a, j) => j !== at && ts.isStringLiteralLike(a) && /^[a-z][A-Za-z0-9]*$/.test(a.text))?.text ?? null);
        return out;
      }
    }
    if (ts.isFunctionDeclaration(f)) return [];
  }
  return [];
}

/** @returns {{ id: string, form: string, component: string, label: string, prop: string|null, list: string|null, control: string|null, at: number, title: string|null }[]} */
function fieldsOf(text, file) {
  const out = []; if (!/<(Field|ToggleRow|Input|Select|Textarea|Toggle)\b/.test(text)) return out;
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const used = new Map();
  const visit = (n) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && FIELD_TAGS[n.tagName.getText()]) {
      const owner = ownerOf(n), tag = n.tagName.getText();
      if (!/^(Field|ToggleRow)$/.test(tag) && (insideField(n) || !attr(n, FIELD_TAGS[tag][0]))) { ts.forEachChild(n, visit); return; }
      const label = textOf(attr(n, FIELD_TAGS[tag][0])); const b = boundTo(n);
      // A field whose text is worked out while running is named after what it holds
      const name = label ? slug(label) : b.prop ? slug(words(b.prop)) : null;
      if (owner && name && !/components\/ui\//.test(file)) {
        const stem = file.replace(/^(app|components)\//, "").replace(/^(app|console)\/\(app\)\//, "$1/").replace(/\/?page\.tsx$/, "").replace(/\.tsx$/, "").replace(/^features\//, "").replace(/[[\]().]+/g, "") || "start";
        const form = `${stem}#${owner.name}`; if (!label && attr(n, FIELD_TAGS[tag][0])) {
          const many = manyOf(src, n, attr(n, FIELD_TAGS[tag][0])).filter((m) => /[A-Za-z]{2}/.test(m.label));
          if (many.length) {
            for (const [i, m] of many.entries()) { const id = `${form}.${slug(m.label)}`; if (out.some((o) => o.id === id)) continue; out.push({ id, form, component: owner.name, owner: owner.node, label: m.label.replace(/\s*(\*|\(optional\))$/i, "").trim(), must: /\*$/.test(m.label), ...b, prop: m.prop ?? null, at: i ? null : n.tagName.getEnd(), many: true, tag }); }
            if (!out.some((o) => o.at === n.tagName.getEnd())) out.push({ form, at: n.tagName.getEnd(), many: true, skip: true });
            ts.forEachChild(n, visit); return;
          }
        }
        let id = `${form}.${name}`; const c = (used.get(id) ?? 0) + 1; used.set(id, c); if (c > 1) id += `_${c}`;
        out.push({ id, form, component: owner.name, owner: owner.node, label: (label ?? words(b.prop)).replace(/\s*(\*|\(optional\))$/i, "").trim(), must: !!attr(n, "required") || /\*$/.test(label ?? ""), ...b, at: n.tagName.getEnd(), tag });
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return out;
}
module.exports = { fieldsOf: (t, f, all) => { const r = fieldsOf(t, f); return all ? r : r.filter((x) => !x.skip); }, ownerOf, attr, textOf, slug, words, ts };
