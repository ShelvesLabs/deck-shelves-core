// @vitest-environment jsdom
// The editor at each interface level: `test/fixtures/editor-levels.json` names the rows of a shelf,
// a smart shelf and a saved smart filter with nothing in use, and the lines of one with everything
// in use, each with the levels it shows at.
import { act } from "react";
import { describe, expect, it } from "vitest";
import { type EditorOpening, openEditor } from "../../src/presentation/editor/editor";
import { openFilterDialog } from "../../src/presentation/filters/filter-dialog";
import type { Doc } from "../../src/settings/values";
import expected from "../fixtures/editor-levels.json";
import { text as t } from "../support/editor";
import { fakeLibrary } from "../support/library";
import { LEVELS, LINE } from "../support/levels";
import { games } from "../support/rows";
import { BASE, drawPanel } from "../support/screens";
import { fakeSteamCollections } from "../support/steam-collections";

const ONLINE: Doc = { onlineFeaturesEnabled: true, onlinePrivacyAccepted: true };
const VIEW: EditorOpening = { kind: "shelf", mode: "edit" };

const installed = { match: "all", conditions: [{ filter: "installed" }] };
const plain: Doc = {
  id: "plain",
  title: "Plain",
  enabled: true,
  limit: 20,
  source: { type: "filter", filter: { condition: installed } },
};
const smart: Doc = { id: "smart", title: "Smart", enabled: true, mode: "quick_play", limit: 20 };
const rules = { mode: "any", rules: [{ kind: "timeWindow", start: 18, end: 23 }] };

const LOOK: Doc = {
  highlightAll: true,
  highlightRandom: true,
  heroEnabled: true,
  gameInfoAbove: true,
  hideShelfTitle: true,
  friendsPlayingOverlay: true,
  friendsPlayingOverlayRecent: true,
  enableLogo: true,
  logoPosition: "center",
  logoSize: 120,
  logoTopOffset: 30,
  enableIcon: true,
  iconVerticalAlign: "bottom",
  enableDescription: true,
  descriptionScale: 150,
  descriptionPosition: "right",
  descriptionBelowLogo: true,
  descriptionHeight: 3,
  descriptionLogoGap: 20,
  shelfTitlePosition: "center",
  gameNamePosition: "center",
  playtimePosition: "right",
  fullPageShelf: true,
  highlightedAppIds: [101, 102],
  hiddenAppIds: [103],
  hideNewBadge: true,
  hideCompatIcons: true,
  hideNonSteamBadge: true,
  hideSeeMore: true,
  hideRefreshCard: true,
  dedupeByExactName: true,
  autoPin: rules,
  autoCollapse: rules,
  autoCollapseWhenEmpty: true,
};
const full: Doc = {
  ...LOOK,
  id: "full",
  title: "Full",
  enabled: true,
  limit: 20,
  discountBadgeMode: "price",
  discountBadgeFocusMode: "both",
  sort: ["playtime", "recent"],
  source: {
    type: "composite",
    combine: "intersection",
    sources: [
      { type: "wishlist", sort: "price_low", limit: 9, excludeOwned: true },
      {
        type: "filter",
        filter: { sort: "alphabetical", condition: { ...installed, match: "any" } },
      },
      { type: "builtin", sourceId: "pinned_games", sort: "recent" },
    ],
    postFilter: { match: "all", conditions: [{ filter: "genres", options: { genres: ["RPG"] } }] },
  },
};
const fullSmart: Doc = {
  ...LOOK,
  id: "fullsmart",
  title: "Full smart",
  enabled: true,
  mode: "quick_play",
  limit: 20,
  sort: "manual",
  manualBaseSort: "recent",
  manualOrder: [101],
  compositeModes: ["rediscover"],
  refreshIntervalMinutes: 30,
  smartParams: { maxPlaytimeMinutes: 90 },
  visibleHours: [
    { start: 8, end: 12 },
    { start: 9, end: 17, days: [1] },
  ],
  visibleDaysOfWeek: [1, 2],
  visibility: rules,
};
const saved: Doc = { id: "g", name: "Kept", mode: "quick_play", limit: 20 };

