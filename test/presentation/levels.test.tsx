// @vitest-environment jsdom
// What the panel, the column and the settings page draw at each interface level with everything on:
// `test/fixtures/levels.json` names each control with the levels it shows at.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import english from "../../i18n/en-US.json";
import { controllingRow, levelFor, panelTargets } from "../../src/presentation/panel/targets";
import { settingsTargets } from "../../src/presentation/pages/targets";
import {
  type Control,
  type ControlLevel,
  CONTROLS,
  type Surface,
} from "../../src/settings/control-list";
import type { PlaceRows } from "../../src/presentation";
import type { Doc } from "../../src/settings/values";
import expected from "../fixtures/levels.json";
import { BASE, drawPanel } from "../support/screens";
import { fakeTabSections } from "../support/tab-sections";

const LEVELS: Readonly<Record<string, Doc>> = {
  light: { lightModeEnabled: true },
  normal: {},
  advanced: { advancedModeEnabled: true },
  developer: { advancedModeEnabled: true, devModeEnabled: true },
  both: { lightModeEnabled: true, advancedModeEnabled: true },
};

// Every switch with rows under it, and one entry of each list.
const EVERYTHING: Doc = {
  ...BASE,
  schemaVersion: 3,
  showcaseSeen: true,
  nativeIntegrationsEnabled: true,
  nativeIntegrationsConsented: ["quick-settings"],
  nativeIntegrationAreas: ["quick-settings"],
  profiles: [{ id: "p", name: "Night", createdAt: "2026-11-01T10:00:00Z", snapshot: {} }],
  hideRecents: true,
  notificationsDisabled: true,
  onlineFeaturesEnabled: true,
  onlinePrivacyAccepted: true,
  onlineHideOwnedGames: true,
  onlineHideOwnedNonSteam: true,
  cloudSyncEnabled: true,
  contextSearchEnabled: true,
  showcaseModeEnabled: true,
  showcasePanCards: true,
  screensaverShelvesEnabled: true,
  screensaverShelvesIncludeScreenshots: true,
  screensaverDescriptionEnabled: true,
  smartShelvesEnabled: true,
  smartSurpriseMe: true,
  globalEnableLogo: true,
  globalLogoSize: 100,
  globalEnableIcon: true,
  globalEnableDescription: true,
  globalDescriptionScale: 100,
  globalDescriptionBelowLogo: true,
  globalFriendsPlayingOverlay: true,
  savedFilters: [{ id: "f", name: "Kept", group: {} }],
  savedSmartFilters: [{ id: "g", name: "Kept too", mode: "quick_play" }],
  debugOverlayEnabled: true,
};

const place = (key: string) => (_facade: unknown, rows: PlaceRows) =>
  rows.row(key, <span className="sh-row__label">{key}</span>);

const OPTIONS = {
  pages: true,
  sidecar: true,
  ports: {
    tabSections: fakeTabSections().port,
    roamingStorage: { read: async () => undefined, write: async () => {} },
    clientSettings: { readIdle: async () => ({}), writeIdle: async () => {} },
  },
  screens: {
    places: {
      experimental: place("ownQamTabEnabled"),
      afterCompatIcons: place("globalHideNonSteamBadge"),
    },
  },
} as const;

type Drawn = Awaited<ReturnType<typeof drawPanel>>;

const CLOSED = [".sh-collapsible__header", ".sh-collapsible__main"]
  .map((part) => `${part}[aria-expanded="false"]`)
  .join();
const TEXTS = ".sh-collapsible__title, .sh-row__label, .ds-note, .ds-page-hint";

async function opened(p: Drawn, root: HTMLElement) {
  while (root.querySelector(CLOSED)) await p.click(root.querySelector(CLOSED) as HTMLElement);
  return Array.from(root.querySelectorAll<HTMLElement>(TEXTS), (el) => {
    const section = el.parentElement?.closest(".sh-collapsible");
    const title = section?.querySelector(".sh-collapsible__title");
    const own = el.textContent ?? "";
    return title && title !== el ? `${title.textContent} › ${own}` : own;
  });
}

