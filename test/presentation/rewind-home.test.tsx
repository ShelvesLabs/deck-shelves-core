// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { QuickAccessPanel } from "../../src/ports";
import type { Edition } from "../../src/rewind/edition";
import { archived, edition } from "../support/editions";
import { byName, drawHome, pressOn } from "../support/rows";
import { settled } from "../support/settle";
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

// The 2026 edition, out on 23 December; an earlier preview of the same year.
const released = edition(2026, {
  period: { from: "2026-01-01", to: "2026-12-23" },
  generatedAt: Date.UTC(2026, 11, 23, 12),
});
const preview = edition(2026, {
  kind: "preview",
  period: { from: "2026-01-01", to: "2026-12-02" },
  generatedAt: Date.UTC(2026, 11, 2, 12),
});
// From the test's start, 15 October, to the release day.
const TO_RELEASE = 69 * DAY;

let open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const o of open) await o.close();
  open = [];
});

// The Home with a Pages port and the Quick Access panel's icon drawn beside it.
async function draw(fields: Doc = onHome()) {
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
  const h = await drawHome(fields, { overlay: true, ports: { pages, quickAccess } });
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
  return Array.from(h.overlayBox.querySelectorAll<HTMLElement>(".ds-sidenav-row"));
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
    expect(document.activeElement?.closest(".ds-rewind-card")).toBeNull();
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

  it("does not show in February or with the seasonal entry off", async () => {
    const { h, box } = await draw();
    await later(h, TO_RELEASE);
    await hold(h, released);
    expect(card(h)).not.toBeNull();
    await later(h, 41 * DAY);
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
