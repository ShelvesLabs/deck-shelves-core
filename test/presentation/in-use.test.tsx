// @vitest-environment jsdom
// What is in use above the interface level: `test/fixtures/in-use.json` names each line with its
// value and the levels it shows at, over a document with everything on.
import { act } from "react";
import { describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { STOP } from "../../src/presentation/search-field";
import type { Doc } from "../../src/settings/values";
import expected from "../fixtures/in-use.json";
import { type Drawn, EVERYTHING, LEVELS, LINE, OPTIONS, openAll } from "../support/levels";
import { BASE, drawPanel } from "../support/screens";

const t = (key: string) => (english as Record<string, string>)[key] ?? key;

const PLAIN: Doc = { ...BASE, schemaVersion: 3, showcaseSeen: true };

const IN_USE: Doc = {
  ...EVERYTHING,
  profileTriggersEnabled: true,
  shelfHeroBackground: true,
  recentsReplaceSource: true,
  autoCollapseEnabled: true,
  notificationsDisabledAreas: ["shelves", "profiles", "filters", "triggers", "cloudSync", "alerts"],
  contextSearchKeyboardEnabled: false,
  contextSearchOnEnter: true,
  contextSearchLook: "clean",
  sideNavEnabled: true,
  onlineWishlistEnabled: false,
  onlinePriceSortEnabled: false,
  onlineHideOwnedNonSteamCloud: true,
  ownQamTabEnabled: true,
  showcaseStartAfterSeconds: 120,
  showcaseDwellSeconds: 20,
  showcaseRandomize: true,
  showcaseStopOnInteraction: false,
  showcaseCardsPerShelf: 8,
  showcaseCardDwellSeconds: 9,
  screensaverOnlineScreenshotsEnabled: true,
  screensaverLogoSize: 120,
  screensaverLogoPosition: "center",
  globalHighlightAll: true,
  globalHighlightRandom: true,
  globalLogoPosition: "center",
  globalLogoSize: 150,
  globalLogoTopOffset: 30,
  globalIconVerticalAlign: "bottom",
  globalDescriptionPosition: "right",
  globalDescriptionScale: 150,
  globalDescriptionHeight: 3,
  globalDescriptionLogoGap: 20,
  globalLogoBelowShelf: true,
  globalShelfTitlePosition: "center",
  globalGameNamePosition: "center",
  globalPlaytimePosition: "right",
  globalHideNewBadge: true,
  globalHideCompatIcons: true,
  globalHideNonSteamBadge: true,
  discountBadgeMode: "price",
  discountBadgeFocusMode: "both",
  globalHideSeeMore: true,
  globalHideRefreshCard: true,
  globalDedupeByName: true,
  globalHeroEnabled: true,
  globalGameInfoAbove: true,
  globalHideShelfTitle: true,
  globalFriendsPlayingOverlayRecent: true,
  globalFullPageShelf: true,
  alertsEnabled: false,
  alerts: [{ id: "a", name: "On sale", target: { kind: "shelf", id: "installed" } }],
  integrationsEnabled: { recently_played: false },
  buttonBindings: { cardHideRemove: "L4" },
  templateSuggestionsEnabled: true,
  removalSuggestionsEnabled: true,
  devModeEnabled: true,
  verboseLoggingEnabled: true,
};

async function drawn(fields: Doc, ports: Doc = {}) {
  const options = { ...OPTIONS, ports: { ...OPTIONS.ports, ...ports } };
  const p = await drawPanel({ ...PLAIN, ...fields }, options);
  // The question about the account's settings would hold the focus.
  await p.click(p.button(t("account_choice_later")));
  return p;
}

const lines = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>(LINE));
const wordsOf = (line: HTMLElement) =>
  [".sh-row__label", ".sh-row__desc"]
    .map((part) => line.querySelector(part)?.textContent)
    .filter(Boolean)
    .join(" · ");
// An edition's row takes itself back, and its button goes to the level.
const own = (line: HTMLElement) => line.querySelector<HTMLElement>("[role='switch']");
const button = (line: HTMLElement) => line.querySelector<HTMLElement>(".sh-circle-btn");
const wayOf = (line: HTMLElement) =>
  (own(line) ? button(line) : line.querySelector(".sh-focusable")) as HTMLElement;
const backOf = (line: HTMLElement) => own(line) ?? button(line);

const SURFACES = ["panel", "column", "pages"] as const;

type SurfaceName = (typeof SURFACES)[number];

async function* tabsOf(p: Drawn) {
  await p.drawPage("/deck-shelves/settings");
  const tabs = () => Array.from(p.page.querySelectorAll<HTMLElement>('[role="tab"]'));
  for (const name of tabs().map((tab) => tab.textContent)) {
    const tab = tabs().find((one) => one.textContent === name);
    if (tab) await p.click(tab);
    yield p.page;
  }
}

