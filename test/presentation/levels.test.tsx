// @vitest-environment jsdom
// What the panel, the column and the settings page draw at each interface level with everything on:
// `test/fixtures/levels.json` names each control with the levels it shows at.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { controllingRow, levelFor, panelTargets } from "../../src/presentation/panel/targets";
import { settingsTargets } from "../../src/presentation/pages/targets";
import { type ControlLevel, CONTROLS, type Surface } from "../../src/settings/control-list";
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

async function drawnAt(level: string) {
  const p = await drawPanel({ ...EVERYTHING, ...LEVELS[level] }, OPTIONS);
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

  it("leave no level condition in a screen, only in what the Home and the toast turn off", () => {
    const root = join(import.meta.dirname, "..", "..", "src", "presentation");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" });
    const reading = files
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => /(light|advanced)ModeEnabled/.test(readFileSync(join(root, file), "utf8")));
    expect(reading.sort()).toEqual([
      "home/area.tsx",
      "overlays/overlays.tsx",
      "pages/suggestions.tsx",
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
