import { describe, expect, it } from "vitest";
import type { AppArt } from "../../src/ports";
import { artBook, NO_ART } from "../../src/shelves/art";
import { fakeLibrary } from "../support/library";

const settle = () => new Promise((done) => setTimeout(done, 0));

const art = (tag: string): AppArt => ({ ...NO_ART, hero: [`${tag}/hero`] });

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
});