async function onPages(p: Drawn) {
  await p.drawPage("/deck-shelves/settings");
  const drawn: string[] = [];
  for (const tab of Array.from(p.page.querySelectorAll<HTMLElement>('[role="tab"]'))) {
    await p.click(tab);
    const name = tab.textContent?.trim();
    drawn.push(...(await opened(p, p.page)).map((text) => `${name} › ${text}`));
  }
  return drawn;
}

async function drawnAt(level: string, fields: Doc = {}) {
  const p = await drawPanel({ ...EVERYTHING, ...LEVELS[level], ...fields }, OPTIONS);
  await p.drawColumn();
  const drawn = {
    panel: await opened(p, p.container),
    column: await opened(p, p.column),
    pages: await onPages(p),
  };
  await p.close();
  return drawn;
}

const listed = (surface: Surface, level: string) =>
  (expected[surface] as [string, string][])
    .filter(([, levels]) => levels.split(" ").includes(level))
    .map(([text]) => text);

describe("the interface levels", () => {
  for (const level of Object.keys(LEVELS))
    it(`draw at ${level} what the list says, on each surface`, async () => {
      const drawn = await drawnAt(level);
      for (const surface of ["panel", "column", "pages"] as const)
        expect(drawn[surface], surface).toEqual(listed(surface, level));
    });
});

describe("the online details turned on", () => {
  const label = (english as Record<string, string>).online_metadata;
  const note = (english as Record<string, string>).online_metadata_desc;
  const section = (english as Record<string, string>).section_online;
  const theirs = (text: string) =>
    text === `${section} › ${label}` || text === `${section} › ${note}`;

  for (const level of Object.keys(LEVELS))
    it(`draw their switch at ${level}, and nothing else more`, async () => {
      const drawn = await drawnAt(level, { onlineMetadataEnabled: true });
      expect(drawn.panel.filter(theirs)).toEqual([`${section} › ${label}`, `${section} › ${note}`]);
      expect(drawn.column.filter(theirs)).toEqual([`${section} › ${label}`]);
      for (const surface of ["panel", "column", "pages"] as const) {
        const others = (texts: string[]) => texts.filter((text) => !theirs(text));
        expect(others(drawn[surface]), surface).toEqual(others(listed(surface, level)));
      }
    });
});

const HOLDERS = /^(section|tab):/;
const declared = { ...CONTROLS };

// Every control but the sections and the tabs that hold them, declared out of reach.
function raiseAll() {
  const raised = CONTROLS as Record<string, Control>;
  for (const [id, control] of Object.entries(declared)) {
    if (HOLDERS.test(id)) continue;
    const surfaces = (["panel", "column", "pages"] as const).filter((s) => control[s]);
    const levels = Object.fromEntries(surfaces.map((s) => [s, "developer"]));
    raised[id] = { ...control, ...levels };
  }
}

describe("a control declared at a higher level", () => {
  afterEach(() => void Object.assign(CONTROLS, declared));

  const t = (key = "") => (english as Record<string, string>)[key] ?? key;
  const titles = [
    "native_integrations_manage",
    "profile_section_title",
    "section_behavior",
    "section_additional_features",
    "section_navigation",
    "section_online",
    "section_experimental",
    "smart_section_header",
    "section_visual_global",
    "saved_filters_section",
    "saved_smart_filters_section",
  ].map(t);

  // What stays goes by its section or its tab: the titles, the shelves, the visual section's note.
  it("leaves every surface that draws it, with its notes", async () => {
    raiseAll();
    const { panel, column, pages } = await drawnAt("advanced");
    expect(column).toEqual(titles);
    const visual = t("section_visual_global");
    expect(panel.filter((text) => !titles.includes(text))).toEqual([
      t("qam_sidecar_toggle"),
      t("shelves_section"),
      `${t("shelves_section")} › Installed`,
      `${visual} › ${t("global_visual_override_hint")}`,
    ]);
    const onTabs = settingsTargets().filter(({ id }) => !HOLDERS.test(id));
    const labels = new Set(onTabs.map(({ label }) => t(label)));
    expect(pages.filter((text) => labels.has(text.split(" › ").at(-1) ?? ""))).toEqual([]);
  });

  it("takes the profiles' empty line with their list", async () => {
    const empty = `${t("profile_section_title")} › ${t("settings_profiles_empty")}`;
    expect((await drawnAt("light", { profiles: [] })).panel).toContain(empty);
    raiseAll();
    expect((await drawnAt("light", { profiles: [] })).panel).not.toContain(empty);
  });
});

