// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import english from "../../i18n/en-US.json";
import type { Edition } from "../../src/rewind/edition";
import { APP_ID, archived, edition, playedInYear } from "../support/editions";
import type { BackendHandler } from "../support/fakes";
import { CODES, focusProps } from "../support/rows";
import { BASE, drawPanel, type PanelOptions } from "../support/screens";
import { settled } from "../support/settle";
import type { Doc } from "../../src/settings/values";

const t = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, n) =>
    String(values[n] ?? ""),
  );

// A node a toast carries, drawn on its own.
function drawn(node: unknown) {
  const box = document.createElement("div");
  box.innerHTML = renderToStaticMarkup(node as ReactElement);
  return box;
}

const SETTINGS = "/deck-shelves/settings";
const REWIND = "/deck-shelves/rewind";
const DAY = 86_400_000;

type Panel = Awaited<ReturnType<typeof drawPanel>>;

const pictures: Record<string, unknown>[] = [];
const SAVE: Record<string, BackendHandler> = {
  save_picture: (args) => {
    if (!args?.name) return { ok: false };
    pictures.push(args);
    return { ok: true, name: args.name };
  },
};

afterEach(() => {
  // A story left open stays in the body after its panel is gone.
  for (const el of document.querySelectorAll(".ds-rewind-story")) {
    let top: Element = el;
    while (top.parentElement && top.parentElement !== document.body) top = top.parentElement;
    top.remove();
  }
  pictures.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The features the panel started with, which every test here has.
function featuresOf(p: Panel) {
  const found = p.start.features;
  if (!found) throw new Error("the panel started without its features");
  return found;
}

async function held(p: Panel, ...editions: { edition: Edition; seen?: boolean }[]) {
  const { history } = featuresOf(p);
  for (const e of editions)
    await settled(
      p.env,
      history.archive.write(archived(e.edition, { seen: e.seen ?? false })),
      1_000,
    );
}

async function withEditions(fields: Doc = BASE, options: PanelOptions = {}) {
  const p = await drawPanel(fields, { pages: true, ...options });
  // A generation again keeps the readings of the present, the games played in the year among them.
  const played = edition(2026, { now: [playedInYear()] });
  await held(p, { edition: edition(2025), seen: true }, { edition: played });
  return p;
}

// The story is drawn in the last dialog; the archive is the page.
const story = () =>
  document.querySelector<HTMLElement>(".ds-dialog-layer:last-child .ds-rewind-story");
const slides = () => story()?.querySelector<HTMLElement>(".sh-slides") ?? null;
const kicker = () => story()?.querySelector(".ds-rewind-slide__kicker")?.textContent;
const kind = () => story()?.querySelector(".ds-rewind-slide")?.getAttribute("data-rw-kind");
const position = () => story()?.querySelector(".sh-sr-only")?.textContent;

async function key(p: Panel, name: string) {
  const el = slides();
  if (!el) throw new Error("no story");
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
  });
  await p.flush();
}

type Handler = ((event: unknown) => unknown) | undefined;

// The focus prop a controller button reaches on the recap.
function handlerOf(props: ReturnType<typeof focusProps>, button: keyof typeof CODES): Handler {
  const named: Partial<Record<keyof typeof CODES, Handler>> = {
    OK: props.onActivate as Handler,
    CANCEL: props.onCancelButton as Handler,
    SECONDARY: props.onSecondaryButton as Handler,
    OPTIONS: props.onOptionsButton as Handler,
  };
  if (button in named) return named[button];
  return (button.startsWith("DIR_") ? props.onGamepadDirection : props.onButtonDown) as Handler;
}

async function press(p: Panel, button: keyof typeof CODES, el: HTMLElement | null = slides()) {
  const handler = handlerOf(focusProps(el as HTMLElement), button);
  const event = { detail: { button: CODES[button] }, preventDefault() {}, stopPropagation() {} };
  await act(async () => {
    handler?.(event);
  });
  await p.flush();
}

async function openArchive(p: Panel) {
  await p.drawPage(REWIND);
  await p.flush();
}

