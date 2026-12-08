import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DIGESTS, scanText } from "./check-places.mjs";

const matches = (text) => scanText(text).map((h) => h.match);

describe("check-places", () => {
  it("flags the word hub", () => {
    expect(matches("Open it in the hub")).toEqual(["hub"]);
    expect(matches("// the hub edition")).toEqual(["hub"]);
  });

  it("refuses a package scope that is not on the list", () => {
    expect(matches('import { x } from "@unlisted/pkg";')).toEqual(["@unlisted/"]);
    expect(matches('import { x } from "@santojon/resolver";')).toEqual([]);
  });

  it("leaves the package scope and other words alone", () => {
    expect(matches('import { ShButton } from "@shelveslabs/ui";')).toEqual([]);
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
