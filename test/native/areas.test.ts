import { describe, expect, it } from "vitest";
import {
  acceptedPatch,
  areaPatch,
  hiddenPatch,
  hideState,
  shownPatch,
  switchedOn,
  toAccept,
} from "../../src/native/areas";

describe("the native areas", () => {
  it("are switched on only with the master and the area's own switch", () => {
    const doc = { nativeIntegrationsEnabled: true, nativeIntegrationAreas: ["notifications"] };
    expect(switchedOn(doc, "notifications")).toBe(true);
    expect(switchedOn(doc, "quick-settings")).toBe(false);
    expect(switchedOn({ ...doc, nativeIntegrationsEnabled: false }, "notifications")).toBe(false);
    expect(switchedOn({ nativeIntegrationAreas: ["unknown", 3] }, "notifications")).toBe(false);
  });

  it("ask the master for every area the first time, then only for those on but not accepted", () => {
    expect(toAccept({})).toEqual(["quick-settings", "notifications"]);
    const accepted = { nativeIntegrationsConsented: ["notifications"] };
    expect(toAccept({ ...accepted, nativeIntegrationAreas: ["notifications"] })).toEqual([]);
    expect(toAccept({ ...accepted, nativeIntegrationAreas: ["quick-settings"] })).toEqual([
      "quick-settings",
    ]);
  });

  it("ask an area's switch for that area alone, unless it was accepted", () => {
    const accepted = { nativeIntegrationsConsented: ["notifications"] };
    expect(toAccept(accepted, "quick-settings")).toEqual(["quick-settings"]);
    expect(toAccept(accepted, "notifications")).toEqual([]);
  });

  it("accept every listed area, turn on the ones kept on, and the master, in one patch", () => {
    const doc = { nativeIntegrationsConsented: ["notifications"], nativeIntegrationAreas: [] };
    expect(acceptedPatch(doc, ["quick-settings"], [])).toEqual({
      nativeIntegrationsConsented: ["notifications", "quick-settings"],
      nativeIntegrationAreas: [],
      nativeIntegrationsEnabled: true,
    });
    expect(acceptedPatch({}, ["quick-settings", "notifications"], ["notifications"])).toEqual({
      nativeIntegrationsConsented: ["quick-settings", "notifications"],
      nativeIntegrationAreas: ["notifications"],
      nativeIntegrationsEnabled: true,
    });
  });

  it("turn one area on or off and leave the other", () => {
    const doc = { nativeIntegrationAreas: ["notifications"] };
    expect(areaPatch(doc, "quick-settings", true)).toEqual({
      nativeIntegrationAreas: ["notifications", "quick-settings"],
    });
    expect(areaPatch(doc, "notifications", false)).toEqual({ nativeIntegrationAreas: [] });
    expect(areaPatch(doc, "notifications", true)).toEqual({
      nativeIntegrationAreas: ["notifications"],
    });
  });
});

describe("hiding what an area stands in for from the panel", () => {
  it("reads Quick Settings from the Profiles section, and Notifications from its rows", () => {
    expect(hideState({}, "quick-settings")).toBe("off");
    expect(hideState({ qamHiddenToggles: ["profileDropdown"] }, "quick-settings")).toBe("off");
    expect(hideState({ qamHiddenSections: ["profiles"] }, "quick-settings")).toBe("on");
    expect(hideState({}, "notifications")).toBe("off");
    expect(hideState({ qamHiddenToggles: ["notificationsDisabled"] }, "notifications")).toBe("on");
    expect(hideState({ qamHiddenSections: ["behavior"] }, "notifications")).toBe("on");
  });

  it("hides the Profiles section by its id, and the silence row by its key", () => {
    const doc = { qamHiddenToggles: ["hideRecents"], qamHiddenSections: ["online"] };
    expect(hiddenPatch(doc, "quick-settings")).toEqual({
      qamHiddenSections: ["online", "profiles"],
    });
    expect(hiddenPatch(doc, "notifications")).toEqual({
      qamHiddenToggles: ["hideRecents", "notificationsDisabled"],
    });
  });

  it("shows the Profiles section and leaves its rows' own keys as they were", () => {
    expect(
      shownPatch(
        { qamHiddenToggles: ["profileList"], qamHiddenSections: ["profiles", "online"] },
        "quick-settings",
      ),
    ).toEqual({ qamHiddenSections: ["online"] });
  });

  it("shows the silence row by key and keeps the rest of a hiding section hidden", () => {
    expect(
      shownPatch({ qamHiddenToggles: ["notificationsDisabled", "hideRecents"] }, "notifications"),
    ).toEqual({
      qamHiddenToggles: ["hideRecents"],
      qamHiddenSections: [],
    });
    const behind = shownPatch(
      { qamHiddenToggles: ["hideRecents"], qamHiddenSections: ["behavior", "online"] },
      "notifications",
    );
    expect(behind.qamHiddenSections).toEqual(["online"]);
    expect(behind.qamHiddenToggles).toEqual([
      "hideRecents",
      "gameContextMenuEnabled",
      "shelfHeroBackground",
      "recentsReplaceSource",
      "hideHomeTabs",
      "autoCollapseEnabled",
    ]);
    expect(hideState({ ...behind }, "notifications")).toBe("off");
  });
});