const RANK: Readonly<Record<ControlLevel, number>> = {
  light: 0,
  normal: 1,
  "normal-or-advanced": 1,
  advanced: 2,
  developer: 3,
};
const rank = (surface: Surface, id: string) => {
  const level = CONTROLS[id.replace(/^(row|pref):/, "")]?.[surface];
  return level ? RANK[level] : -1;
};

// A screen reads the level by its fields or through `levelOf`.
const LEVEL_READ = /(light|advanced)ModeEnabled|\blevelOf\b/;

describe("the declared controls", () => {
  it("hold every section, tab, group and row the searches find, none lower than what holds it", () => {
    for (const [surface, targets] of [
      ["panel", panelTargets()],
      ["pages", settingsTargets()],
    ] as const)
      for (const { id, path } of targets) {
        expect(rank(surface, id), id).toBeGreaterThanOrEqual(0);
        const above = path.map((holder) => rank(surface, holder));
        expect(Math.max(0, ...above), id).toBeLessThanOrEqual(rank(surface, id));
      }
  });

  it("open a section and a tab from the lowest level among what each holds", () => {
    const heldLevels = (surface: Surface, kind: "section" | "tab", id: string) =>
      Object.entries(CONTROLS)
        .filter(([, control]) => control[surface] && control[kind] === id)
        .map(([held]) => rank(surface, held));
    for (const [surface, kind] of [
      ["panel", "section"],
      ["column", "section"],
      ["pages", "tab"],
    ] as const) {
      const holders = Object.keys(CONTROLS).filter((id) => id.startsWith(`${kind}:`));
      const late = holders.filter((id) => {
        const levels = heldLevels(surface, kind, id.slice(kind.length + 1));
        return levels.length > 0 && Math.min(...levels) !== rank(surface, id);
      });
      expect(late).toEqual([]);
    }
  });

  it("leave no level condition in a screen, only in its row, the Home and the toast", () => {
    const root = join(import.meta.dirname, "..", "..", "src", "presentation");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" });
    const reading = files
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => LEVEL_READ.test(readFileSync(join(root, file), "utf8")));
    expect(reading.sort()).toEqual([
      "home/area.tsx",
      "overlays/overlays.tsx",
      "pages/suggestions.tsx",
      "panel/level.tsx",
      "shelf/hero.tsx",
      "shelf/look.ts",
    ]);
  });

  it("show in the column whatever the panel leaves out", () => {
    const higher = Object.entries(CONTROLS).filter(
      ([id, { panel, column }]) => panel && column && rank("column", id) > rank("panel", id),
    );
    expect(higher).toEqual([]);
  });

  it("lead the search to a level or to a switch the panel draws, never to a row it leaves out", () => {
    for (const level of Object.values(LEVELS)) {
      const doc = { enabled: true, ...level };
      const switches = new Set(panelTargets().map((target) => controllingRow(doc, target)));
      const undrawn = panelTargets().filter(
        (target) => switches.has(target.id) && levelFor(doc, target),
      );
      expect(undrawn.map(({ id }) => id)).toEqual([]);
    }
  });
});
