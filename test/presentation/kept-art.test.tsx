// @vitest-environment jsdom
// What the Home leaves in the store's art box as its images load, with the cache the edition opened
// and with the one the core opens.
import { openArt } from "@shelveslabs/data/art";
import { memoryArtPorts } from "@shelveslabs/data/testing";
import { act } from "react";
import { describe, expect, it } from "vitest";
import type { AppArt } from "../../src/ports";
import { byName, drawHome, games } from "../support/rows";

const STORE = "https://images.example.com";
const HEADER = `${STORE}/101/header.jpg`;
const HERO = `${STORE}/101/hero.jpg`;
const OTHER_HERO = `${STORE}/102/hero.jpg`;
const BOX = "data-art-1";

type Platform = ReturnType<typeof memoryArtPorts>;
type Home = Awaited<ReturnType<typeof drawHome>>;
type Answer = "load" | "error" | "none";
/** How an address answers, before and after the library tells a change. */
type Browser = (address: string, changed: boolean) => Answer;

const FORMS = [
  (platform: Platform) => ({ images: openArt({ origins: [STORE], ports: platform }) }),
  (platform: Platform) => ({ artCache: { origins: [STORE], platform } }),
];

const missing = (...parts: string[]): Browser => {
  return (address) => (parts.some((part) => address.startsWith(part)) ? "error" : "load");
};
const headerMissing = missing("/101/header");

function artOf(appId: number, revision: number): AppArt {
  const both = (kind: string) => [
    `/${appId}/${kind}.jpg?${revision}`,
    `${STORE}/${appId}/${kind}.jpg`,
  ];
  return {
    portrait: both("portrait"),
    header: both("header"),
    hero: both("hero"),
    logo: [],
    icon: [],
  };
}

async function answer(img: HTMLImageElement, how: Answer) {
  const size = { value: how === "load" ? 600 : 0, configurable: true };
  Object.defineProperties(img, { naturalWidth: size, naturalHeight: size });
  await act(async () => img.dispatchEvent(new Event(how)));
}

// Answers the images on the page, and the ones that take their place, until none is left.
async function answerAll(h: Home, how: (address: string) => Answer) {
  const answered = new Map<Element, string>();
  const next = () =>
    [...h.container.querySelectorAll("img")].find(
      (img) => answered.get(img) !== img.src && how(img.getAttribute("src") ?? "") !== "none",
    );
  for (let img = next(); img; img = next()) {
    answered.set(img, img.src);
    await answer(img, how(img.getAttribute("src") ?? ""));
    await h.flush(2);
  }
}

// One start: the Home drawn, the library telling a change for the first game, and the box read in
// the end.
async function homeOver(form: (typeof FORMS)[number], platform: Platform, browser: Browser) {
  let changed = false;
  const h = await drawHome(
    { enabled: true, shelves: [byName("a", { heroEnabled: true, highlightFirst: true })] },
    {
      apps: games(3),
      art: async (appId) => artOf(appId, changed ? 1 : 0),
      ports: form(platform),
    },
  );
  await answerAll(h, (address) => browser(address, changed));
  h.start.features?.safeMode.completed();
  await act(async () => h.env.advance(5_000));
  changed = true;
  await act(async () => h.library.change([101]));
  await act(async () => h.env.advance(600));
  await h.flush();
  await answerAll(h, (address) => browser(address, changed));
  const hero = h.container.querySelector(".ds-hero-art--front img")?.getAttribute("src");
  await h.close();
  return { hero, kept: platform.kept(BOX).sort() };
}

const CASES: [name: string, browser: Browser, kept: string[]][] = [
  ["only the header the client has not", headerMissing, [HEADER]],
  [
    "no hero when the client's comes late",
    (address, changed) =>
      address.startsWith("/101/hero") && !changed ? "none" : headerMissing(address, changed),
    [HEADER],
  ],
  [
    "the hero tried while the client's was missing",
    missing("/101/header", "/101/hero.jpg?0"),
    [HEADER, HERO],
  ],
  [
    "the hero a card without a portrait falls back to",
    missing("/101/header", "/102/", `${STORE}/102/portrait`),
    [HEADER, OTHER_HERO],
  ],
];

describe("the store's art the Home keeps", () => {
  it.each(CASES)("is %s, whoever opened the cache", async (_name, browser, kept) => {
    for (const form of FORMS) {
      const platform = memoryArtPorts();
      for (const address of [HEADER, HERO, OTHER_HERO]) platform.serve(address, 1000);
      const first = await homeOver(form, platform, browser);
      expect(first).toEqual({ hero: "/101/hero.jpg?1", kept });
      expect(await homeOver(form, platform, browser)).toEqual(first);
      expect([...platform.downloads].sort()).toEqual(kept);
    }
  });
});
