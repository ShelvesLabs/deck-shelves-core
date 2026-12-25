// The Art cache port: its two forms in the port set, in the kit and in an edition's bindings.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ArtPorts, ArtStore } from "@shelveslabs/data/art";
import type { MemoryArtPorts } from "@shelveslabs/data/testing";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ArtCache, ArtPlatform } from "../src/index";
import { runPortKit } from "../src/port-kit";
import { PORTS, PORTS_VERSION, unavailable } from "../src/port-set";
import type { CoreBindings } from "../src/start";
import { barePlatform, recordingCache } from "./support/art";

const STORE = "https://images.example.com";
const CHECK = "art cache gives origins alone or a whole cache";

describe("the Art cache port", () => {
  it("counts as left out only the members of the form a binding filled", () => {
    const left = (artCache?: object) =>
      unavailable({ artCache }).filter((entry) => entry.startsWith("artCache"));
    expect(left()).toEqual(["artCache"]);
    expect(left({})).toEqual(["artCache.origins", "artCache.platform", "artCache.cache"]);
    expect(left({ origins: [STORE], platform: undefined })).toEqual(["artCache.platform"]);
    expect(left({ origins: [STORE], platform: barePlatform() })).toEqual([]);
    expect(left({ cache: recordingCache([]) })).toEqual([]);
    expect(PORTS.artCache.optional).toEqual(PORTS.artCache.members);
  });

  it("is filled by bindings written with the port's types alone", () => {
    const open: CoreBindings = { artCache: { origins: [STORE], platform: barePlatform() } };
    const none: CoreBindings = { artCache: { origins: [STORE], platform: undefined } };
    const ready: CoreBindings = { artCache: { cache: recordingCache([]) } };
    expect([open, none, ready].flatMap((b) => unavailable(b))).not.toContain("artCache");
    const written = readFileSync(join(import.meta.dirname, "support", "art.ts"), "utf8");
    expect(written).not.toContain("@shelveslabs/data");
  });

  it("takes the data library's store and platform as they are", () => {
    expectTypeOf<ArtStore>().toExtend<ArtCache>();
    expectTypeOf<ArtPorts>().toExtend<ArtPlatform>();
    expectTypeOf<MemoryArtPorts>().toExtend<ArtPlatform>();
    expectTypeOf<ArtPlatform>().toExtend<ArtPorts>();
  });
});

describe("the port kit on the Art cache", () => {
  const checked = async (artCache: object) => {
    const results = await runPortKit({ artCache }, { statedVersion: PORTS_VERSION });
    return results.find((r) => r.check === CHECK);
  };

  it("passes origins with or without a platform, and a cache it never calls", async () => {
    const calls: string[] = [];
    expect(
      await checked({ origins: [STORE, "http://mirror.example"], platform: undefined }),
    ).toEqual({ check: CHECK, ok: true });
    expect((await checked({ origins: [STORE], platform: barePlatform() }))?.ok).toBe(true);
    expect((await checked({ cache: recordingCache(calls) }))?.ok).toBe(true);
    expect(calls).toEqual([]);
    expect(
      (await runPortKit({}, { statedVersion: PORTS_VERSION })).map((r) => r.check),
    ).not.toContain(CHECK);
  });

  it("fails an origin that is more than a scheme and a host", async () => {
    for (const origin of [`${STORE}/covers`, `${STORE}/`, "ftp://images.example.com", "images", 7])
      expect(await checked({ origins: [STORE, origin], platform: undefined })).toMatchObject({
        ok: false,
        detail: "an origin that is not a scheme and a host",
      });
    expect((await checked({}))?.ok).toBe(false);
  });

  it("fails a platform or a cache that lacks a member", async () => {
    const { respond: _, ...platform } = barePlatform();
    expect(await checked({ origins: [STORE], platform })).toMatchObject({
      ok: false,
      detail: "the platform lacks respond",
    });
    const { warm: __, end: ___, ...cache } = recordingCache([]);
    expect(await checked({ cache })).toMatchObject({
      ok: false,
      detail: "the cache lacks warm, end",
    });
    expect((await checked({ cache: undefined }))?.ok).toBe(false);
  });
});
