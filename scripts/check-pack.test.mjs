import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BACKEND, packed, packProblems, REFERENCE } from "./check-pack.mjs";

function write(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

describe("check-pack", () => {
  it("finds the backend, every catalog and the reference in the tarball, at the package's version", () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const files = packed(root);
    expect(files).toEqual(
      expect.arrayContaining([
        `${BACKEND}/__init__.py`,
        `${BACKEND}/sanitizer/settings-fields.json`,
        "texts/en-US.json",
        "texts/pt-BR.json",
        `${REFERENCE}/manifest.json`,
        `${REFERENCE}/inputs/library.json`,
      ]),
    );
    expect(packProblems(root, files)).toEqual([]);
    // npm lists the tarball in a child process, which takes seconds on a busy machine.
  }, 60_000);

  it("tells a module left out, a test or compiled file packed, and another version", () => {
    const root = mkdtempSync(join(tmpdir(), "check-pack-"));
    try {
      write(root, "package.json", JSON.stringify({ version: "1.2.0" }));
      write(root, `${BACKEND}/__init__.py`, '__version__ = "1.1.0"\n');
      write(root, `${BACKEND}/store/files.py`, "");
      write(root, "texts/en-US.json", "{}");
      write(root, `${REFERENCE}/manifest.json`, "{}");
      const files = [
        `${BACKEND}/__init__.py`,
        "texts/en-US.json",
        "backend/tests/test_store.py",
        "test/support/library.ts",
        `${BACKEND}/__pycache__/host.cpython-315.pyc`,
      ];
      expect(packProblems(root, files)).toEqual([
        `not packed: ${BACKEND}/store/files.py`,
        `not packed: ${REFERENCE}/manifest.json`,
        "packed: backend/tests/test_store.py",
        "packed: test/support/library.ts",
        `packed: ${BACKEND}/__pycache__/host.cpython-315.pyc`,
        "the backend states 1.1.0, the package 1.2.0",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
