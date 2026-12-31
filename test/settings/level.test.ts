import { describe, expect, it } from "vitest";
import {
  hiddenRowKeys,
  LEVEL_ROW,
  LEVELS,
  levelFields,
  levelOf,
  levelRowHidden,
  levelShowing,
} from "../../src/settings/level";
import { levelDraws } from "../../src/settings/controls";
import { defaultSettings, migrate, type SettingsDocument } from "../../src/settings/model";
import { preferences } from "../../src/settings/preferences";
import type { Doc } from "../../src/settings/values";

function memoryStore(fields: Doc = {}) {
  let doc = { ...migrate(defaultSettings()), ...fields } as SettingsDocument;
  return {
    doc: () => doc as Doc,
    current: () => doc,
    async save(next: SettingsDocument) {
      doc = next;
      return true;
    },
  };
}

describe("the interface level", () => {
  it("is kept in the two mode fields, and read back from them", () => {
    expect(levelFields("light")).toEqual({ lightModeEnabled: true, advancedModeEnabled: false });
    expect(levelFields("normal")).toEqual({ lightModeEnabled: false, advancedModeEnabled: false });
    expect(levelFields("advanced")).toEqual({ lightModeEnabled: false, advancedModeEnabled: true });
    for (const level of LEVELS) expect(levelOf(levelFields(level))).toBe(level);
    expect(levelOf({})).toBe("normal");
    expect(levelOf({ lightModeEnabled: true })).toBe("light");
    expect(levelOf({ advancedModeEnabled: true })).toBe("advanced");
  });

  it("reads a file with both fields on as Advanced", () => {
    expect(levelOf({ lightModeEnabled: true, advancedModeEnabled: true })).toBe("advanced");
  });

  it("saves only 3.4.2's fields, so a downgrade reads the file", async () => {
    const store = memoryStore({ lightModeEnabled: true, advancedModeEnabled: true });
    const before = Object.keys(store.doc());
    await preferences(store).setFields(levelFields("light"));
    expect(Object.keys(store.doc()).sort()).toEqual(before.sort());
    expect(store.doc()).toMatchObject({ lightModeEnabled: true, advancedModeEnabled: false });
  });

  it("names the level that draws what waits for the modes", () => {
    const notLight = ["lightModeEnabled", false] as const;
    const advanced = ["advancedModeEnabled", true] as const;
    expect(levelShowing([notLight], { lightModeEnabled: true })).toBe("normal");
    expect(levelShowing([notLight, advanced], { lightModeEnabled: true })).toBe("advanced");
    expect(levelShowing([advanced], {})).toBe("advanced");
    const both = { lightModeEnabled: true, advancedModeEnabled: true };
    expect(levelShowing([notLight], both)).toBe("advanced");
  });

  it("hides its row by both mode keys, and shows it while only one is hidden", async () => {
    expect(hiddenRowKeys(["lightModeEnabled"])).not.toContain(LEVEL_ROW);
    expect(hiddenRowKeys(["advancedModeEnabled", "x", "lightModeEnabled"])).toContain(LEVEL_ROW);
    expect(levelRowHidden(["x", "lightModeEnabled"], true)).toEqual([
      "x",
      "lightModeEnabled",
      "advancedModeEnabled",
    ]);
    const store = memoryStore({ qamHiddenToggles: ["hideHomeTabs", "advancedModeEnabled"] });
    const p = preferences(store);
    expect(await p.hideRow(LEVEL_ROW, false)).toBe(false);
    await p.hideRow(LEVEL_ROW, true);
    expect(store.doc().qamHiddenToggles).toEqual([
      "hideHomeTabs",
      "lightModeEnabled",
      "advancedModeEnabled",
    ]);
    expect(await p.hideRow(LEVEL_ROW, true)).toBe(false);
    await p.hideRow(LEVEL_ROW, false);
    expect(store.doc().qamHiddenToggles).toEqual(["hideHomeTabs"]);
  });

  it("moves an earlier file with an Advanced option on to Advanced, once", () => {
    const earlier = (fields: Doc) => migrate({ schemaVersion: 2, ...fields });
    expect(levelOf(earlier({ lightModeEnabled: true }))).toBe("light");
    expect(levelOf(earlier({}))).toBe("normal");
    for (const field of ["ownQamTabEnabled", "showcaseModeEnabled", "screensaverShelvesEnabled"]) {
      expect(earlier({ [field]: true })).toMatchObject({
        lightModeEnabled: false,
        advancedModeEnabled: true,
      });
    }
    expect(levelOf(earlier({ lightModeEnabled: true, onlineMetadataEnabled: true }))).toBe(
      "advanced",
    );
    const already = earlier({ advancedModeEnabled: true, showcaseModeEnabled: true });
    expect(already).toMatchObject({ advancedModeEnabled: true });
    expect(already).not.toHaveProperty("lightModeEnabled");
    const chosen = migrate({ ...earlier({ showcaseModeEnabled: true }), ...levelFields("normal") });
    expect(levelOf(chosen)).toBe("normal");
  });
});

describe("the online section at Light", () => {
  const light = { lightModeEnabled: true, onlineFeaturesEnabled: true, onlineHideOwnedGames: true };
  const own = [
    "cloudSyncEnabled",
    "onlineWishlistEnabled",
    "onlinePriceSortEnabled",
    "onlineHideOwnedGames",
    "onlineHideOwnedNonSteam",
  ];

  it("draws the sync and the online options at every level, in the panel and the column", () => {
    for (const surface of ["panel", "column"] as const)
      expect(own.filter((id) => !levelDraws(light, surface, id))).toEqual([]);
    expect(levelDraws(light, "panel", "onlineMetadataEnabled")).toBe(false);
  });
});