type Case = readonly [shelf: Doc, opening: EditorOpening];
const PLAIN: Readonly<Record<string, Case>> = {
  shelf: [plain, VIEW],
  smart: [smart, { kind: "smart", mode: "edit" }],
  saved: [
    { ...saved, title: "Kept" },
    { kind: "smart", mode: "edit", savedFilter: "g" },
  ],
};
const FULL: Readonly<Record<string, Case>> = {
  shelf: [full, VIEW],
  smart: [fullSmart, { kind: "smart", mode: "edit" }],
};

const library = () =>
  fakeLibrary(
    games(8, (i) => ({ installed: i < 4 })),
    { collections: [], tabs: [{ id: "all", name: "All Games", appIds: [101, 102] }] },
  );

const place = { field: "hideNonSteamBadge", label: "Hide non-Steam badge" };

async function edit([shelf, opening]: Case, level: string, ports: Doc = {}) {
  const list = opening.kind === "smart" ? "smartShelves" : "shelves";
  const p = await drawPanel(
    { ...BASE, ...ONLINE, showcaseSeen: true, [list]: [shelf], ...LEVELS[level] },
    {
      ports: { library: library(), ...ports },
      screens: {
        places: {
          shelfDisplay: () => <span className="sh-row__label">{place.label}</span>,
          shelfMenuDisplay: () => [place],
        },
      },
    },
  );
  await act(async () => openEditor(p.screen(), shelf, opening));
  await act(async () => {
    await p.env.advance(500);
  });
  const tabs = () => Array.from(p.dialog().querySelectorAll<HTMLElement>('[role="tab"]'));
  const body = () => p.dialog().querySelector('[role="tabpanel"]') as HTMLElement;
  return { ...p, tabs, body };
}
type Edited = Awaited<ReturnType<typeof edit>>;

const within = (root: HTMLElement, selector: string) =>
  Array.from(root.querySelectorAll<HTMLElement>(selector));
const textOf = (el: Element) => el.textContent?.trim() ?? "";

// A row, a heading or a button of the tab, but for the lines of what is in use.
const ROWS = ".sh-row__label, .ds-editor-heading, .sh-button-set .sh-btn, .ds-condition-match";
const rowsOf = (root: HTMLElement) =>
  within(root, ROWS)
    .filter((el) => !el.closest(LINE))
    .map(textOf);
const linesOf = (root: HTMLElement) =>
  within(root, LINE).map((line) =>
    [".sh-row__label", ".sh-row__desc"]
      .map((part) => line.querySelector(part)?.textContent)
      .join(" · "),
  );

async function eachTabRuns(p: Edited, run: (name: string) => unknown) {
  for (const name of p.tabs().map(textOf)) {
    const tab = p.tabs().find((one) => textOf(one) === name);
    if (tab) await p.click(tab);
    await run(name);
  }
}

/** What `read` finds on each tab, after the tab's name. */
async function eachTab(p: Edited, read: (root: HTMLElement) => string[]) {
  const found: string[] = [];
  await eachTabRuns(p, (name) => found.push(...read(p.body()).map((row) => `${name} › ${row}`)));
  return found;
}

type Listed = Readonly<Record<string, readonly (readonly string[])[]>>;
const at = (listed: Listed, name: string, level: string) =>
  (listed[name] ?? [])
    .filter(([, levels]) => levels?.split(" ").includes(level))
    .map(([row]) => row);

const VIEWED = ["light", "normal", "advanced"];
const pairs = (cases: Readonly<Record<string, Case>>) =>
  Object.entries(cases).flatMap(([name, c]) => VIEWED.map((level) => [name, level, c] as const));

