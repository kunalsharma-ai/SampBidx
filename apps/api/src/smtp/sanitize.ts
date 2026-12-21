import sanitizeHtml from "sanitize-html";

/**
 * Cleans HTML written in the e-mail editor or a template before it is stored or sent:
 * formatting, lists, links, tables and images stay; scripts, event handlers, forms and frames go.
 */
export function sanitizeMailHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ["p", "br", "div", "span", "b", "strong", "i", "em", "u", "s", "strike", "sub", "sup", "font", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "code", "hr",
      "ul", "ol", "li", "a", "img", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption", "colgroup", "col", "center", "small", "big", "html", "head", "body", "style", "title", "meta"],
    allowedAttributes: {
      "*": ["style", "align", "dir", "class", "width", "height", "bgcolor", "valign", "border", "cellpadding", "cellspacing", "colspan", "rowspan"],
      a: ["href", "target", "rel", "title", "name"],
      img: ["src", "alt", "title", "width", "height"],
      font: ["color", "face", "size"],
      meta: ["charset", "name", "content"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel", "cid"],
    allowedSchemesByTag: { img: ["http", "https", "cid", "data"] },
    allowedSchemesAppliedToAttributes: ["href", "src"],
    allowProtocolRelative: false,
    allowVulnerableTags: true, // <style> inside e-mail bodies; script/iframe/object stay disallowed
    nonTextTags: ["script", "textarea", "option", "noscript", "iframe", "object", "embed"],
    transformTags: { a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, rel: "noopener noreferrer" } }) },
  });
}
