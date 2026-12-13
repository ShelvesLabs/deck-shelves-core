import { describe, expect, it } from "vitest";
import { decodeShare, encodeShare } from "../../src/sharing/code";
import { readShare } from "../../src/sharing/read";
import type { Doc } from "../../src/settings/values";

const share = (more: Doc = {}) => ({
  deckShelvesShare: 1,
  schemaVersion: 3,
  pluginVersion: "3.5.0",
  items: { shelves: [{ id: "a", title: "A" }] },
  collections: {},
  providers: {},
  leftOut: {},
  ...more,
});

const reason = async (text: string) => {
  const read = await readShare(text, 3);
  return read.ok ? "ok" : read.reason;
};

// A condition nested `levels` groups deep.
const nested = (levels: number): Doc =>
  levels === 0 ? { filter: "installed" } : { match: "all", conditions: [nested(levels - 1)] };

describe("a share code", () => {
  it("starts with DSS1. and inflates to the package, inside the chat's text too", async () => {
    const json = JSON.stringify(share());
    const code = await encodeShare(json);
    expect(code).toMatch(/^DSS1\.[A-Za-z0-9_-]+$/);
    expect(await decodeShare(`Deck Shelves: A\n${code} sent from my phone`)).toBe(json);
    expect(await reason(`look ${code}`)).toBe("ok");
  });

  it("is refused when cut short or not there", async () => {
    const code = await encodeShare(JSON.stringify(share()));
    expect(await reason(code.slice(0, code.length - 12))).toBe("not_share");
    expect(await reason("just some words")).toBe("not_share");
    expect(await reason("{ broken")).toBe("not_share");
  });
});

describe("reading a share", () => {
  it("refuses a later package version or a later schema", async () => {
    expect(await reason(JSON.stringify(share({ deckShelvesShare: 2 })))).toBe("newer");
    expect(await reason(JSON.stringify(share({ schemaVersion: 4 })))).toBe("newer");
  });

  it("refuses a package past 1 MiB, as a file or once inflated", async () => {
    const filler = "x".repeat(2 * 1024 * 1024);
    expect(await reason(JSON.stringify(share({ filler })))).toBe("too_large");
    const big = await encodeShare(JSON.stringify(share({ filler: "y".repeat(3 * 1024 * 1024) })));
    expect(await decodeShare(big)).toBe("too_large");
    expect(await reason(big)).toBe("too_large");
  });

  it("refuses more than 200 items or a condition deeper than 32 groups", async () => {
    const shelves = Array.from({ length: 201 }, (_, i) => ({ id: `s${i}`, title: "S" }));
    expect(await reason(JSON.stringify(share({ items: { shelves } })))).toBe("too_large");
    const deep = { id: "d", name: "D", condition: nested(40) };
    expect(await reason(JSON.stringify(share({ items: { savedFilters: [deep] } })))).toBe(
      "too_large",
    );
    const fine = { id: "d", name: "D", condition: nested(20) };
    expect(await reason(JSON.stringify(share({ items: { savedFilters: [fine] } })))).toBe("ok");
  });
});
