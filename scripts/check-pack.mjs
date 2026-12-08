// The tarball carries the backend's Python package and every catalog, which each edition copies
// from the installed package, and the reference an edition's tests read, without tests or compiled
// files; and the backend states the package's version, so an edition can tell at start that it
// embeds the core's backend.
//
//   node scripts/check-pack.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const BACKEND = "backend/deck_shelves_backend";
export const REFERENCE = "test/fixtures/reference";

/** The paths `npm pack` puts in the tarball. */
export function packed(root) {
  const out = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: root,
    encoding: "utf8",
  });
  return JSON.parse(out)[0].files.map((file) => file.path);
}

function sources(root, folder) {
  if (!existsSync(join(root, folder))) return [];
  return readdirSync(join(root, folder), { recursive: true })
    .map((path) => `${folder}/${path.split(sep).join("/")}`)
    .filter((path) => /\.(py|json)$/.test(path) && !path.includes("__pycache__"));
}

const stray = (path) =>
  path.includes("__pycache__") ||
  path.endsWith(".pyc") ||
  (path.startsWith("backend/") && !path.startsWith(`${BACKEND}/`)) ||
  (path.startsWith("test/") && !path.startsWith(`${REFERENCE}/`));

/** The version line of the backend's package, or undefined without one. */
export function backendVersion(root) {
  const text = readFileSync(join(root, BACKEND, "__init__.py"), "utf8");
  return /^__version__ = "(.*)"$/m.exec(text)?.[1];
}

/** What is wrong with the tarball `files` lists, given what `npm pack` would put in it. */
export function packProblems(root, files) {
  const inside = new Set(files);
  const wanted = [
    ...sources(root, BACKEND),
    ...sources(root, "texts"),
    ...sources(root, REFERENCE),
  ];
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const stated = backendVersion(root);
  return [
    ...wanted.filter((path) => !inside.has(path)).map((path) => `not packed: ${path}`),
    ...files.filter(stray).map((path) => `packed: ${path}`),
    ...(stated === version ? [] : [`the backend states ${stated}, the package ${version}`]),
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const problems = packProblems(root, packed(root));
  for (const problem of problems) console.error(`[pack] ${problem}`);
  console.log(`[pack] ${problems.length} problem(s).`);
  process.exit(problems.length > 0 ? 1 : 0);
}
