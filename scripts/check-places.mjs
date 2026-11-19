// The core never names a place an edition runs in; text that says where the plugin runs comes from
// the edition through the environment port. Two of the words are kept as SHA-256 digests, so that
// this file does not spell them either.
//
//   node scripts/check-places.mjs <dir|file>...
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The scope of the organization's packages is not a place.
const NAMED = /\bshelves[-_ ]?hub\b|\bhub\b/gi;
const PACKAGE_SCOPE = /@shelveshub\//gi;

// Compared word by word, camelCase and snake_case split.
export const DIGESTS = new Set([
  "18fb500ee505716914a3688d9c8e2b1d0b0cc985b4b837452f945cce808153d9",
  "12c87370d1b5472793e67682596b60efe2c6038d63d04134a1a88544509737b4",
]);

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".css",
  ".py",
]);
const SKIP_DIRS = new Set(["node_modules", "dist", "coverage", "__pycache__", ".venv", ".git"]);

const digest = (word) => createHash("sha256").update(word.toLowerCase()).digest("hex");

export function scanText(text) {
  const hits = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(PACKAGE_SCOPE, (s) => " ".repeat(s.length));
    const hit = (index, match) =>
      hits.push({ line: i + 1, column: index + 1, match, text: raw.trim() });
    for (const m of line.matchAll(NAMED)) hit(m.index, m[0]);
    for (const m of line.matchAll(/[A-Za-z]+/g)) {
      for (const part of m[0].split(/(?<=[a-z])(?=[A-Z])/)) {
        if (DIGESTS.has(digest(part))) hit(m.index + m[0].indexOf(part), part);
      }
    }
  });
  return hits;
}

function walk(dir, out) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(full, out);
    } else if (CODE_EXTENSIONS.has(extname(name))) {
      out.push(full);
    }
  }
  return out;
}

export function checkPlaces(target) {
  const root = resolve(target);
  const files = statSync(root).isDirectory() ? walk(root, []) : [root];
  const violations = [];
  for (const file of files) {
    for (const hit of scanText(readFileSync(file, "utf8"))) violations.push({ file, ...hit });
  }
  return { scanned: files.length, violations };
}

export function main(argv, log = console.log, error = console.error) {
  if (argv.length === 0) {
    error("[places] usage: check-places.mjs <dir|file>...");
    return 2;
  }
  let failed = 0;
  for (const target of argv) {
    const { scanned, violations } = checkPlaces(target);
    for (const v of violations)
      error(`${relative(process.cwd(), v.file)}:${v.line}:${v.column}  "${v.match}"  ${v.text}`);
    failed += violations.length;
    log(`[places] ${target}: ${scanned} file(s) scanned, ${violations.length} violation(s).`);
  }
  return failed > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
