// The core never names the client's scripting object, stores or internals, and only the public API
// and coexistence code touch the global object, for the globals they own.
//
//   node scripts/check-client-globals.mjs <dir|file>...
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const CLIENT = [
  /\bSteamClient\b/,
  /\bSteamUIStore\b/,
  /\bwebpackChunk\w*/,
  /\bwebpackJsonp\w*/,
  /\b__webpack_\w+/,
  /\b__reactFiber\w*/,
  /\b__reactProps\w*/,
  /\b__reactContainer\w*/,
  /\b__REACT_DEVTOOLS_GLOBAL_HOOK__\b/,
  /\bMainWindowBrowserManager\b/,
  /\bappStore\b/,
  /\bappDetailsStore\b/,
  /\bappInfoStore\b/,
  /\bcollectionStore\b/,
  /\bfriendStore\b/,
  /\buiStore\b/,
  /\bLocalizationManager\b/,
  /\bg_[A-Z]\w*/,
];

const GLOBAL_OBJECT = /(?<![\w$.])(?:globalThis|window|self)\b(?!\s*\??:)/g;

// The public API's global and the coexistence signals, as a folder or a single file.
const GLOBAL_OWNERS = new Set(["public-api", "coexistence"]);

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "coverage", ".git"]);
const TEST_FILE = /\.(?:test|spec)\.(?:ts|tsx|mts|js|mjs)$/;

// Comments and strings, in the order they start: a `//` inside a string is no comment.
const TOKENS =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g;

// The text without comments, line breaks kept; strings are blanked when `blankStrings` is set.
export function stripComments(text, blankStrings = false) {
  return text.replace(TOKENS, (token) => {
    const breaks = (t) => t.replace(/[^\n]/g, "");
    if (token.startsWith("//")) return "";
    if (token.startsWith("/*")) return breaks(token);
    if (!blankStrings) return token;
    return `${token[0]}${breaks(token.slice(1, -1))}${token.at(-1)}`;
  });
}

export function scanText(text, ownsGlobals = false) {
  const hits = [];
  const code = stripComments(text).split(/\r?\n/);
  const bare = stripComments(text, true).split(/\r?\n/);
  code.forEach((line, i) => {
    const hit = (index, match) =>
      hits.push({ line: i + 1, column: index + 1, match, text: line.trim() });
    for (const pattern of CLIENT) {
      for (const m of line.matchAll(new RegExp(pattern.source, "g"))) hit(m.index, m[0]);
    }
    if (ownsGlobals) return;
    for (const m of (bare[i] ?? "").matchAll(GLOBAL_OBJECT)) hit(m.index, m[0]);
  });
  return hits;
}

function walk(dir, out) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(full, out);
    } else if (CODE_EXTENSIONS.has(extname(name)) && !TEST_FILE.test(name)) {
      out.push(full);
    }
  }
  return out;
}

export function checkClientGlobals(target) {
  const root = resolve(target);
  const files = statSync(root).isDirectory() ? walk(root, []) : [root];
  const violations = [];
  for (const file of files) {
    const rel = relative(root, file);
    const ownsGlobals = GLOBAL_OWNERS.has(rel.split(sep)[0].replace(/\.[^.]+$/, ""));
    for (const hit of scanText(readFileSync(file, "utf8"), ownsGlobals))
      violations.push({ file, ...hit });
  }
  return { scanned: files.length, violations };
}

export function main(argv, log = console.log, error = console.error) {
  if (argv.length === 0) {
    error("[client-globals] usage: check-client-globals.mjs <dir|file>...");
    return 2;
  }
  let failed = 0;
  for (const target of argv) {
    const { scanned, violations } = checkClientGlobals(target);
    for (const v of violations)
      error(`${relative(process.cwd(), v.file)}:${v.line}:${v.column}  "${v.match}"  ${v.text}`);
    failed += violations.length;
    log(
      `[client-globals] ${target}: ${scanned} file(s) scanned, ${violations.length} violation(s).`,
    );
  }
  return failed > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
