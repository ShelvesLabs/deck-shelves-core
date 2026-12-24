// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { QuickAccessPanel } from "../../src/ports";
import type { Edition } from "../../src/rewind/edition";
import { APP_ID, archived, edition } from "../support/editions";
import { focusAbove } from "../../src/presentation/home/area";
import { byName, drawHome, focusProps, type HomeOptions, pressOn } from "../support/rows";
import { settled } from "../support/settle";
import { yearShelfType } from "../../src/rewind/shelf";
import type { Doc } from "../../src/settings/values";

type Home = Awaited<ReturnType<typeof drawHome>>;

const DAY = 86_400_000;
const READY = "Deck Shelves Rewind 2026 is ready";
// The story plays over the Home, in a dialog; the archive page is not opened.
async function playing(h: Home) {
  await settled(h.env, Promise.resolve(), 100);
  await act(async () => {});
  const shown = document.querySelector(".ds-rewind-story");
  for (const el of document.querySelectorAll(".ds-rewind-story")) {
    let top: Element = el;
    while (top.parentElement && top.parentElement !== document.body) top = top.parentElement;
    top.remove();
  }
  return shown !== null;
}

const onHome = (fields: Doc = {}): Doc => ({
  enabled: true,
  sideNavEnabled: true,
  shelves: [byName("a"), byName("b")],
  ...fields,
});

// The 2026 edition, out on 18 December; an earlier preview of the same year.
const released = edition(2026, {
  period: { from: "2026-01-01", to: "2026-12-18" },
  generatedAt: Date.UTC(2026, 11, 23, 12),
});
const preview = edition(2026, {
  kind: "preview",
  period: { from: "2026-01-01", to: "2026-12-02" },
  generatedAt: Date.UTC(2026, 11, 2, 12),
});
// The client's ranking of all time, which names no game of the year.
const LIFETIME = {
  id: "lifetime",
  origins: ["now" as const],
  metrics: [
    {
      id: "deck-shelves.now.lifetime",
      status: "now" as const,
      value: [{ entity: String(APP_ID), value: 900, position: 1 }],
      covered: [],
      provenance: "deck-shelves",
    },
  ],
};
// From the test's start, 15 October, to the release day.
const TO_RELEASE = 64 * DAY;

let open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const o of open) await o.close();
  open = [];
});

// The Home with a Pages port and the Quick Access panel's icon drawn beside it.
async function draw(fields: Doc = onHome(), options: HomeOptions = {}) {
  const opened: string[] = [];
  const panels: QuickAccessPanel[] = [];
  const pages = { register: () => () => {}, open: (path: string) => opened.push(path), back() {} };
  const quickAccess = {
    panel(panel: QuickAccessPanel) {
      panels.push(panel);
      return () => {};
    },
    subscribeShown: () => () => {},
  };
  const h = await drawHome(fields, { ...options, overlay: true, ports: { pages, quickAccess } });
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(panels[0]?.icon() as ReactNode));
  const icon = {
    async close() {
      await act(async () => root.unmount());
      box.remove();
    },
  };
  open.push(icon, h);
  return { h, opened, box };
}

const features = (h: Home) => {
  const found = h.start.features;
  if (!found) throw new Error("no features");
  return found;
};

// Puts editions in the archive, as a start's generation does, and lets the Home hear it.
async function hold(h: Home, ...editions: Edition[]) {
  const { history, rewind } = features(h);
  for (const e of editions) await settled(h.env, history.archive.write(archived(e)), 1_000);
  await settled(h.env, rewind.check(), 1_000);
  await h.flush();
}

async function later(h: Home, ms: number) {
  await act(async () => {
    await h.env.advance(ms);
  });
  await h.flush();
}

const card = (h: Home) => h.container.querySelector<HTMLElement>(".ds-rewind-card");
const mark = (box: HTMLElement) => box.querySelector(".sh-marked-icon__mark");
const button = (h: Home, label: string) =>
  Array.from(card(h)?.querySelectorAll<HTMLElement>(".sh-btn") ?? []).find(
    (b) => b.textContent === label,
  ) as HTMLElement;

async function openNav(h: Home) {
  const first = h.cards("a")[0] as HTMLElement;
  first.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  await act(async () => pressOn(first, "BUMPER_LEFT"));
  await act(async () => pressOn(first, "BUMPER_LEFT"));
  await h.drawOverlay();
  return Array.from(h.overlayBox.querySelectorAll<HTMLElement>(".sh-nav-item"));
}

async function navLabels(h: Home) {
  const labels = (await openNav(h)).map((row) => row.textContent);
  await h.closeOverlay("back");
  await later(h, 1_000);
  return labels;
}

