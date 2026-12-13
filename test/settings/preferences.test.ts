import { describe, expect, it } from "vitest";
import {
  CATEGORIES,
  defaultSettings,
  migrate,
  type SettingsDocument,
} from "../../src/settings/model";
import { NOTIFICATION_AREAS, preferences } from "../../src/settings/preferences";
import { shelfCommands } from "../../src/shelves/commands";
import { savedFilters } from "../../src/shelves/saved-filters";
import { startCore } from "../../src/start";
import { fakeHost } from "../support/host";
import { kit, started } from "../support/kit";
import { settled } from "../support/settle";
import type { Doc } from "../../src/settings/values";

function memoryStore(fields: Doc = {}) {
  let doc = { ...migrate(defaultSettings()), ...fields } as SettingsDocument;
  const saves: Doc[] = [];
  return {
    saves,
    doc: () => doc as Doc,
    current: () => doc,
    async save(next: SettingsDocument) {
      doc = next;
      saves.push(next);
      return true;
    },
  };
}

const visible = { id: "a", title: "A", enabled: true };

describe("a preference", () => {
  it("saves a flag, a number kept in its range and rounded, and a listed value", async () => {
    const store = memoryStore();
    const set = preferences(store).set;
    expect(await set("hideHomeTabs", true)).toBe(true);
    expect(await set("showcaseDwellSeconds", 500.4)).toBe(true);
    expect(store.doc().showcaseDwellSeconds).toBe(120);
    expect(await set("showcaseStartAfterSeconds", 2)).toBe(true);
    expect(store.doc().showcaseStartAfterSeconds).toBe(15);
    expect(await set("screensaverLogoPosition", "center")).toBe(true);
    expect(store.saves).toHaveLength(4);
  });

  it("saves nothing for the value shown, a value the table refuses or an unknown field", async () => {
    const store = memoryStore({ hideHomeTabs: true });
    const set = preferences(store).set;
    expect(await set("hideHomeTabs", true)).toBe(false);
    expect(await set("screensaverLogoPosition", "top")).toBe(false);
    expect(await set("hideHomeTabs", "yes")).toBe(false);
    expect(await set("noSuchField", true)).toBe(false);
    expect(store.saves).toHaveLength(0);
  });

  it("hands a per-shelf choice back to the shelves with nothing", async () => {
    const store = memoryStore({ globalLogoPosition: "left" });
    expect(await preferences(store).set("globalLogoPosition", null)).toBe(true);
    expect(store.doc().globalLogoPosition).toBeNull();
    expect(await preferences(store).set("screensaverLogoPosition", null)).toBe(false);
  });

  it("refuses to hide the recents while no shelf is enabled and shown", async () => {
    const store = memoryStore({
      shelves: [
        { ...visible, hidden: true },
        { id: "b", title: "B" },
      ],
    });
    expect(await preferences(store).set("hideRecents", true)).toBe(false);
    const shown = memoryStore({ shelves: [visible] });
    expect(await preferences(shown).set("hideRecents", true)).toBe(true);
  });

  it("silences every area when the notifications go off with none chosen", async () => {
    const store = memoryStore();
    await preferences(store).set("notificationsDisabled", true);
    expect(store.doc().notificationsDisabledAreas).toEqual([...NOTIFICATION_AREAS]);
    const chosen = memoryStore({ notificationsDisabledAreas: ["update"] });
    await preferences(chosen).set("notificationsDisabled", true);
    expect(chosen.doc().notificationsDisabledAreas).toEqual(["update"]);
  });

  it("forgets the dismissed version when the notices come back or the channel changes", async () => {
    const store = memoryStore({ updateNotifyEnabled: true, updateNotifyDismissedVersion: "3.5.1" });
    const p = preferences(store);
    await p.set("updateNotifyEnabled", false);
    expect(store.doc().updateNotifyDismissedVersion).toBe("3.5.1");
    await p.set("updateNotifyEnabled", true);
    expect(store.doc().updateNotifyDismissedVersion).toBeUndefined();
    await p.dismissUpdate("3.5.2");
    await p.set("betaChannelEnabled", true);
    expect(store.doc().updateNotifyDismissedVersion).toBeUndefined();
  });

  it("keeps light and advanced modes apart and the non-Steam option under hide owned", async () => {
    const store = memoryStore({ lightModeEnabled: true });
    const p = preferences(store);
    await p.set("advancedModeEnabled", true);
    expect([store.doc().lightModeEnabled, store.doc().advancedModeEnabled]).toEqual([false, true]);
    await p.set("lightModeEnabled", true);
    expect([store.doc().lightModeEnabled, store.doc().advancedModeEnabled]).toEqual([true, false]);
    const owned = memoryStore({ onlineHideOwnedGames: true, onlineHideOwnedNonSteam: true });
    await preferences(owned).set("onlineHideOwnedGames", false);
    expect(owned.doc().onlineHideOwnedNonSteam).toBe(false);
    expect(owned.saves).toHaveLength(1);
  });

  it("sets a size group at once, and nothing when every value is already there", async () => {
    const store = memoryStore();
    const p = preferences(store);
    expect(await p.setValues({ globalLogoSize: 100, globalLogoTopOffset: 20 })).toBe(true);
    expect(await p.setValues({ globalLogoSize: 100, globalLogoTopOffset: 20 })).toBe(false);
    expect(await p.setValues({ globalLogoSize: null, globalLogoTopOffset: null })).toBe(true);
    expect(store.doc().globalLogoSize).toBeNull();
  });

  it("saves several fields at once, and nothing when one is refused or all are already there", async () => {
    const store = memoryStore();
    const p = preferences(store);
    const accepted = {
      nativeIntegrationsEnabled: true,
      nativeIntegrationAreas: ["notifications"],
      nativeIntegrationsConsented: ["quick-settings", "notifications"],
    };
    expect(await p.setFields(accepted)).toBe(true);
    expect(await p.setFields(accepted)).toBe(false);
    expect(await p.setFields({ ...accepted, nativeIntegrationsEnabled: "yes" })).toBe(false);
    expect(await p.setFields({ ...accepted, noSuchField: 1 })).toBe(false);
    expect(store.saves).toHaveLength(1);
    expect(store.doc()).toMatchObject(accepted);
  });
});

