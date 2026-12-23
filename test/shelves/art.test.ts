import type { ArtStore } from "@shelveslabs/data/art";
import { describe, expect, it } from "vitest";
import type { AppArt } from "../../src/ports";
import { artBook, NO_ART } from "../../src/shelves/art";
import { recordingLog } from "../support/fakes";
import { fakeLibrary } from "../support/library";

const settle = () => new Promise((done) => setTimeout(done, 0));

const art = (tag: string): AppArt => ({ ...NO_ART, hero: [`${tag}/hero`] });

// A device copy holding one image, answering every ask with a copy.
function keptImages(kept: string[]): ArtStore {
  const ok = { ok: true as const, value: 0 };
  return {
    name: "test",
    peek: (address) => (address.endsWith("held.jpg") ? "blob:held" : undefined),
    ask: async () => "blob:asked",
    keep: (address) => void kept.push(address),
    warm: async () => 0,
    expire: async () => ok,
    clear: async () => ({ ok: true, value: undefined }),
    measure: async () => ({ ok: true, value: { held: 0, heldBytes: 0, kept: 0, keptBytes: 0 } }),
    end: () => {},
  };
}

// A Library whose art answers in the order the test releases it.
function slowLibrary(fails = false) {
  const library = fakeLibrary([]);
  const waiting: ((art: AppArt) => void)[] = [];
  let listeners = 0;
  const subscribe = library.subscribe.bind(library);
  Object.assign(library, {
    art: () =>
      fails
        ? Promise.reject(new Error("no art"))
        : new Promise<AppArt>((done) => waiting.push(done)),
    subscribe(listener: Parameters<typeof subscribe>[0]) {
      listeners += 1;
      const stop = subscribe(listener);
      return () => {
        listeners -= 1;
        stop();
      };
    },
  });
  return { library, waiting, listeners: () => listeners };
}

const withArt = () => Object.assign(fakeLibrary([]), { art: async () => NO_ART });