describe("the recap's card on the Home", () => {
  it("shows from the release day above the first row with the icon's mark and the nav's first row, until dismissed, and again for the year's edition after a preview", async () => {
    const { h, box } = await draw();
    await later(h, 48 * DAY);
    await hold(h, preview);
    expect(card(h)).toBeNull();
    await later(h, TO_RELEASE - 48 * DAY);
    await h.rebuild();
    await h.flush();
    const area = h.container.querySelector(".deck-shelves-root");
    expect(area?.firstElementChild).toBe(card(h));
    expect(card(h)?.textContent).toContain(READY);
    // The shelf with the recap's symbol is its only drawing, over the covers of the year's games.
    expect(card(h)?.querySelectorAll("svg")).toHaveLength(1);
    expect(card(h)?.querySelector("svg")?.classList.contains("ds-rewind-notice__art")).toBe(true);
    expect(card(h)?.querySelectorAll(".ds-rewind-notice__covers > *").length).toBeGreaterThan(0);
    expect(document.activeElement?.closest(".ds-rewind-card")).toBeNull();
    // Its buttons are one row for the controller, between the search and the first shelf.
    const actions = card(h)?.querySelector(".ds-rewind-notice__actions");
    expect(focusProps(actions as Element)["flow-children"]).toBe("row");
    expect(actions?.querySelectorAll(".sh-btn")).toHaveLength(2);
    expect(mark(box)?.getAttribute("title")).toBe(READY);
    expect((await navLabels(h))[0]).toBe("Deck Shelves Rewind 2026");

    await h.press(button(h, "Dismiss"), "OK");
    expect(card(h)).toBeNull();
    expect(mark(box)).toBeNull();
    expect(await navLabels(h)).toEqual(["Recents", "A", "B"]);

    await later(h, DAY);
    await hold(h, released);
    expect(card(h)?.textContent).toContain(READY);
    expect(mark(box)).not.toBeNull();
  });

  it("lies on its plain ground when the edition names no game of its year", async () => {
    const { h } = await draw();
    await later(h, TO_RELEASE);
    await hold(h, { ...released, chapters: [{ id: "year", cards: [LIFETIME] }] });
    expect(card(h)?.textContent).toContain(READY);
    expect(card(h)?.querySelector(".ds-rewind-notice__covers")).toBeNull();
  });

  it("draws no card, icon mark or nav row for an edition with no game", async () => {
    const { h, box } = await draw();
    await later(h, TO_RELEASE);
    await hold(h, { ...released, chapters: [] });
    expect(card(h)).toBeNull();
    expect(mark(box)).toBeNull();
    expect(await navLabels(h)).toEqual(["Recents", "A", "B"]);
  });

  it("does not show after 6 January or with the seasonal entry off", async () => {
    const { h, box } = await draw();
    await later(h, TO_RELEASE);
    await hold(h, released);
    expect(card(h)).not.toBeNull();
    await later(h, 19 * DAY);
    await h.rebuild();
    await h.flush();
    expect(card(h)).not.toBeNull();
    await later(h, DAY);
    await h.rebuild();
    await h.flush();
    expect(card(h)).toBeNull();
    expect(mark(box)).toBeNull();

    const off = await draw(onHome({ rewindSeasonalEntry: false }));
    await later(off.h, TO_RELEASE);
    await hold(off.h, released);
    expect(card(off.h)).toBeNull();
    expect(await navLabels(off.h)).toEqual(["Recents", "A", "B"]);
  });

  it("shows once for last year's edition generated in March, until it is opened", async () => {
    const { h, opened } = await draw();
    await later(h, 145 * DAY);
    const march = edition(2026, { generatedAt: Date.UTC(2027, 2, 9, 12) });
    await hold(h, march);
    expect(card(h)?.textContent).toContain(READY);
    await h.press(button(h, "Open"), "OK");
    expect(await playing(h)).toBe(true);
    expect(opened).toEqual([]);
    expect(card(h)).toBeNull();
    await h.rebuild();
    await hold(h);
    expect(card(h)).toBeNull();
    expect(await features(h).rewind.editions()).toHaveLength(1);
  });

  it("opens the edition from the shelf nav's first row, which goes with the card", async () => {
    const { h, opened } = await draw();
    await later(h, TO_RELEASE);
    await hold(h, released);
    const [lead] = await openNav(h);
    await h.press(lead as HTMLElement, "OK");
    expect(await playing(h)).toBe(true);
    expect(opened).toEqual([]);
    expect(h.overlays.at(-1)?.open).toBe(false);
    expect(card(h)).toBeNull();
  });

  it("stays while a game runs, which keeps the recap shut", async () => {
    const { h, opened } = await draw();
    await later(h, TO_RELEASE);
    await hold(h, released);
    await h.setReadings({ gameRunning: true });
    await h.press(button(h, "Open"), "OK");
    expect(await playing(h)).toBe(false);
    expect(opened).toEqual([]);
    expect(card(h)).not.toBeNull();
  });
});

