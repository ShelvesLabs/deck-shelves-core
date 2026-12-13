// The import rules of `biome.json`, tried on files the tree never holds: the configuration is
// copied into a temporary folder beside them.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const folder = mkdtempSync(join(tmpdir(), "import-rules-"));
// Out of the repository there is no ignore file to read.
const config = JSON.parse(readFileSync(join(repo, "biome.json"), "utf8"));
writeFileSync(join(folder, "biome.json"), JSON.stringify({ ...config, vcs: { enabled: false } }));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

function refused(path, from) {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), `import type { A } from "${from}";\nexport type B = A;\n`);
  try {
    execFileSync(join(repo, "node_modules/.bin/biome"), ["lint", path], {
      cwd: folder,
      stdio: "pipe",
    });
    return false;
  } catch (error) {
    return `${error.stdout}${error.stderr}`.includes("lint/style/noRestrictedImports");
  }
}

describe("import rules", () => {
  it("keep the game criteria behind the providers", () => {
    const from = "@open-gaming-tools/game-criteria";
    const elsewhere = ["src/shelves/sample.ts", "src/presentation/sample.tsx", "src/sample.ts"];
    expect(elsewhere.filter((at) => !refused(at, from))).toEqual([]);
    expect(refused("src/providers/sample.ts", from)).toBe(false);
  }, 30_000);

  it("reach the game criteria by their entry, and their contract fixture only from the tests", () => {
    const deep = [
      "@open-gaming-tools/game-criteria/contract",
      "@open-gaming-tools/game-criteria/dist/index.js",
    ];
    expect(deep.filter((from) => !refused("src/providers/sample.ts", from))).toEqual([]);
    expect(refused("test/sample.ts", "@open-gaming-tools/game-criteria/contract")).toBe(false);
  }, 30_000);
});
