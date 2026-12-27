/**
 * Runs inside the page and returns what is wrong with its layout. Used by scripts/check-layout.mjs.
 *
 *  page-wide      something makes the page wider than the screen
 *  outside        a control or a text lies partly outside the screen and nothing scrolls to it
 *  overlap        two texts, or a text and a control, lie on each other
 *  broken-word    a word of normal length is split over two lines without a hyphen
 *  spill          a text leaves the button, badge, field or card it belongs to
 *  cut            a text is cut off without an ellipsis
 *  no-full-text   a text is shortened with an ellipsis and nothing shows the whole text
 *  covered        a control cannot be clicked because something else lies on it at every scroll position
 *
 * Mark something that is meant to be so with data-layout-ok.
 *
 * With a selector only what is inside the last visible match is compared, for example an open window.
 */
export function inspect(within) {
  const scope = within ? [...document.querySelectorAll(within)].filter((e) => e.checkVisibility()).at(-1) : null; const inside = (e) => !scope || scope.contains(e);
  const W = document.documentElement.clientWidth, out = [], seen = new Set();
  const label = (e) => { const t = (e.getAttribute("aria-label") || e.innerText || e.textContent || e.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ").slice(0, 60); return `${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).slice(0, 5).join(".") : ""} "${t}"`; };
  const add = (kind, el, detail, other) => { const key = kind + label(el) + (other ? label(other) : ""); if (seen.has(key)) return; seen.add(key); out.push({ kind, el: label(el), ...(other ? { other: label(other) } : {}), detail }); };
  const styles = new Map(); const css = (e) => { let s = styles.get(e); if (!s) styles.set(e, (s = getComputedStyle(e))); return s; };
  const skip = (e) => !e.checkVisibility() || !!e.closest("[data-layout-ok], [aria-hidden='true'], svg, canvas, iframe, nextjs-portal, .sr-only");
  const layer = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { const p = css(n).position; if (p === "fixed" || p === "sticky") return n; } return null; };
  /** A button laid over a whole card on purpose, so that the card can be clicked anywhere. */
  const wholeCard = (a) => { if (a.text || css(a.el).position !== "absolute") return false; const p = a.el.offsetParent?.getBoundingClientRect(); return !!p && a.raw.width > p.width - 6 && a.raw.height > p.height - 6; };
  /** A small control in the corner of a large one. The texts of the large one are compared by themselves. */
  const inCorner = (a, b) => !a.text && !b.text && [[a, b], [b, a]].some(([s, l]) => s.raw.left >= l.raw.left - 1 && s.raw.right <= l.raw.right + 1 && s.raw.top >= l.raw.top - 1 && s.raw.bottom <= l.raw.bottom + 1 && s.raw.width * s.raw.height < l.raw.width * l.raw.height * 0.4);
  const scrolls = (v) => v === "auto" || v === "scroll";
  /** Containers as wide as the screen do not count at the sides: what they cut off has left the screen.
   *  Returns the part of a box that can be seen, and whether its container scrolls sideways. */
  const visible = (el, r) => {
    let { left, top, right, bottom } = r, sideways = false;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const s = css(n); if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) < 0.05) return null;
      if (n !== el || r.own === false) { if (s.overflowX !== "visible" || s.overflowY !== "visible") { const b = n.getBoundingClientRect(); if (s.overflowX !== "visible" && !(!scrolls(s.overflowX) && b.left < 1 && b.right > W - 1)) { left = Math.max(left, b.left); right = Math.min(right, b.right); if (scrolls(s.overflowX)) sideways = true; } if (s.overflowY !== "visible") { top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); } } }
      if (s.position === "fixed") break;
    }
    return right - left > 1 && bottom - top > 1 ? { left, top, right, bottom, sideways } : null;
  };

  // Atoms: each line of text and each control
  const atoms = []; const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode()); ) {
    if (!n.data.trim()) continue; const el = n.parentElement; if (!el || !inside(el) || skip(el) || ["SCRIPT", "STYLE", "NOSCRIPT", "OPTION", "TEXTAREA", "TITLE"].includes(el.tagName)) continue;
    const range = document.createRange(); range.selectNodeContents(n); const s = css(el), size = parseFloat(s.fontSize); if (size < 1 || s.visibility === "hidden") continue;
    for (const b of range.getClientRects()) {
      if (b.width < 2 || b.height < 2) continue;
      // Letters only, without the free space of the line above and below them
      const h = Math.min(b.height, size), mid = (b.top + b.bottom) / 2, r = { left: b.left, right: b.right, top: mid - h * 0.42, bottom: mid + h * 0.42, own: false };
      const v = visible(el, r); if (!v) continue; atoms.push({ el, text: true, raw: r, ...v, layer: layer(el) });
    }
  }
  const controls = [...document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=switch], [role=combobox]")].filter((e) => inside(e) && !skip(e));
  for (const el of controls) { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || css(el).display === "inline") continue; const v = visible(el, r); if (v) atoms.push({ el, raw: r, ...v, layer: layer(el) }); }

  // Words of normal length that had to be split
  for (const el of new Set(atoms.filter((a) => a.text).map((a) => a.el))) for (const n of el.childNodes) {
    if (n.nodeType !== 3 || css(el).hyphens === "auto" || css(el).wordBreak === "break-all") continue;
    for (const m of n.data.matchAll(/(?<![\p{L}\d@._-])\p{L}{3,14}(?![\p{L}\d@._-])/gu)) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const q = [...g.getClientRects()].filter((x) => x.width > 1); if (q.length > 1 && Math.abs(q[0].top - q.at(-1).top) > 4) { add("broken-word", el, m[0]); break; } }
  }

  // Page and screen
  if (document.documentElement.scrollWidth > window.innerWidth + 1) add("page-wide", document.body, `${document.documentElement.scrollWidth} px on a screen of ${window.innerWidth}`);
  for (const a of atoms) if (!a.sideways && (a.right > W + 1.5 || a.left < -1.5)) add("outside", a.el, `from ${Math.round(a.left)} to ${Math.round(a.right)} on ${W}`);

  // Texts and controls on each other, looked up in rows of 40 px so that long lists stay fast
  const rows = new Map(); atoms.forEach((a, i) => { for (let y = Math.floor(a.top / 40); y <= Math.floor(a.bottom / 40); y++) (rows.get(y) ?? rows.set(y, []).get(y)).push(i); });
  const done = new Set();
  for (const list of rows.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = atoms[list[i]], b = atoms[list[j]]; if (a.el === b.el && a.text === b.text && !a.text) continue;
    if (a.layer !== b.layer || a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el) || wholeCard(a) || wholeCard(b) || inCorner(a, b)) continue;
    const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (x < 2.5 || y < 2.5) continue;
    const key = `${list[i]}-${list[j]}`; if (done.has(key)) continue; done.add(key);
    // A label that belongs to its own control (icon buttons in a field) is fine: the field leaves room for it with padding
    const field = [a, b].find((k) => !k.text && /^(INPUT|TEXTAREA|SELECT)$/.test(k.el.tagName)), other = field === a ? b : a;
    if (field) { const s = css(field.el), f = field.raw, pl = parseFloat(s.paddingLeft), pr = parseFloat(s.paddingRight); if (other.right <= f.left + pl + 1 || other.left >= f.right - pr - 1) continue; if (f.width < 24) continue; }
    add("overlap", a.el, `${Math.round(x)} x ${Math.round(y)} px`, b.el);
  }

  // Texts and their boxes
  const boxed = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { const s = css(n); if (s.display === "inline" || s.display === "contents") continue; const back = s.backgroundColor, line = parseFloat(s.borderLeftWidth) > 0 && !/, 0\)|transparent/.test(s.borderLeftColor); if (line || (back && !/, 0\)$|transparent/.test(back)) || s.backgroundImage !== "none") return n; if (s.position === "absolute" || s.position === "fixed") return null; } return null; };
  for (const a of atoms) {
    if (!a.text) continue; const box = boxed(a.el); if (!box || box === document.body || box.classList.contains("ws")) continue;
    const b = box.getBoundingClientRect(), dx = Math.max(b.left - a.left, a.right - b.right), dy = Math.max(b.top - a.top, a.bottom - b.bottom); if (dx > 1.5 || dy > 1.5) add("spill", a.el, `${Math.round(Math.max(dx, dy))} px outside its box`, box);
  }
  const checked = new Set();
  for (const a of atoms) for (let n = a.text ? a.el : null, d = 0; n && n !== document.body && d < 8; n = n.parentElement, d++) {
    const s = css(n); if (s.overflowX === "visible" && s.overflowY === "visible") continue; if (checked.has(n)) break; 
    const b = n.getBoundingClientRect(), r = a.raw, dx = scrolls(s.overflowX) ? 0 : Math.max(b.left - r.left, r.right - b.right), dy = scrolls(s.overflowY) ? 0 : Math.max(b.top - r.top, r.bottom - b.bottom);
    if (dx > 1.5 || dy > 1.5) {
      checked.add(n); const dots = s.textOverflow === "ellipsis" && dy <= 1.5 || (s.webkitLineClamp !== "none" && s.webkitLineClamp !== "");
      if (!dots) add("cut", a.el, `${Math.round(Math.max(dx, dy))} px hidden`, n); else if (!n.closest("[title]") && !n.querySelector("[title]") && !n.closest("[aria-label], [role=combobox], [role=option]")) !document.documentElement.hasAttribute("data-full-text") && add("no-full-text", a.el, "shortened");
    }
    break;
  }

  // Controls under something else. Only fixed layers can do this, everything else was compared above.
  const fixed = [...document.querySelectorAll("body *")].filter((e) => css(e).position === "fixed" && !skip(e) && css(e).pointerEvents !== "none").map((e) => ({ e, r: e.getBoundingClientRect() })).filter(({ r }) => r.width > 8 && r.height > 8);
  const H = window.innerHeight, end = document.documentElement.scrollHeight - window.scrollY; 
  for (const a of atoms) { if (a.text || a.layer) continue; for (const { e, r } of fixed) if (r.bottom > H - 4 && r.top > H / 2) { const x = Math.min(a.right, r.right) - Math.max(a.left, r.left), lowest = end - a.bottom; if (x > 4 && lowest < H - r.top - 4) add("covered", a.el, "at the end of the page", e); } }
  return out;
}
