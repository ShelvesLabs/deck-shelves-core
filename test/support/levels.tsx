// What each interface level draws, read from the panel, the column and the settings page.
import { ShToggleRow } from "@shelveslabs/ui";
import type { PlaceRows, Presentation } from "../../src/presentation";
import type { Doc } from "../../src/settings/values";
import { BASE, drawPanel } from "./screens";
import { fakeTabSections } from "./tab-sections";

export const LEVELS: Readonly<Record<string, Doc>> = {
  light: { lightModeEnabled: true },
  normal: {},
  advanced: { advancedModeEnabled: true },
  developer: { advancedModeEnabled: true, devModeEnabled: true },
  both: { lightModeEnabled: true, advancedModeEnabled: true },
};

/** Every switch with rows under it, and one entry of each list. */
export const EVERYTHING: Doc = {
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

const place = (key: string) => (facade: Presentation, rows: PlaceRows) => {
  const on = (facade.document.current() as Doc | undefined)?.[key] === true;
  const set = (value: boolean) => void facade.preferences.set(key, value);
  return rows.row(key, <ShToggleRow label={key} checked={on} onChange={set} />);
};

export const OPTIONS = {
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

export type Drawn = Awaited<ReturnType<typeof drawPanel>>;

const CLOSED = [".sh-collapsible__header", ".sh-collapsible__main"]
  .map((part) => `${part}[aria-expanded="false"]`)
  .join();
export const LINE = "[data-ds-in-use]";
const ROW = ".sh-row__label, .ds-note, .ds-page-hint";
const TEXTS = ".sh-collapsible__title, .sh-row__label, .ds-note, .ds-page-hint";

export async function openAll(p: Drawn, root: HTMLElement) {
  while (root.querySelector(CLOSED)) await p.click(root.querySelector(CLOSED) as HTMLElement);
}

// The title of a section that draws for its lines alone.
function holdsLinesAlone(title: HTMLElement): boolean {
  if (!title.matches(".sh-collapsible__title")) return false;
  const held = Array.from(title.closest(".sh-collapsible")?.querySelectorAll(ROW) ?? []);
  return held.length > 0 && held.every((row) => row.closest(LINE));
}

/** Opens every section and lists the texts drawn, but for the lines of what is in use. */
export async function opened(p: Drawn, root: HTMLElement) {
  await openAll(p, root);
  return Array.from(root.querySelectorAll<HTMLElement>(TEXTS))
    .filter((el) => !el.closest(LINE) && !holdsLinesAlone(el))
    .map((el) => {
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

export async function drawnAt(level: string, fields: Doc = {}) {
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