describe("the editor's rows by interface level", () => {
  it.each(pairs(PLAIN))(
    "are the ones a %s has at %s, with nothing in use",
    async (name, level, c) => {
      const p = await edit(c, level);
      expect(await eachTab(p, rowsOf)).toEqual(at(expected.rows, name, level));
      await p.close();
    },
  );

  it.each(pairs(FULL))("tell what a %s uses above %s, a line each", async (name, level, c) => {
    const p = await edit(c, level);
    expect(await eachTab(p, linesOf)).toEqual(at(expected.lines, name, level));
    await p.close();
  });
});

describe("the Smart tab by interface level", () => {
  const drawnAt = async (shelf: Doc, level: string) => {
    const p = await edit([shelf, { kind: "smart", mode: "edit" }], level);
    const names = p.tabs().map(textOf);
    await p.close();
    return names.includes(t("edit_tab_smart_short"));
  };

  it("goes at Light with nothing in use to tell, and draws with a rule", async () => {
    for (const level of VIEWED) {
      expect(await drawnAt(smart, level)).toBe(level !== "light");
      expect(await drawnAt({ ...smart, visibility: rules }, level)).toBe(true);
    }
  });
});

describe("the Steam collection tab by interface level", () => {
  const drawnAt = async (c: Case, level: string) => {
    const p = await edit(c, level, { steamCollections: fakeSteamCollections().port });
    const names = p.tabs().map(textOf);
    await p.close();
    return names.includes(t("steam_collection_tab"));
  };

  it.each(pairs(PLAIN))("draws for a %s at %s as the list says", async (name, level, c) => {
    expect(await drawnAt(c, level)).toBe(level === "advanced" && name !== "saved");
  });
});

describe("the editor below the level of what the shelf uses", () => {
  it("says which of two filters a line is of", async () => {
    const either = { type: "filter", filter: { condition: { ...installed, match: "any" } } };
    const source = { type: "composite", combine: "union", sources: [either, either] };
    const p = await edit([{ ...plain, source }, VIEW], "light");
    const lines = (await eachTab(p, linesOf)).filter((line) =>
      line.includes(t("filter_group_mode_label")),
    );
    const names = [1, 2].map((n) => `${t("source_filter")} ${n}: ${t("filter_group_mode_label")}`);
    expect(lines).toHaveLength(2);
    expect(lines.map((line, i) => line.includes(names[i] as string))).toEqual([true, true]);
    await p.close();
  });

  it.each(Object.entries(FULL))("saves a %s untouched as it was", async (_name, c) => {
    const stored = async (level: string) => {
      const p = await edit(c, level);
      await p.click(p.button(t("save"), p.dialog()));
      const { shelves, smartShelves } = p.saved();
      await p.close();
      return JSON.stringify([shelves, smartShelves]);
    };
    expect(await stored("light")).toBe(await stored("advanced"));
  });

  it.each(Object.entries(FULL))(
    "takes each line of a %s back in the draft alone",
    async (_name, c) => {
      const p = await edit(c, "light");
      await eachTabRuns(p, () => takeAllBack(p));
      expect(p.written).toHaveLength(0);
      await p.close();
    },
  );

  // From the last up, so the lines under a switch go before it; a tab may go with its last line.
  async function takeAllBack(p: Edited) {
    const lines = () => within(p.body(), LINE);
    for (let i = lines().length - 1; i >= 0; i--) await takeBack(p, lines()[i]);
  }

  async function takeBack(p: Edited, line?: HTMLElement) {
    const back = line?.querySelector<HTMLElement>(".sh-circle-btn");
    if (!line || !back) return;
    await p.click(back);
    // Removing the source of the combined filter asks first.
    if (line.isConnected) await p.click(p.button(t("composite_remove_source"), p.dialog()));
    expect(line.isConnected, textOf(line)).toBe(false);
  }

  it("goes to the level of a line, the control focused and the draft kept", async () => {
    const p = await edit(FULL.shelf as Case, "light");
    await p.type("Changed");
    const visual = p.tabs().find((tab) => textOf(tab) === t("edit_tab_visual"));
    await p.click(visual as HTMLElement);
    const line = within(p.body(), LINE).find((one) => one.dataset.dsInUse === "shelf:logoSize");
    await p.click(line?.querySelector(".sh-focusable") as HTMLElement);
    expect(p.written).toHaveLength(1);
    expect(p.saved()).toMatchObject({ lightModeEnabled: false, advancedModeEnabled: true });
    expect((p.saved().shelves as Doc[])[0]?.title).toBe("Full");
    const target = document.activeElement?.closest<HTMLElement>("[data-ds-target]");
    expect(target?.dataset.dsTarget).toBe("edit:shelf:logoSize");
    expect(p.dialog().querySelector("input")?.value).toBe("Changed");
    expect(within(p.body(), LINE)).toEqual([]);
    await p.close();
  });
});