describe("the art book", () => {
  it("asks once per app, listening to the Library only from the first ask", async () => {
    const slow = slowLibrary();
    const book = artBook(slow.library);
    expect(slow.listeners()).toBe(0);
    const first = book.ask(7);
    expect(book.ask(7)).toBe(first);
    expect(slow.listeners()).toBe(1);
    expect(book.known(7)).toBeUndefined();
    slow.waiting[0]?.(art("a"));
    await settle();
    expect(book.known(7)).toEqual(art("a"));
  });

  it("asks again after a change, keeps the held art until the new one comes, and tells", async () => {
    const slow = slowLibrary();
    const book = artBook(slow.library);
    let told = 0;
    book.subscribe(() => told++);
    const first = book.ask(7);
    slow.waiting[0]?.(art("a"));
    await settle();
    slow.library.change([7]);
    expect(told).toBe(1);
    const second = book.ask(7);
    expect(second).not.toBe(first);
    expect(book.known(7)).toEqual(art("a"));
    slow.waiting[1]?.(art("b"));
    await settle();
    expect(book.known(7)).toEqual(art("b"));
  });

  it("drops an answer a newer ask replaced", async () => {
    const slow = slowLibrary();
    const book = artBook(slow.library);
    book.ask(7);
    slow.library.change([7]);
    book.ask(7);
    slow.waiting[1]?.(art("new"));
    await settle();
    slow.waiting[0]?.(art("old"));
    await settle();
    expect(book.known(7)).toEqual(art("new"));
  });

  it("answers no art for a failure, nothing without the member, and nothing after the end", async () => {
    const failing = artBook(slowLibrary(true).library);
    expect(await failing.ask(7)).toEqual(NO_ART);
    expect(artBook(fakeLibrary([])).ask(7)).toBeUndefined();
    expect(artBook(undefined).ask(7)).toBeUndefined();

    const slow = slowLibrary();
    const book = artBook(slow.library);
    book.ask(7);
    book.end();
    expect(slow.listeners()).toBe(0);
    slow.waiting[0]?.(art("late"));
    await settle();
    expect(book.known(7)).toBeUndefined();
    expect(book.ask(8)).toBeUndefined();
  });

  it("leaves out an address that did not load until the end, and tells an app that ran out", () => {
    const log = recordingLog();
    const book = artBook(fakeLibrary([]), { log });
    book.missed("a/portrait.png");
    expect(book.untried(["a/portrait.png", "a/hero.jpg"])).toEqual(["a/hero.jpg"]);
    book.ranOut(7);
    expect(log.entries).toEqual([
      { level: "debug", message: "art: no address of the app loaded", fields: { appId: 7 } },
    ]);
    book.end();
    expect(book.untried(["a/portrait.png"])).toEqual(["a/portrait.png"]);
  });

  it("starts an app's kind at the address that last loaded, while it is still offered", () => {
    const book = artBook(fakeLibrary([]));
    book.loaded(7, "portrait", "b");
    expect(book.untried(["a", "b", "c"], 7, "portrait")).toEqual(["b", "a", "c"]);
    expect(book.untried(["a", "b", "c"], 7, "hero")).toEqual(["a", "b", "c"]);
    expect(book.untried(["a?2", "b?2"], 7, "portrait")).toEqual(["a?2", "b?2"]);
  });

  it("starts from the first address again once the app's art changed", () => {
    const library = withArt();
    const book = artBook(library);
    book.ask(7);
    book.loaded(7, "portrait", "b");
    book.loaded(8, "portrait", "b");
    library.change([7]);
    expect(book.untried(["own", "b"], 7, "portrait")).toEqual(["own", "b"]);
    expect(book.untried(["own", "b"], 8, "portrait")).toEqual(["b", "own"]);
    library.change();
    expect(book.untried(["own", "b"], 8, "portrait")).toEqual(["b", "own"]);
    library.change([]);
    expect(book.untried(["own", "b"], 8, "portrait")).toEqual(["own", "b"]);
  });

  it("drops only the named apps' answers, and every one when the change names none", async () => {
    const library = withArt();
    const book = artBook(library);
    const seven = book.ask(7);
    const eight = book.ask(8);
    library.change([7]);
    expect(book.ask(7)).not.toBe(seven);
    expect(book.ask(8)).toBe(eight);
    library.change();
    expect(book.ask(8)).not.toBe(eight);
  });

  it("tries the store's misses again after a renewal of every app or once the network is back", () => {
    const library = withArt();
    let networkUp = false;
    const heard = new Set<() => void>();
    const device = {
      read: () => ({ networkUp }),
      subscribe: (listener: () => void) => {
        heard.add(listener);
        return () => heard.delete(listener);
      },
    };
    const book = artBook(library, { device });
    book.ask(7);
    const both = ["/customimages/7p.png", "https://cdn.example/7/library.jpg"];
    for (const address of both) book.missed(address);
    library.change([7]);
    expect(book.untried(both)).toEqual([]);
    library.change([]);
    expect(book.untried(both)).toEqual([both[1]]);
    book.missed(both[1] as string);
    networkUp = true;
    for (const listener of [...heard]) listener();
    expect(book.untried(both)).toEqual([both[1]]);
    book.end();
    expect(heard.size).toBe(0);
  });

  it("keeps the newest 2000 misses", () => {
    const book = artBook(fakeLibrary([]));
    for (let i = 0; i <= 2000; i++) book.missed(`own:${i}`);
    expect(book.untried(["own:0", "own:1", "own:2000"])).toEqual(["own:0"]);
  });

  it("draws the store's art from the device's copy when one is at hand, and keeps what loaded", async () => {
    const kept: string[] = [];
    const images = keptImages(kept);
    const book = artBook(withArt(), { images });
    expect(book.drawn("https://cdn.example/7/held.jpg")).toBe("blob:held");
    expect(book.drawn("https://cdn.example/7/other.jpg")).toBe("https://cdn.example/7/other.jpg");
    expect(book.drawn("/customimages/held.jpg")).toBe("/customimages/held.jpg");
    expect(await book.ready("https://cdn.example/7/other.jpg")).toBe("blob:asked");
    expect(await book.ready("/customimages/7p.png")).toBe("/customimages/7p.png");
    book.loaded(7, "portrait", "/customimages/7p.png");
    book.loaded(7, "hero", "https://cdn.example/7/hero.jpg");
    expect(kept).toEqual(["https://cdn.example/7/hero.jpg"]);
  });

  it("draws every address as it is without the device's copy", async () => {
    const book = artBook(withArt());
    expect(book.drawn("https://cdn.example/7/held.jpg")).toBe("https://cdn.example/7/held.jpg");
    expect(await book.ready("https://cdn.example/7/held.jpg")).toBe(
      "https://cdn.example/7/held.jpg",
    );
  });
});
