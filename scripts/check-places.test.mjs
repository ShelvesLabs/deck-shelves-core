import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DIGESTS, scanText } from "./check-places.mjs";

const matches = (text) => scanText(text).map((h) => h.match);

describe("check-places", () => {
  it("flags the hub by name", () => {
    expect(matches("Open it in ShelvesHub")).toEqual(["ShelvesHub"]);
    expect(matches("// the hub edition")).toEqual(["hub"]);
  });

  it("leaves the package scope and other words alone", () => {
    expect(matches('import { ShButton } from "@shelveshub/ui";')).toEqual([]);
    expect(matches("https://github.com/shelveslabs")).toEqual([]);
  });

  it("flags a word whose digest is listed, inside camelCase and snake_case too", () => {
    const word = "banana";
    DIGESTS.add(createHash("sha256").update(word).digest("hex"));
    try {
      expect(matches("const bananaSplit = load_banana();")).toEqual(["banana", "banana"]);
    } finally {
      DIGESTS.delete(createHash("sha256").update(word).digest("hex"));
    }
  });
});
