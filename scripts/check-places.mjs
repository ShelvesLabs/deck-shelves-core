// The core never names a place an edition runs in; text that says where the plugin runs comes from
// the edition through the environment port. Two of the words are kept as SHA-256 digests, so that
// this file does not spell them either.
//
//   node scripts/check-places.mjs <dir|file>...
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const NAMED = /\bshelves[-_ ]?hub\b|\bhub\b/gi;

// The package scopes the places may cite; any other scope is refused.
export const ALLOWED_SCOPES = new Set([
  "@biomejs",
  "@deck-shelves",
  "@open-gaming-tools",
  "@santojon",
  "@shelveslabs",
  "@types",
  "@vitest",
]);
const PACKAGE_SCOPE = /@[a-z0-9][a-z0-9._-]*\//gi;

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

const unlistedScopes = (raw) =>
  [...raw.matchAll(PACKAGE_SCOPE)]
    .filter((m) => !ALLOWED_SCOPES.has(m[0].slice(0, -1).toLowerCase()))
    .map((m) => ({ column: m.index + 1, match: m[0] }));

const namedWords = (line) =>
  [...line.matchAll(NAMED)].map((m) => ({ column: m.index + 1, match: m[0] }));

const listedParts = (word) =>
  word.split(/(?<=[a-z])(?=[A-Z])/).filter((part) => DIGESTS.has(digest(part)));

const digestWords = (line) =>
  [...line.matchAll(/[A-Za-z]+/g)].flatMap((m) =>
    listedParts(m[0]).map((part) => ({ column: m.index + m[0].indexOf(part) + 1, match: part })),
  );

function scanLine(raw, line) {
  const blanked = raw.replace(PACKAGE_SCOPE, (s) => " ".repeat(s.length));
  return [...unlistedScopes(raw), ...namedWords(blanked), ...digestWords(blanked)].map((h) => ({
    line,
    ...h,
    text: raw.trim(),
  }));
}

export function scanText(text) {
  return text.split(/\r?\n/).flatMap((raw, i) => scanLine(raw, i + 1));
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