describe("the choices of the editor by interface level", () => {
  const optionsOf = async (p: Edited, label: string) => {
    const row = within(p.dialog(), ".sh-row__label").find((el) => textOf(el) === label);
    await p.click(row?.closest("[aria-haspopup]") as HTMLElement);
    // The chosen one is drawn with its mark before the name.
    const options = within(document.body, "[role='option']").map((el) =>
      textOf(el).replace(/^✓\s*/, ""),
    );
    await p.click(within(document.body, "[role='option'][aria-selected='true']")[0] as HTMLElement);
    return options;
  };

  it("offers the sources of the level, and the one the shelf has", async () => {
    const sources = async (shelf: Doc, level: string) => {
      const p = await edit([shelf, VIEW], level);
      const options = await optionsOf(p, t("source"));
      await p.close();
      return options;
    };
    const everyday = ["collection", "tab", "filter"].map((type) => t(`source_${type}`));
    expect(await sources(plain, "light")).toEqual(everyday);
    const wished = { ...plain, source: { type: "wishlist" } };
    expect(await sources(wished, "light")).toEqual([...everyday, t("source_wishlist")]);
    expect(await sources(plain, "normal")).toEqual(await sources(plain, "advanced"));
  });

  it("offers a condition the types of the level, and the one it has", async () => {
    const types = async (condition: Doc, level: string) => {
      const source = {
        type: "filter",
        filter: { condition: { match: "all", conditions: [condition] } },
      };
      const p = await edit([{ ...plain, source }, VIEW], level);
      await p.click(p.tabs().find((tab) => textOf(tab) === t("edit_tab_filters")) as HTMLElement);
      await p.click(p.body().querySelector(".sh-collapsible__header") as HTMLElement);
      const options = await optionsOf(p, t("filter_condition_type"));
      await p.close();
      return options;
    };
    const everyday = ["installed", "name_includes", "genres", "store_tag"].map((type) =>
      t(`filter_type_${type}`),
    );
    const first = { filter: "installed" };
    expect((await types(first, "light")).sort()).toEqual([...everyday].sort());
    const byName = { filter: "nameRegex", options: { pattern: "^A" } };
    expect(await types(byName, "light")).toHaveLength(everyday.length + 1);
    const middle = await types(first, "normal");
    expect(middle).toContain(t("filter_type_game_language"));
    const every = await types(first, "advanced");
    expect(every.filter((type) => !middle.includes(type))).toHaveLength(6);
  });
});

describe("a saved filter's dialog", () => {
  it.each([
    ["light", false],
    ["normal", true],
  ])("asks how its conditions join at %s: %s", async (level, asked) => {
    const p = await drawPanel({ ...BASE, ...LEVELS[level] }, { ports: { library: library() } });
    const entry = { id: "f", name: "Kept", condition: installed };
    await act(async () => openFilterDialog(p.screen(), entry));
    await p.flush();
    expect(p.dialog().querySelector(".ds-condition-match") !== null).toBe(asked);
    await p.close();
  });
});
