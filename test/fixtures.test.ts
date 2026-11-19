import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "fixtures", "reference");
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [relative(root, p)];
  });
}

describe("reference fixtures", () => {
  it("are the files the reference run wrote, unchanged", () => {
    const listed = Object.keys(manifest.sha256).sort();
    const present = [...files(join(root, "inputs")), ...files(join(root, "results"))].sort();
    expect(present).toEqual(listed);
    for (const path of listed) {
      const digest = createHash("sha256")
        .update(readFileSync(join(root, path)))
        .digest("hex");
      expect(digest, path).toBe(manifest.sha256[path]);
    }
  });
});