// Plays the newest edition from its row in the Statistics tab.
async function play(p: Panel, label = "Deck Shelves Rewind 2026") {
  await statistics(p);
  const row = rowNamed(p.page, label);
  const activate = focusProps(row).onActivate as (() => void) | undefined;
  if (activate) await act(async () => activate());
  else await p.click(row);
  await settled(p.env, Promise.resolve(), 100);
  await p.flush();
}

const radio = (label: string) => {
  const found = Array.from(document.querySelectorAll<HTMLElement>('[role="radio"]')).find(
    (el) => el.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no choice "${label}"`);
  return found;
};

async function statistics(p: Panel) {
  await p.drawPage(SETTINGS);
  const tab = Array.from(p.page.querySelectorAll<HTMLElement>('[role="tab"]')).find(
    (el) => el.textContent?.trim() === t("settings_card_statistics_title"),
  );
  if (!tab) throw new Error("no Statistics tab");
  const activate = focusProps(tab).onActivate as (() => void) | undefined;
  if (activate) await act(async () => activate());
  else await p.click(tab);
  await p.flush();
}

// The activation target of a row by its label.
const rowNamed = (root: ParentNode, label: string) => {
  const found = Array.from(root.querySelectorAll(".sh-row__label"))
    .find((el) => el.textContent === label)
    ?.closest<HTMLElement>("button, [role='button'], .sh-row");
  if (!found) throw new Error(`no row "${label}"`);
  return found;
};

const rowLabels = (root: ParentNode) =>
  Array.from(root.querySelectorAll(".sh-row__label"))
    .map((el) => el.textContent ?? "")
    .filter((text) => text.startsWith("Deck Shelves Rewind "));

describe("the recap's entries", () => {
  it("list the editions first in the Statistics tab, newest first, the unseen marked", async () => {
    const p = await withEditions();
    await statistics(p);
    expect(rowLabels(p.page)).toEqual(["Deck Shelves Rewind 2026", "Deck Shelves Rewind 2025"]);
    const rows = Array.from(p.page.querySelectorAll<HTMLElement>(".sh-row"));
    const newest = rows.find((r) => r.textContent?.includes("Deck Shelves Rewind 2026"));
    expect(newest?.textContent).toContain(t("settings_suggestions_new"));
    expect(newest?.textContent).toContain("Jan 1 – Dec 31");
    const description = p.page.textContent ?? "";
    expect(description.indexOf("Deck Shelves Rewind 2025")).toBeLessThan(
      description.indexOf(t("settings_statistics_desc")),
    );
    await p.close();
  });

  it("play the story over the screen by A and open the archive by X", async () => {
    const p = await withEditions(BASE, { focus: true });
    await play(p, "Deck Shelves Rewind 2025");
    expect(kicker()).toBe(t("rewind_ch_universe"));
    expect(kind()).toBe("opener");
    expect(p.opened).not.toContain(REWIND);
    await press(p, "CANCEL");
    expect(story()).toBeNull();
    await act(async () => {
      focusProps(rowNamed(p.page, "Deck Shelves Rewind 2025")).onSecondaryButton?.();
    });
    expect(p.opened.at(-1)).toBe(REWIND);
    await p.close();
  });

  it("play and open the archive at Light too, out of season", async () => {
    const p = await withEditions({ ...BASE, lightModeEnabled: true }, { focus: true });
    expect(rowLabels(p.container)).toEqual([]);
    await play(p);
    expect(story()).not.toBeNull();
    await press(p, "CANCEL");
    expect(rowLabels(p.page)).toEqual(["Deck Shelves Rewind 2026", "Deck Shelves Rewind 2025"]);
    await act(async () => {
      focusProps(rowNamed(p.page, "Deck Shelves Rewind 2025")).onSecondaryButton?.();
    });
    expect(p.opened.at(-1)).toBe(REWIND);
    await p.close();
  });

  it("leave the two switches alone in the tab at Light with no edition held", async () => {
    const p = await drawPanel({ ...BASE, lightModeEnabled: true }, { pages: true });
    await statistics(p);
    const switches = Array.from(p.page.querySelectorAll<HTMLElement>('[role="switch"]'));
    expect(switches.map(p.labelOf)).toEqual([
      t("rewind_seasonal_entry"),
      t("rewind_reduced_motion"),
    ]);
    expect(p.page.querySelectorAll(".sh-row")).toHaveLength(2);
    for (const row of switches) await p.click(row);
    expect(p.saved()).toMatchObject({ rewindSeasonalEntry: false, rewindReducedMotion: true });
    await p.close();
  });

  it("do not play the recap while a game runs", async () => {
    const p = await withEditions(BASE, { readings: { gameRunning: true } });
    await play(p);
    expect(story()).toBeNull();
    expect(p.toasts.at(-1)?.body).toBe(t("rewind_game_running"));
    await p.close();
  });

  it("show the newest in the panel and toast it once, from the release day, with the seasonal entry on", async () => {
    const p = await withEditions();
    expect(rowLabels(p.container)).toEqual([]);
    await p.env.advance(63 * DAY);
    const { rewind } = featuresOf(p);
    await settled(p.env, rewind.regenerate(2026), 1_000);
    await p.flush();
    expect(rowLabels(p.container)).toEqual([]);
    expect(p.toasts.map((x) => x.body)).not.toContain(t("rewind_ready_toast", { year: 2026 }));
    await p.env.advance(DAY);
    await settled(p.env, rewind.regenerate(2026), 1_000);
    await p.flush();
    expect(rowLabels(p.container)).toEqual(["Deck Shelves Rewind 2026"]);
    const told = p.toasts.filter((x) => x.body === t("rewind_ready_toast", { year: 2026 }));
    expect(told).toHaveLength(1);
    expect(told[0]?.kind).toBe("rewind");
    expect(drawn(told[0]?.icon).querySelectorAll("polygon, line")).toHaveLength(3);
    expect(drawn(told[0]?.picture).querySelector("svg.ds-rewind-notice__art")).not.toBeNull();
    await settled(p.env, rewind.regenerate(2026), 1_000);
    await p.flush();
    expect(p.toasts.filter((x) => x.body === told[0]?.body)).toHaveLength(1);
    await act(async () => told[0]?.onActivate?.());
    await settled(p.env, Promise.resolve(), 100);
    await p.flush();
    expect(kicker()).toBe(t("rewind_summary"));
    expect(p.opened).not.toContain(REWIND);
    await p.close();
  });

  it("show nothing in the panel or as a toast with the seasonal entry off or without pages", async () => {
    for (const options of [{}, { pages: false }]) {
      const fields = "pages" in options ? BASE : { ...BASE, rewindSeasonalEntry: false };
      const p = await withEditions(fields, options);
      await p.env.advance(64 * DAY);
      await settled(p.env, featuresOf(p).rewind.regenerate(2026), 1_000);
      await p.flush();
      expect(rowLabels(p.container)).toEqual([]);
      expect(p.toasts.map((x) => x.body)).not.toContain(t("rewind_ready_toast", { year: 2026 }));
      await p.close();
    }
  });
});

describe("the recap's story", () => {
  it("moves through the cards by the controller and closes by B, marking the edition seen", async () => {
    const p = await withEditions(BASE, { focus: true });
    await play(p);
    expect(kicker()).toBe(t("rewind_ch_universe"));
    expect(story()?.textContent).toContain(t("rewind_chapter", { at: 1, total: 4 }));
    await press(p, "DIR_RIGHT");
    expect(story()?.textContent).toContain("1,500");
    await press(p, "DIR_RIGHT");
    expect(kicker()).toBe(t("rewind_ch_year"));
    expect(kind()).toBe("opener");
    await press(p, "BUMPER_RIGHT");
    await press(p, "OK");
    await press(p, "DIR_LEFT");
    expect(position()).toBe("4 of 11");
    await press(p, "CANCEL");
    expect(story()).toBeNull();
    const [entry] = await featuresOf(p).rewind.editions();
    expect(entry?.seen).toBe(true);
    await p.close();
  });

  it("moves by the arrows and the halves of the screen, with no button over the cards, the poster's included", async () => {
    const p = await withEditions();
    await play(p);
    await key(p, "ArrowRight");
    await key(p, "ArrowLeft");
    expect(position()).toBe("1 of 11");
    const stage = story()?.querySelector<HTMLElement>(".sh-slides__stage") as HTMLElement;
    stage.getBoundingClientRect = () => ({ left: 0, width: 1000 }) as DOMRect;
    await act(async () => {
      stage.dispatchEvent(new MouseEvent("click", { clientX: 800, bubbles: true }));
    });
    expect(position()).toBe("2 of 11");
    await act(async () => {
      stage.dispatchEvent(new MouseEvent("click", { clientX: 100, bubbles: true }));
    });
    expect(position()).toBe("1 of 11");
    expect(story()?.querySelector(".sh-slides__actions")).toBeNull();
    for (let i = 0; i < 10; i++) await key(p, "ArrowRight");
    expect(kind()).toBe("summary");
    expect(story()?.textContent).toContain(t("rewind_p_curator"));
    expect(story()?.textContent).toContain("Jan 1 – Dec 31");
    expect(story()?.querySelector(".sh-slides__actions")).toBeNull();
    await p.close();
  });

  it("makes the year's shelf on X from the last card, with the recap's games, then edits it", async () => {
    const p = await withEditions({ ...BASE, unifiedListEnabled: true }, { focus: true });
    await play(p);
    for (let i = 0; i < 10; i++) await press(p, "DIR_RIGHT");
    expect(() => p.button(t("rewind_create_shelf"), story() as HTMLElement)).toThrow();
    const footer = () => focusProps(story() as HTMLElement).onSecondaryActionDescription;
    expect(footer()).toBe(t("rewind_create_shelf"));
    await press(p, "SECONDARY", story());
    const made = (p.saved().shelves as Doc[])[0] as Doc;
    expect(made).toMatchObject({
      kind: "rewind",
      year: 2026,
      title: "Rewind 2026",
      sort: "manual",
      manualOrder: [APP_ID, 777],
      source: {
        type: "filter",
        filter: {
          condition: {
            match: "all",
            conditions: [{ field: "game.appId", operator: "isAnyOf", value: [APP_ID, 777] }],
          },
        },
      },
    });
    expect((p.saved().allShelvesOrder as string[])[0]).toBe(made.id);
    expect(p.toasts.at(-1)).toMatchObject({ body: t("toast_shelf_created") });
    expect(footer()).toBe(t("edit_shelf"));
    await press(p, "SECONDARY", story());
    expect(story()).toBeNull();
    expect(document.body.textContent).toContain(t("editing", { name: "Rewind 2026" }));
    expect((p.saved().shelves as Doc[]).filter((s) => s.title === "Rewind 2026")).toHaveLength(1);
    await p.close();
  });

  it("names no X on the last card while the year has no game, and X does nothing", async () => {
    const p = await drawPanel(BASE, { pages: true, focus: true });
    const lifetime = {
      id: "deck-shelves.now.lifetime",
      status: "now" as const,
      value: [{ entity: String(APP_ID), value: 900, position: 1 }],
      covered: [],
      provenance: "deck-shelves",
    };
    const year = {
      id: "year" as const,
      cards: [{ id: "lifetime", origins: [], metrics: [lifetime] }],
    };
    await held(p, { edition: edition(2026, { chapters: [year] }) });
    await play(p);
    while (kind() !== "summary") await press(p, "DIR_RIGHT");
    expect(focusProps(story() as HTMLElement).onSecondaryActionDescription).toBeUndefined();
    const shelves = p.saved().shelves;
    const toasts = p.toasts.length;
    await press(p, "SECONDARY", story());
    expect(p.saved().shelves).toEqual(shelves);
    expect(p.toasts).toHaveLength(toasts);
    expect(kind()).toBe("summary");
    await p.close();
  });

  it("gives X back, and fills the year's shelf, once the year gains a game", async () => {
    const empty = {
      id: "s_empty",
      title: "My year",
      kind: "rewind",
      year: 2026,
      enabled: true,
      source: {
        type: "filter",
        filter: {
          condition: {
            match: "all",
            conditions: [{ field: "game.appId", operator: "isAnyOf", value: [] }],
          },
        },
      },
      limit: 1,
      sort: "manual",
      manualOrder: [],
    };
    const p = await drawPanel({ ...BASE, shelves: [empty] }, { pages: true, focus: true });
    const lifetime = {
      id: "deck-shelves.now.lifetime",
      status: "now" as const,
      value: [{ entity: String(APP_ID), value: 900, position: 1 }],
      covered: [],
      provenance: "deck-shelves",
    };
    const year = {
      id: "year" as const,
      cards: [{ id: "lifetime", origins: [], metrics: [lifetime] }],
    };
    const footer = () => focusProps(story() as HTMLElement).onSecondaryActionDescription;
    const toSummary = async () => {
      await play(p);
      while (kind() !== "summary") await press(p, "DIR_RIGHT");
    };
    await held(p, { edition: edition(2026, { chapters: [year] }) });
    await toSummary();
    expect(footer()).toBeUndefined();
    await press(p, "CANCEL");
    await held(p, { edition: edition(2026, { chapters: [year], now: [playedInYear()] }) });
    await toSummary();
    expect(footer()).toBe(t("rewind_create_shelf"));
    await press(p, "SECONDARY", story());
    const shelves = p.saved().shelves as Doc[];
    expect(shelves).toHaveLength(1);
    expect(shelves[0]).toMatchObject({
      id: "s_empty",
      title: "My year",
      manualOrder: [10],
      source: { filter: { condition: { conditions: [{ value: [10] }] } } },
    });
    expect(footer()).toBe(t("edit_shelf"));
    await p.close();
  });

  it("fills the year's shelf made with no game on the next X, keeping it", async () => {
    const empty = {
      id: "s_empty",
      title: "My year",
      kind: "rewind",
      year: 2026,
      enabled: true,
      source: {
        type: "filter",
        filter: {
          condition: {
            match: "all",
            conditions: [{ field: "game.appId", operator: "isAnyOf", value: [] }],
          },
        },
      },
      limit: 1,
      sort: "manual",
      manualOrder: [],
    };
    const p = await withEditions({ ...BASE, shelves: [empty] }, { focus: true });
    await play(p);
    for (let i = 0; i < 10; i++) await press(p, "DIR_RIGHT");
    const footer = () => focusProps(story() as HTMLElement).onSecondaryActionDescription;
    expect(footer()).toBe(t("rewind_create_shelf"));
    await press(p, "SECONDARY", story());
    const shelves = p.saved().shelves as Doc[];
    expect(shelves).toHaveLength(1);
    expect(shelves[0]).toMatchObject({
      id: "s_empty",
      title: "My year",
      limit: 2,
      manualOrder: [APP_ID, 777],
      source: { filter: { condition: { conditions: [{ value: [APP_ID, 777] }] } } },
    });
    expect(footer()).toBe(t("edit_shelf"));
    await p.close();
  });

  it("names Y Save on every card and in the archive", async () => {
    const p = await withEditions(BASE, { focus: true, methods: SAVE });
    await play(p);
    const y = () => focusProps(slides() as HTMLElement).onOptionsActionDescription;
    expect(y()).toBe(t("save"));
    await press(p, "DIR_RIGHT");
    expect(y()).toBe(t("save"));
    await press(p, "CANCEL");
    await openArchive(p);
    const item = p.page.querySelector<HTMLElement>(".ds-rewind-archive__item");
    expect(focusProps(item as HTMLElement).onOptionsActionDescription).toBe(t("save"));
    await p.close();
  });

  it("gives X nothing to do before the last card", async () => {
    const p = await withEditions(BASE, { focus: true });
    await play(p);
    expect(focusProps(story() as HTMLElement).onSecondaryActionDescription).toBeUndefined();
    const saved = p.saved().shelves;
    await press(p, "SECONDARY", story());
    expect(p.saved().shelves).toEqual(saved);
    await p.close();
  });

  it("draws a ranking as numbered lines, a game with its art and its share, a few shelves as tiles, and no stop on the card", async () => {
    const p = await withEditions(BASE, { focus: true });
    await play(p);
    for (let i = 0; i < 3; i++) await press(p, "DIR_RIGHT");
    expect(kind()).toBe("launches");
    const lines = Array.from(story()?.querySelectorAll<HTMLElement>(".ds-rewind-rank__line") ?? []);
    const part = (line: HTMLElement, name: string) =>
      line.querySelector(`.ds-rewind-rank__${name}`)?.textContent;
    expect(lines.map((l) => part(l, "place"))).toEqual(["1", "2"]);
    expect(lines.map((l) => part(l, "name"))).toEqual(["Alpha Quest", "My Emulator"]);
    const shares = lines.map((l) =>
      l.querySelector<HTMLElement>(".ds-rewind-rank__bar")?.style.getPropertyValue("--rw-share"),
    );
    expect(shares).toEqual(["100%", "25%"]);
    expect(lines[0]?.querySelector(".sh-art-box")).not.toBeNull();
    const stops = slides()?.querySelectorAll(
      ".sh-slides__stage .sh-focusable, .sh-slides__stage [tabindex]",
    );
    expect(stops).toHaveLength(0);
    for (let i = 0; i < 4; i++) await press(p, "DIR_RIGHT");
    expect(kind()).toBe("shelfUses");
    const shelf = story()?.querySelector<HTMLElement>(".ds-rewind-tiles__tile");
    const tile = (name: string) => shelf?.querySelector(`.ds-rewind-tiles__${name}`)?.textContent;
    expect([tile("place"), tile("value"), tile("name")]).toEqual(["1", "80", "Couch games"]);
    expect(shelf?.querySelector(".sh-art-box")).toBeNull();
    await p.close();
  });

  it("switches a provider's card between this account and every account", async () => {
    const p = await withEditions();
    await play(p);
    for (let i = 0; i < 5; i++) await key(p, "ArrowRight");
    expect(kind()).toBe("ext.play.activeTime.acme");
    expect(story()?.textContent).toContain("10 h");
    await p.click(radio(t("rewind_all_accounts")));
    expect(position()).toBe("6 of 11");
    expect(story()?.textContent).toContain("15 h");
    await p.close();
  });

  it("turns the layout to the next by R2 and to the one before by L2, under one hint for both", async () => {
    const p = await withEditions(BASE, { focus: true });
    await play(p);
    const layout = () => story()?.getAttribute("data-rw-orientation");
    const footer = () => focusProps(story() as HTMLElement).actionDescriptionMap as Doc;
    expect(footer()[CODES.TRIGGER_LEFT]).toBe(t("rewind_switch"));
    expect(footer()[CODES.TRIGGER_RIGHT]).toBe(t("rewind_switch"));
    await press(p, "DIR_RIGHT");
    const seen: (string | null | undefined)[] = [];
    for (const button of [
      "TRIGGER_RIGHT",
      "TRIGGER_RIGHT",
      "TRIGGER_RIGHT",
      "TRIGGER_LEFT",
      "TRIGGER_LEFT",
    ] as const) {
      await press(p, button, story());
      seen.push(layout());
    }
    expect(seen).toEqual(["vertical", "square", "horizontal", "square", "vertical"]);
    expect(position()).toBe("2 of 11");
    expect(footer()[CODES.TRIGGER_LEFT]).toBe(t("rewind_switch"));
    expect(footer()[CODES.TRIGGER_RIGHT]).toBe(t("rewind_switch"));
    await p.close();
  });

  it("goes back by L1 and on by R1, whatever the layout", async () => {
    const p = await withEditions(BASE, { focus: true });
    await play(p);
    await press(p, "TRIGGER_RIGHT", story());
    await press(p, "BUMPER_RIGHT");
    await press(p, "BUMPER_RIGHT");
    expect(position()).toBe("3 of 11");
    await press(p, "BUMPER_LEFT");
    expect(position()).toBe("2 of 11");
    expect(story()?.getAttribute("data-rw-orientation")).toBe("vertical");
    await p.close();
  });

  it("draws every card square once switched there, keeps no layout, and opens wide again", async () => {
    const p = await withEditions(BASE, { focus: true });
    await play(p);
    expect(story()?.getAttribute("data-rw-orientation")).toBe("horizontal");
    await press(p, "TRIGGER_RIGHT", story());
    await press(p, "TRIGGER_RIGHT", story());
    const drawn = new Set<string | null | undefined>();
    for (let i = 0; i < 11; i++) {
      drawn.add(story()?.querySelector(".ds-rewind-slide")?.getAttribute("data-rw-orientation"));
      await press(p, "DIR_RIGHT");
    }
    expect(kind()).toBe("summary");
    expect([...drawn]).toEqual(["square"]);
    expect((featuresOf(p).store.current() as Doc | undefined)?.rewindOrientation).toBeUndefined();
    await press(p, "CANCEL");
    await play(p);
    expect(story()?.getAttribute("data-rw-orientation")).toBe("horizontal");
    await p.close();
  });

  it("opens wide whatever layout the document holds", async () => {
    const p = await withEditions({ ...BASE, rewindOrientation: "vertical" });
    await play(p);
    expect(story()?.getAttribute("data-rw-orientation")).toBe("horizontal");
    await press(p, "CANCEL");
    await openArchive(p);
    expect(p.page.querySelector(".ds-rewind-archive")?.getAttribute("data-rw-orientation")).toBe(
      "horizontal",
    );
    await p.close();
  });

  it("draws nothing moving with reduced motion on", async () => {
    const p = await withEditions({ ...BASE, rewindReducedMotion: true });
    await play(p);
    expect(slides()?.getAttribute("data-sh-motion")).toBe("reduced");
    await p.close();
  });

  it("reads the archive once however many cards it moves through", async () => {
    const p = await withEditions();
    const { rewind } = featuresOf(p);
    const read = vi.spyOn(rewind as NonNullable<typeof rewind>, "read");
    await play(p);
    for (let i = 0; i < 10; i++) await key(p, "ArrowRight");
    expect(kind()).toBe("summary");
    expect(read).toHaveBeenCalledTimes(1);
    await p.close();
  });
});

describe("the recap's archive", () => {
  it("shows the poster first and then every card, each playing the story from itself", async () => {
    const p = await withEditions(BASE, { focus: true });
    await openArchive(p);
    const items = Array.from(p.page.querySelectorAll<HTMLElement>(".ds-rewind-archive__item"));
    expect(items).toHaveLength(11);
    const kinds = items.map((i) =>
      i.querySelector(".ds-rewind-slide")?.getAttribute("data-rw-kind"),
    );
    expect(kinds.slice(0, 3)).toEqual(["summary", "opener", "library"]);
    await press(p, "OK", items[2] as HTMLElement);
    expect(position()).toBe("2 of 11");
    expect(kind()).toBe("library");
    await press(p, "CANCEL");
    const play = Array.from(p.page.querySelectorAll<HTMLElement>("*")).find(
      (el) => el.textContent === t("rewind_play") && focusProps(el).onActivate,
    );
    await act(async () => (focusProps(play as HTMLElement).onActivate as () => void)());
    expect(position()).toBe("1 of 11");
    await p.close();
  });

  it("draws every card wide, tall or square as its layout switch says", async () => {
    const p = await withEditions();
    await openArchive(p);
    const layouts = () =>
      new Set(
        Array.from(p.page.querySelectorAll(".ds-rewind-archive .ds-rewind-slide")).map((el) =>
          el.getAttribute("data-rw-orientation"),
        ),
      );
    expect([...layouts()]).toEqual(["horizontal"]);
    const seen: string[][] = [];
    for (const label of ["rewind_square", "rewind_vertical", "rewind_horizontal"]) {
      await p.click(radio(t(label)));
      seen.push([...layouts()] as string[]);
    }
    expect(seen).toEqual([["square"], ["vertical"], ["horizontal"]]);
    await p.close();
  });

  it("offers the same actions at Light, generating again among them", async () => {
    const p = await withEditions({ ...BASE, lightModeEnabled: true });
    await openArchive(p);
    for (const action of ["rewind_play", "rewind_regenerate", "rewind_remove"])
      expect(p.button(t(action), p.page)).toBeTruthy();
    await p.close();
  });

  it("generates the edition again, shows the original, and removes it after asking", async () => {
    const p = await withEditions();
    const { rewind, history } = featuresOf(p);
    await settled(
      p.env,
      history.archive.write({
        ...archived(edition(2026, { revision: 2 })),
        original: edition(2026),
      }),
      1_000,
    );
    vi.spyOn(rewind, "regenerate").mockResolvedValue(true);
    await openArchive(p);
    await p.click(p.button(t("rewind_regenerate"), p.page));
    expect(rewind.regenerate).toHaveBeenCalledWith(2026);
    expect(p.toasts.at(-1)?.body).toBe(t("rewind_regenerated", { year: 2026 }));
    await p.click(p.button(t("rewind_show_original"), p.page));
    expect(p.button(t("rewind_show_newest"), p.page)).toBeTruthy();
    await p.click(p.button(t("rewind_remove"), p.page));
    expect(p.dialog().textContent).toContain(t("rewind_remove_confirm", { year: 2026 }));
    await p.click(p.button(t("remove"), p.dialog()));
    await settled(p.env, Promise.resolve(), 100);
    await p.flush();
    expect(await rewind.read(2026)).toBeUndefined();
    expect(p.opened.at(-1)).toBe("back");
    await p.close();
  });
});

async function activate(within: ParentNode, text: string) {
  const found = Array.from(within.querySelectorAll<HTMLElement>("*")).find(
    (el) => el.textContent === text && focusProps(el).onActivate,
  );
  await act(async () => focusProps(found as HTMLElement).onActivate?.());
}

// What the picture's canvas is asked to write; the canvas itself draws nothing in the tests.
function drawnOnCanvas(): string[] {
  const drawn: string[] = [];
  const context = new Proxy(
    { fillText: (text: string) => drawn.push(text) } as Record<string, unknown>,
    {
      get: (target, name) => target[name as string] ?? (() => ({ addColorStop() {} })),
      set: () => true,
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  vi.stubGlobal("Path2D", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,UE5H");
  return drawn;
}

describe("the recap's pictures", () => {
  it("are not offered without the backend's method", async () => {
    const p = await withEditions(BASE, { focus: true });
    await play(p);
    expect(focusProps(slides() as HTMLElement).onOptionsButton).toBeUndefined();
    await p.close();
  });

  it("save the card shown by Y, with a preview at its shape and the names hidden on asking", async () => {
    const drawn = drawnOnCanvas();
    const p = await withEditions(BASE, { focus: true, methods: SAVE });
    await play(p);
    for (let i = 0; i < 3; i++) await press(p, "DIR_RIGHT");
    await press(p, "OPTIONS");
    const dialog = p.dialog();
    expect(dialog.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Picture, 16:9");
    expect(drawn).toContain("Alpha Quest");
    drawn.length = 0;
    await act(async () => {
      focusProps(
        Array.from(dialog.querySelectorAll<HTMLElement>('[role="switch"]'))[0] as HTMLElement,
      ).onActivate?.();
    });
    await p.flush();
    expect(drawn).toContain("A Steam game");
    expect(drawn.join("\n")).not.toMatch(/Alpha|Emulator/);
    expect(drawn.join("\n")).not.toContain(String(APP_ID));
    await activate(dialog, t("save"));
    await settled(p.env, Promise.resolve(), 100);
    await p.flush();
    expect(pictures).toEqual([
      { name: "Deck Shelves Rewind 2026 - Launches from your shelves.png", data: "UE5H" },
    ]);
    expect(p.toasts.at(-1)?.body).toBe(
      t("rewind_saved", { name: "Deck Shelves Rewind 2026 - Launches from your shelves.png" }),
    );
    await p.close();
  });

  it("offer 1:1 first for a card drawn square, and each layout's own shape for the others", async () => {
    drawnOnCanvas();
    const p = await withEditions(BASE, { focus: true, methods: SAVE });
    await play(p);
    for (let i = 0; i < 3; i++) await press(p, "DIR_RIGHT");
    const shapes: (string | null | undefined)[] = [];
    for (let i = 0; i < 3; i++) {
      await press(p, "OPTIONS");
      shapes.push(p.dialog().querySelector('[role="img"]')?.getAttribute("aria-label"));
      await activate(p.dialog(), t("cancel"));
      await press(p, "TRIGGER_RIGHT", story());
    }
    expect(shapes).toEqual(["Picture, 16:9", "Picture, 9:16", "Picture, 1:1"]);
    await p.close();
  });
});