const PARTS: Readonly<Record<SurfaceName, (p: Drawn) => AsyncGenerator<HTMLElement>>> = {
  async *panel(p) {
    yield p.container;
  },
  async *column(p) {
    await p.drawColumn();
    yield p.column;
  },
  pages: tabsOf,
};

/** The surface with its sections open, a tab at a time on the pages. */
async function* partsOf(p: Drawn, surface: SurfaceName) {
  for await (const part of PARTS[surface](p)) {
    await openAll(p, part);
    yield part;
  }
}

/** The ids of the lines a surface draws. */
async function toldOn(p: Drawn, surface: SurfaceName) {
  const ids: (string | undefined)[] = [];
  for await (const part of partsOf(p, surface))
    ids.push(...lines(part).map((line) => line.dataset.dsInUse));
  return ids;
}

const told = (surface: SurfaceName, level: string) =>
  (expected[surface] as string[][])
    .filter(([, levels]) => levels?.split(" ").includes(level))
    .map(([text]) => text);

describe("what is in use above the interface level", () => {
  it.each(["light", "normal", "advanced"])(
    "is told at %s, a line each, in its place",
    async (level) => {
      const p = await drawn({ ...IN_USE, ...LEVELS[level] });
      for (const surface of SURFACES) {
        const found: string[] = [];
        for await (const at of partsOf(p, surface)) found.push(...lines(at).map(wordsOf));
        expect(found, surface).toEqual(told(surface, level));
      }
      await p.close();
    },
  );

  it.each(SURFACES)("is not told in the %s with nothing in use", async (surface) => {
    const p = await drawn(LEVELS.light as Doc);
    for await (const at of partsOf(p, surface)) expect(lines(at)).toEqual([]);
    await p.close();
  });

  it("brings its section and its tab, which are not drawn without it", async () => {
    const p = await drawn(LEVELS.light as Doc);
    await p.drawColumn();
    await p.drawPage("/deck-shelves/settings");
    for (const root of [p.container, p.column])
      expect(root.textContent).not.toContain(t("section_experimental"));
    const tabs = Array.from(p.page.querySelectorAll('[role="tab"]'), (tab) => tab.textContent);
    expect(tabs).toEqual(
      ["shelves", "profiles", "backup", "statistics"].map((key) => t(`settings_card_${key}_title`)),
    );
    await p.close();
  });
});

const changed = (before: Doc, after: Doc) =>
  Object.keys({ ...before, ...after }).filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );

// The fields a line saves when its control saves others along, or keeps another than its id.
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  nativeAreaQuickSettings: ["nativeIntegrationAreas"],
  globalLogoSizeSame: ["globalLogoSize", "globalLogoTopOffset"],
  globalDescriptionSizeSame: [
    "globalDescriptionScale",
    "globalDescriptionHeight",
    "globalDescriptionLogoGap",
  ],
  "tab:integrations": ["integrationsEnabled"],
  "tab:bindings": ["buttonBindings", "keyboardBindings"],
};

const documentOf = (p: Drawn) => (p.start.features?.store.current() ?? {}) as Doc;
const savedFields = (p: Drawn, before: Doc) =>
  changed(before, p.saved())
    .filter((key) => key !== "preferencesUpdatedAt")
    .sort();
const idOf = (line: HTMLElement) => line.dataset.dsInUse as string;

async function takesBack(p: Drawn, at: HTMLElement, id: string) {
  const line = lines(at)
    .reverse()
    .find((one) => idOf(one) === id);
  const back = line && backOf(line);
  if (!back) return;
  const before = documentOf(p);
  const saves = p.written.length;
  back.focus();
  await p.click(back);
  expect([id, p.written.length - saves]).toEqual([id, 1]);
  expect([id, savedFields(p, before)]).toEqual([id, [...(FIELDS[id] ?? [id])].sort()]);
  // The alerts' line also names them, so it stays with its switch turned.
  expect(line.isConnected, id).toBe(id === "alertsEnabled");
  expect(document.activeElement, id).not.toBe(document.body);
}

async function goesUp(p: Drawn, surface: SurfaceName, line: HTMLElement) {
  const before = documentOf(p);
  await p.click(wayOf(line));
  const levels = ["advancedModeEnabled", "lightModeEnabled"];
  expect(levels).toEqual(expect.arrayContaining(savedFields(p, before)));
  const id = idOf(line).replace(/^\w+$/, surface === "pages" ? "pref:$&" : "row:$&");
  expect(document.activeElement?.closest(`[data-ds-target="${id}"]`), id).not.toBeNull();
  await p.start.features?.preferences.setFields({
    lightModeEnabled: true,
    advancedModeEnabled: false,
  });
  await p.flush();
}