describe("the recap's card on its year's shelf", () => {
  const END = [{ text: "The end", position: 99 }];
  const ROW = { sort: "random", limit: 1, syntheticCards: END };
  const yearShelf = (fields: Doc = {}) =>
    onHome({
      shelves: [byName("a", ROW), byName("year", { ...ROW, ...yearShelfType(2026) })],
      ...fields,
    });
  const ends = (h: Home, id: string) =>
    Array.from(h.shelfOf(id).querySelectorAll<HTMLElement>("[data-ds-card]")).map((c) =>
      c.getAttribute("data-ds-card"),
    );

  it("comes last, after the games and a decoration, and plays the recap", async () => {
    const { h, opened } = await draw(yearShelf());
    await later(h, TO_RELEASE);
    await hold(h, released);
    expect(ends(h, "year")).toEqual(["game", "decoration", "rewind"]);
    const own = h.shelfOf("year").querySelector<HTMLElement>('[data-ds-card="rewind"]');
    expect(own?.textContent).toBe("Rewind");
    await h.press(own as HTMLElement, "OK");
    expect(await playing(h)).toBe(true);
    expect(opened).toEqual([]);
  });

  it("is no focused card to a plugin", async () => {
    const { h } = await draw(yearShelf());
    await later(h, TO_RELEASE);
    await hold(h, released);
    const focused = () => h.start.activation?.focusedCard.current();
    const focus = (kind: string) =>
      act(async () => {
        const at = h.shelfOf("year").querySelector(`[data-ds-card="${kind}"]`);
        at?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      });
    await focus("game");
    expect(focused()).toMatchObject({ shelfId: "year" });
    await focus("rewind");
    expect(focused()).toBeNull();
  });

  it("goes without Refresh and View more, held or not, which other shelves keep", async () => {
    const { h } = await draw(yearShelf());
    expect(ends(h, "year")).toEqual(["game", "decoration"]);
    await later(h, TO_RELEASE);
    await hold(h, released);
    expect(ends(h, "year")).toEqual(["game", "decoration", "rewind"]);
    expect(ends(h, "a")).toEqual(expect.arrayContaining(["refresh", "more"]));
    expect(ends(h, "a")).not.toContain("rewind");
  });

  it("is only on a shelf of the recap's type, whatever another shelf's title or id", async () => {
    const lookalikes = [
      byName("rewind-2026", { ...ROW, title: "Rewind 2026" }),
      byName("s_rewind", { ...ROW, title: "Rewind 2026", year: 2026 }),
    ];
    const { h } = await draw(onHome({ shelves: lookalikes }));
    await later(h, TO_RELEASE);
    await hold(h, released);
    expect(card(h)).not.toBeNull();
    for (const id of ["rewind-2026", "s_rewind"]) {
      expect(ends(h, id)).not.toContain("rewind");
      expect(ends(h, id)).toContain("refresh");
    }
  });

  it("is not drawn while the archive has no edition of that year", async () => {
    const { h } = await draw(yearShelf());
    await hold(h, edition(2025));
    expect(ends(h, "year")).not.toContain("rewind");
    await hold(h, released);
    expect(ends(h, "year")).toContain("rewind");
  });

  it("takes the place of the Home's card, the icon's mark and the nav's first row", async () => {
    const { h, box } = await draw(yearShelf());
    await later(h, TO_RELEASE);
    await hold(h, released);
    expect(card(h)).toBeNull();
    expect(mark(box)).toBeNull();
    expect(await navLabels(h)).toEqual(["Recents", "A", "YEAR"]);
  });
});

describe("the recap's card drawn at the top of the Home", () => {
  it("goes above the recents in the place's block, and leaves with the Home", async () => {
    const { h } = await draw(onHome(), { top: true });
    await later(h, TO_RELEASE);
    await hold(h, released);
    expect(h.topBox.querySelector("[data-ds-top] .ds-rewind-card")?.textContent).toContain(READY);
    expect(card(h)).toBeNull();
    expect(h.tops[0]?.ready).toBe(true);

    await act(async () => h.start.teardown());
    expect(h.tops[0]?.removed).toBe(true);
  });

  it("does not count the block as the recents row the focus is on", () => {
    const list = document.body.appendChild(document.createElement("div"));
    list.style.overflowY = "auto";
    list.innerHTML = [
      '<div data-ds-top=""><button id="top"></button></div>',
      '<button id="recents"></button><div id="area"></div>',
    ].join("");
    const area = list.querySelector<HTMLElement>("#area") ?? undefined;
    list.querySelector<HTMLElement>("#top")?.focus();
    expect(focusAbove(area)).toBe(false);
    list.querySelector<HTMLElement>("#recents")?.focus();
    expect(focusAbove(area)).toBe(true);
    list.remove();
  });
});
