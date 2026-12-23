#!/usr/bin/env node
// docs/liquid-glass-spec.md carries the whole renderer, to be copied into
// other projects. Fails when its copy differs from the one that ships here.
//
// Run: node scripts/check-liquid-glass.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");
const spec = read("docs/liquid-glass-spec.md");

const stale = [
  ["js", "main-site/js/liquid-glass.js"],
  ["js", "main-site/js/glass-blobs.js"],
  ["css", "main-site/css/liquid-glass.css"],
].filter(([lang, path]) => !spec.includes(`\`\`\`${lang}\n${read(path)}\`\`\``));

if (stale.length) {
  console.error(`docs/liquid-glass-spec.md differs from:\n  - ${stale.map(([, path]) => path).join("\n  - ")}`);
  process.exit(1);
}
console.log("liquid glass ok: the spec carries the code that ships.");
