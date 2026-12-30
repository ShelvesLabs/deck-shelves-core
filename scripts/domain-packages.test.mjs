// The domain, everything in `src` outside the presentation, imports packages from a closed list.
// An import of any other package fails with the file and the package.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { stripComments } from "./check-client-globals.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(repo, "src");

const ALLOWED = [
  "@deck-shelves/api",
  "@open-gaming-tools/game-criteria",
  "@santojon/resolver",
  "@shelveslabs/data",
];

// `from "x"` after an import or an export, a bare `import "x"`, `import("x")` and `require("x")`;
// the word as a member's name or as the text of a string is neither.
const IMPORTS =
  /(?<![\w$."'`])(?:(?:import|export)\s[^;"'`]*?\bfrom|import|require)\s*\(?\s*["']([^"'\n]+)["']/g;

// The package of an import: two parts under a scope, else one, whatever path follows.
function packageOf(spec) {
  return spec
    .split("/")
    .slice(0, spec.startsWith("@") ? 2 : 1)
    .join("/");
}

function packagesIn(text) {
  const specs = [...stripComments(text).matchAll(IMPORTS)].map(([, spec]) => spec);
  return [...new Set(specs.filter((spec) => !spec.startsWith(".")).map(packageOf))];
}

const outsideTheList = (text) => packagesIn(text).filter((name) => !ALLOWED.includes(name));

function domainFiles() {
  return readdirSync(src, { recursive: true })
    .map((path) => path.split(sep).join("/"))
    .filter((path) => /\.tsx?$/.test(path) && !path.startsWith("presentation/"));
}

const textOf = (path) => readFileSync(join(src, path), "utf8");

describe("the domain's packages", () => {
  it("come from the closed list in every file", () => {
    const strays = domainFiles().flatMap((path) =>
      outsideTheList(textOf(path)).map((name) => `src/${path} imports ${name}`),
    );
    expect(strays).toEqual([]);
  });

  it("are all still imported, so the list stays what the domain reaches", () => {
    const imported = new Set(domainFiles().flatMap((path) => packagesIn(textOf(path))));
    expect(ALLOWED.filter((name) => !imported.has(name))).toEqual([]);
  });

  it("are found however the import is written, and nowhere else", () => {
    const text = [
      'import { useState } from "react";',
      'import type { Result } from "@santojon/resolver";',
      "export {",
      "  cx,",
      '} from "@shelveslabs/ui/css-text";',
      'import "node:fs";',
      'const later = import("other-package/part");',
      'const older = require("@other/package/part");',
      'import { observeNear } from "./near";',
      '// import { left } from "in-a-comment";',
      'const mode = kind === "import" ? "merge" : handler.import("as-a-member");',
    ].join("\n");
    expect(outsideTheList(text)).toEqual([
      "react",
      "@shelveslabs/ui",
      "node:fs",
      "other-package",
      "@other/package",
    ]);
  });

  it("are all declared by the package, as dependencies or peers", () => {
    const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
    const declared = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies });
    expect(ALLOWED.filter((name) => !declared.includes(name))).toEqual([]);
  });
});