describe("the panel's lists of hidden rows and silenced areas", () => {
  it("silences an area and drops the list when the last one speaks again", async () => {
    const store = memoryStore();
    const p = preferences(store);
    await p.silence("shelves", true);
    expect(store.doc().notificationsDisabledAreas).toEqual(["shelves"]);
    expect(await p.silence("shelves", true)).toBe(false);
    await p.silence("shelves", false);
    expect("notificationsDisabledAreas" in store.doc()).toBe(true);
    expect(store.doc().notificationsDisabledAreas).toBeUndefined();
  });

  it("hides rows and sections, never the Enabled row", async () => {
    const store = memoryStore();
    const p = preferences(store);
    expect(await p.hideRow("enabled", true)).toBe(false);
    await p.hideRow("hideHomeTabs", true);
    await p.hideSection("online", true);
    expect(store.doc().qamHiddenToggles).toEqual(["hideHomeTabs"]);
    expect(store.doc().qamHiddenSections).toEqual(["online"]);
    await p.hideRow("hideHomeTabs", false);
    expect(store.doc().qamHiddenToggles).toEqual([]);
  });

  it("records the privacy acceptance once and the unified order without empty ids", async () => {
    const store = memoryStore();
    const p = preferences(store);
    expect(await p.acceptOnlinePrivacy()).toBe(true);
    expect(await p.acceptOnlinePrivacy()).toBe(false);
    expect(await p.setUnifiedOrder(["b", "", "a"])).toBe(true);
    expect(store.doc().allShelvesOrder).toEqual(["b", "a"]);
    expect(await p.setUnifiedOrder(["b", "a"])).toBe(false);
  });
});

