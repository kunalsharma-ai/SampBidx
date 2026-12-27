/** Gives every <Field> its name in the feature registry while the web application is built. See fields.cjs. */
const { fieldsOf } = require("./fields.cjs");
const { relative, sep } = require("node:path");

module.exports = function (source) {
  const at = this.resourcePath.split(sep).join("/"); const root = at.lastIndexOf("/apps/web/");
  const file = root < 0 ? relative(process.cwd(), at) : at.slice(root + "/apps/web/".length);
  if (!/\.tsx$/.test(file)) return source;
  let out = source;
  for (const f of fieldsOf(source, file, true).filter((x) => x.at !== null).sort((a, b) => b.at - a.at)) out = `${out.slice(0, f.at)} ${f.many ? `regIn=${JSON.stringify(f.form)}` : `reg=${JSON.stringify(f.id)}`}${out.slice(f.at)}`;
  return out;
};
