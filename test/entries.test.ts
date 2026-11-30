// The core's entries stay apart: the domain and the integrations load no UI library, React or
// place, and nothing in the source imports one outside the presentation folder.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");
const UI = /from\s+["'](react|react-dom|@shelveshub\/ui)(\/[^"']*)?["']/;
const IMPORTS = /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/g;

// Every module an entry reaches, and every outside package it names.
function reached(entry: string): { files: string[]; packages: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (files.has(file)) return;
    files.add(file);
    for (const [, spec] of readFileSync(file, "utf8").matchAll(IMPORTS)) {
      if (!spec?.startsWith(".")) {
        if (spec) packages.add(spec);
        continue;
      }
      const base = resolve(dirname(file), spec);
      const found = [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((f) =>
        existsSync(f),
      );
      if (found) visit(found);
    }
  };
  visit(join(SRC, entry));
  return { files: [...files].map((f) => relative(SRC, f)), packages: [...packages] };
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("the core's entries", () => {
  it("import no UI library outside a presentation folder", () => {
    const drawing = files(SRC)
      .filter((f) => !relative(SRC, f).startsWith("presentation"))
      .filter((f) => UI.test(readFileSync(f, "utf8")))
      .map((f) => relative(SRC, f));
    expect(drawing).toEqual([]);
  });

  it("keep React and the UI library out of everything the domain and the integrations reach", () => {
    for (const entry of ["index.ts", "integrations.ts"]) {
      const { files, packages } = reached(entry);
      expect(
        files.filter((f) => f.startsWith("presentation")),
        entry,
      ).toEqual([]);
      expect(
        packages.filter((p) => /^(react|react-dom|@shelveshub\/ui)(\/|$)/.test(p)),
        entry,
      ).toEqual([]);
    }
    const presentation = reached("presentation/index.ts");
    expect(presentation.files).toContain("start.ts");
    expect(presentation.packages).toContain("@shelveshub/ui");
  });

  it("export the domain, the integrations and the presentation by their own paths", () => {
    const pkg = JSON.parse(readFileSync(join(SRC, "..", "package.json"), "utf8"));
    expect(Object.keys(pkg.exports)).toEqual([
      ".",
      "./integrations",
      "./presentation",
      "./texts/*",
      "./package.json",
    ]);
  });
});