describe("a line of what is in use", () => {
  it.each(SURFACES)("takes its own field back in one save, in the %s", async (surface) => {
    const p = await drawn({ ...IN_USE, ...LEVELS.light });
    // From the last up, so the lines under a switch are taken back before it.
    for await (const at of partsOf(p, surface))
      for (const id of lines(at).map(idOf).reverse()) await takesBack(p, at, id);
    await p.close();
  });

  it.each(["globalHideNewBadge", "globalFullPageShelf"])(
    "leaves the focus on the stop ahead of it, as %s",
    async (id) => {
      const p = await drawn({ ...IN_USE, ...LEVELS.light });
      await openAll(p, p.container);
      const line = lines(p.container).find((one) => idOf(one) === id) as HTMLElement;
      const stops = Array.from(p.container.querySelectorAll<HTMLElement>(STOP));
      const ahead = stops[stops.findIndex((stop) => line.contains(stop)) - 1];
      const back = button(line) as HTMLElement;
      back.focus();
      await p.click(back);
      expect(line.isConnected).toBe(false);
      expect(document.activeElement).toBe(ahead);
      await p.close();
    },
  );

  it("leaves the focus in the panel when its section goes with it", async () => {
    const p = await drawn({ ...LEVELS.light, showcaseModeEnabled: true });
    await openAll(p, p.container);
    const back = button(lines(p.container)[0] as HTMLElement) as HTMLElement;
    back.focus();
    await p.click(back);
    expect(p.text()).not.toContain(t("section_experimental"));
    expect(p.container.contains(document.activeElement)).toBe(true);
    await p.close();
  });

  it.each(SURFACES)("goes to the level of its control, focused, in the %s", async (surface) => {
    const p = await drawn({ ...IN_USE, ...LEVELS.light });
    for await (const at of partsOf(p, surface))
      for (const line of lines(at).slice(-1)) await goesUp(p, surface, line);
    await p.close();
  });
});

describe("the rows the panel hides", () => {
  const HIDDEN = {
    qamHiddenToggles: ["hideHomeTabs", "globalHighlightAll"],
    qamHiddenSections: ["online"],
  };

  for (const level of ["light", "normal"])
    it(`are counted in the column at ${level}, and shown again at once`, async () => {
      const p = await drawn({ ...LEVELS[level], ...HIDDEN, globalHighlightAll: true });
      await p.drawColumn();
      expect(p.column.querySelector("[aria-pressed]")).toBeNull();
      const line = lines(p.column).find((one) => one.dataset.dsInUse === "panelEyes");
      const advanced = t("interface_level_advanced");
      const where = t("search_available_in").replace("{{level}}", advanced);
      expect(line && wordsOf(line)).toBe(`${t("in_use_hidden")} · 3 · ${where}`);
      await openAll(p, p.container);
      expect(p.text()).not.toContain(t("highlight_all"));
      await p.click(backOf(line as HTMLElement) as HTMLElement);
      expect(p.saved()).toMatchObject({ qamHiddenToggles: [], qamHiddenSections: [] });
      await openAll(p, p.container);
      expect(p.text()).toContain(t("highlight_all"));
      await p.close();
    });

  it("leave out of the count the section an area of the client's tab keeps", async () => {
    const p = await drawn({
      ...EVERYTHING,
      ...LEVELS.normal,
      qamHiddenToggles: [],
      qamHiddenSections: ["profiles"],
    });
    await p.drawColumn();
    expect(lines(p.column).map((one) => one.dataset.dsInUse)).not.toContain("panelEyes");
    await p.close();
  });

  it("tell nothing of a control the place does not give", async () => {
    const lacking = ["shelfHeroBackground", "recentsReplaceSource", "contextSearchLook"];
    const toldOf = async (ports?: Doc) => {
      const p = await drawn({ ...IN_USE, ...LEVELS.light }, ports);
      const found = [...(await toldOn(p, "panel")), ...(await toldOn(p, "column"))];
      await p.close();
      return lacking.filter((id) => found.includes(id));
    };
    expect(await toldOf()).toEqual(lacking);
    expect(await toldOf({ home: undefined, recents: undefined })).toEqual([]);
  });

  it("tell that the account keeps only the latest copy, and clean only at the level of the switch", async () => {
    const held = new Map<string, string>();
    const roamingStorage = {
      read: async (key: string) => held.get(key),
      write: async (key: string, value: string) => void held.set(key, value),
      remove: async (key: string) => void held.delete(key),
    };
    const fields = { ...LEVELS.light, cloudSyncEnabled: true, cloudSyncKeepLatestOnly: true };
    const p = await drawn(fields, { roamingStorage });
    await p.env.advance(2_000);
    await act(async () => p.screen().facade.accounts.resumeSync());
    await openAll(p, p.container);
    const line = () =>
      lines(p.container).find((l) => l.dataset.dsInUse === "cloudSyncKeepLatestOnly");
    expect(line()).toBeDefined();
    expect(p.text()).not.toContain(t("cloud_sync_clean_now"));
    await p.click(backOf(line() as HTMLElement) as HTMLElement);
    expect(p.saved().cloudSyncKeepLatestOnly).toBe(false);
    expect(line()).toBeUndefined();
    await p.close();
  });
});
