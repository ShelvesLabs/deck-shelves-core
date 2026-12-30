// The Art cache's platform as a page has it: what it takes of the page, what it leaves out, and
// the cache the core opens over it.
import { memoryArtPorts } from "@shelveslabs/data/testing";
import { describe, expect, it } from "vitest";
import { runPortKit } from "../../src/port-kit";
import { PORTS_VERSION } from "../../src/port-set";
import { storeArt } from "../../src/shelves/art-cache";
import { artPlatform } from "../../src/shelves/art-platform";

const STORE = "https://images.example.com";
const COVER = `${STORE}/covers/1.jpg`;

// A page whose objects are the memory platform's, each telling the page it was called on.
function memoryPage() {
  const memory = memoryArtPorts();
  const calledOn: unknown[] = [];
  type Image = Parameters<typeof memory.respond>[0];
  class Response {
    constructor(image: Image, init: { headers: Record<string, string> }) {
      Object.assign(this, memory.respond(image, init.headers));
    }
  }
  const page = {
    fetch(this: unknown, address: string, init: { credentials: "omit" }) {
      calledOn.push(this);
      return memory.fetch(address, init);
    },
    URL: memory.urls,
    Response,
    caches: memory.boxes,
    setTimeout(this: unknown, call: () => void, milliseconds: number) {
      calledOn.push(this);
      memory.later(call, milliseconds);
      return 1;
    },
  };
  return { memory, page, calledOn };
}

describe("the Art cache's platform as a page has it", () => {
  it("is none on a page without a download, object addresses or responses", () => {
    const { page } = memoryPage();
    expect(artPlatform({})).toBeUndefined();
    expect(artPlatform({ ...page, fetch: undefined })).toBeUndefined();
    expect(artPlatform({ ...page, URL: undefined })).toBeUndefined();
    expect(artPlatform({ ...page, URL: { createObjectURL: () => "" } })).toBeUndefined();
    expect(artPlatform({ ...page, Response: undefined })).toBeUndefined();
  });

  it("leaves out the boxes and the timer a page lacks", () => {
    const { page } = memoryPage();
    const whole = artPlatform(page);
    expect(Object.keys(whole ?? {}).sort()).toEqual(["boxes", "fetch", "later", "respond", "urls"]);
    expect(whole?.boxes).toBe(page.caches);
    const bare = artPlatform({ ...page, caches: undefined, setTimeout: undefined });
    expect(Object.keys(bare ?? {}).sort()).toEqual(["fetch", "respond", "urls"]);
  });

  it("passes the port kit beside the store's origins", async () => {
    const artCache = { origins: [STORE], platform: artPlatform(memoryPage().page) };
    const results = await runPortKit({ artCache }, { statedVersion: PORTS_VERSION });
    expect(results.filter((r) => r.check.startsWith("art cache"))).toEqual([
      { check: "art cache gives origins alone or a whole cache", ok: true },
    ]);
  });

  it("gives the cache the core opens the page's download and boxes", async () => {
    const { memory, page, calledOn } = memoryPage();
    memory.serve(COVER, 1000);
    const clock = { now: () => 0 };
    const { cache } = storeArt({ origins: [STORE], platform: artPlatform(page) }, clock);
    expect(await cache?.ask(COVER)).toMatch(/^blob:/);
    expect(memory.kept("data-art-1")).toEqual([COVER]);
    const again = storeArt({ origins: [STORE], platform: artPlatform(page) }, clock).cache;
    expect(await again?.ask(COVER)).toMatch(/^blob:/);
    expect(memory.downloads).toEqual([COVER]);
    expect(calledOn).toEqual([page]);
  });

  it("frees by the page's timer the address of an image that left memory", async () => {
    const { memory, page, calledOn } = memoryPage();
    const { cache } = storeArt({ origins: [STORE], platform: artPlatform(page) }, { now: () => 0 });
    for (let n = 0; n <= 320; n++) {
      memory.serve(`${STORE}/covers/${n}.jpg`, 10);
      await cache?.ask(`${STORE}/covers/${n}.jpg`);
    }
    expect(memory.live()).toHaveLength(321);
    memory.flush();
    expect(memory.live()).toHaveLength(320);
    expect(calledOn.filter((on) => on === page)).toHaveLength(322);
  });
});
