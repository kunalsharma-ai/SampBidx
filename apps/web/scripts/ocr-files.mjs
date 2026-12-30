/** Puts the files for reading text out of pictures (Tesseract, Apache 2.0) beside the application, so that the browser loads them from here and no picture and no request goes to anybody else. */
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const need = createRequire(import.meta.url), at = need.resolve("tesseract.js/package.json"), core = dirname(createRequire(at).resolve("tesseract.js-core/package.json"));
const to = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "ocr"); mkdirSync(to, { recursive: true });
const files = [[join(dirname(at), "dist", "worker.min.js"), "worker.min.js"], ...["", "-simd", "-relaxedsimd"].map((k) => [join(core, `tesseract-core${k}-lstm.wasm.js`), `tesseract-core${k}-lstm.wasm.js`]), [join(dirname(need.resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int", "eng.traineddata.gz"), "eng.traineddata.gz"]];
for (const [from, name] of files) { const f = join(to, name); if (!existsSync(f) || statSync(f).size !== statSync(from).size) copyFileSync(from, f); }