describe("the smart list and the saved filters", () => {
  const smart = (id: string) => ({ id, title: id.toUpperCase(), enabled: true });

  it("reorders the smart shelves only with every id, and swaps one with its neighbour", async () => {
    const store = memoryStore({ smartShelves: [smart("a"), smart("b"), smart("c")] });
    const commands = shelfCommands({ store, environment: {} });
    expect(await commands.reorderSmart(["c", "a"])).toBe(false);
    expect(await commands.reorderSmart(["c", "a", "b"])).toBe(true);
    expect(await commands.moveSmart("a", -1)).toBe(true);
    expect((store.doc().smartShelves as Doc[]).map((s: Doc) => s.id)).toEqual(["a", "c", "b"]);
    expect(await commands.moveSmart("a", -1)).toBe(false);
    expect(await commands.moveSmart("b", 1)).toBe(false);
  });

  it("renames a saved filter trimmed and cut, refuses an empty name and deletes one", async () => {
    const store = memoryStore({
      savedFilters: [{ id: "f1", name: "Old", group: {} }],
      savedSmartFilters: [{ id: "s1", name: "Smart" }],
    });
    const filters = savedFilters(store);
    expect(await filters.rename("savedFilters", "f1", "   ")).toBe(false);
    await filters.rename("savedFilters", "f1", `  ${"n".repeat(70)} `);
    expect((store.doc().savedFilters as Doc[])[0].name).toBe("n".repeat(64));
    await filters.remove("savedSmartFilters", "s1");
    expect(store.doc().savedSmartFilters).toEqual([]);
  });

  it("saves a filter under a new id after the others, trimmed and cut, and nothing for an empty name", async () => {
    const condition = { match: "all", conditions: [{ filter: "installed" }] };
    const store = memoryStore({ savedFilters: [{ id: "f1", name: "Old" }] });
    const filters = savedFilters(store, () => 0.5);
    expect(await filters.save("savedFilters", "  ", { condition })).toBeUndefined();
    expect(store.saves).toHaveLength(0);
    const saved = await filters.save("savedFilters", ` ${"n".repeat(70)}`, { condition });
    expect(saved).toEqual({ id: expect.stringMatching(/^sf_/), name: "n".repeat(64), condition });
    expect((store.doc().savedFilters as Doc[]).map((f: Doc) => f.id)).toEqual(["f1", saved?.id]);
    const smart = await filters.save("savedSmartFilters", "Quick", {
      mode: "quick_play",
      limit: 20,
    });
    expect(smart?.id).toMatch(/^ssf_/);
  });

  it("adds a new smart shelf first", async () => {
    const store = memoryStore({ smartShelves: [smart("a")] });
    await shelfCommands({ store, environment: {} }).addSmart({
      id: "b",
      title: "B",
      mode: "daily_pick",
    });
    expect((store.doc().smartShelves as Doc[]).map((s: Doc) => s.id)).toEqual(["b", "a"]);
  });
});

describe("resetting categories and the Home's failure", () => {
  it("clears the failure only when every category is reset, with the message kept till then", async () => {
    const s = await started();
    const { features } = s;
    features.mounts.report("home", true, "boom");
    expect(features.mounts.failure("home")).toBe("boom");
    expect(features.mounts.failure("recents")).toBeUndefined();
    await settled(s.env, features.resetCategories(["visual_global"]));
    expect(features.mounts.failure("home")).toBe("boom");
    await settled(s.env, features.resetCategories(CATEGORIES));
    expect(features.mounts.failed()).toBe(false);
    expect(features.store.current()?.shelves).toEqual([]);
    await s.start.teardown();
  });
});

describe("the screens a start draws", () => {
  it("draws once the features are up and goes before them at the teardown", async () => {
    const k = kit();
    const order: string[] = [];
    const start = startCore(k.bindings, {
      host: fakeHost(),
      screens: (given, bindings) => {
        order.push(given.features ? "drawn with features" : "drawn without");
        expect(bindings).toBe(k.bindings);
        return () => order.push(`removed, sync ${given.features?.sync ? "still there" : "gone"}`);
      },
    });
    await settled(k.env, start.features?.started ?? Promise.resolve(), 1_000);
    await start.teardown();
    await start.teardown();
    expect(order).toEqual(["drawn with features", "removed, sync still there"]);
  });

  it("draws nothing without the user's state", async () => {
    const k = kit();
    let drawn = false;
    const start = startCore(
      { ...k.bindings, backend: undefined },
      {
        host: fakeHost(),
        screens: () => {
          drawn = true;
          return () => {};
        },
      },
    );
    await start.teardown();
    expect(drawn).toBe(false);
  });
});
