import { describe, expect, it } from "vitest";
import {
  acceptedPatch,
  areaPatch,
  areasOn,
  hiddenFromPanel,
  hiddenPatch,
  shownPatch,
  switchedOn,
  toAccept,
} from "../../src/native/areas";

describe("the native areas", () => {
  it("are switched on only with the master and the area's own switch", () => {
    const doc = { nativeIntegrationsEnabled: true, nativeIntegrationAreas: ["quick-settings"] };
    expect(switchedOn(doc, "quick-settings")).toBe(true);
    expect(switchedOn({ ...doc, nativeIntegrationsEnabled: false }, "quick-settings")).toBe(false);
    expect(switchedOn({ nativeIntegrationAreas: ["unknown", 3] }, "quick-settings")).toBe(false);
  });

  it("read only the areas they know, whatever else a document lists", () => {
    expect(areasOn({ nativeIntegrationAreas: ["other", "quick-settings"] })).toEqual([
      "quick-settings",
    ]);
  });

  it("ask the master for every area the first time, then only for those on but not accepted", () => {
    expect(toAccept({})).toEqual(["quick-settings"]);
    const accepted = { nativeIntegrationsConsented: ["quick-settings"] };
    expect(toAccept({ ...accepted, nativeIntegrationAreas: ["quick-settings"] })).toEqual([]);
    expect(
      toAccept({ nativeIntegrationsConsented: ["x"], nativeIntegrationAreas: ["quick-settings"] }),
    ).toEqual(["quick-settings"]);
  });

  it("ask an area's switch for that area alone, unless it was accepted", () => {
    expect(toAccept({}, "quick-settings")).toEqual(["quick-settings"]);
    expect(toAccept({ nativeIntegrationsConsented: ["quick-settings"] }, "quick-settings")).toEqual(
      [],
    );
  });

  it("accept every listed area, turn on the ones kept on, and the master, in one patch", () => {
    expect(acceptedPatch({}, ["quick-settings"], [])).toEqual({
      nativeIntegrationsConsented: ["quick-settings"],
      nativeIntegrationAreas: [],
      nativeIntegrationsEnabled: true,
    });
    expect(acceptedPatch({}, ["quick-settings"], ["quick-settings"])).toEqual({
      nativeIntegrationsConsented: ["quick-settings"],
      nativeIntegrationAreas: ["quick-settings"],
      nativeIntegrationsEnabled: true,
    });
  });

  it("turn one area on or off", () => {
    expect(areaPatch({}, "quick-settings", true)).toEqual({
      nativeIntegrationAreas: ["quick-settings"],
    });
    expect(
      areaPatch({ nativeIntegrationAreas: ["quick-settings"] }, "quick-settings", false),
    ).toEqual({ nativeIntegrationAreas: [] });
  });
});

describe("hiding what an area stands in for from the panel", () => {
  it("reads Quick Settings from the Profiles section alone", () => {
    expect(hiddenFromPanel({}, "quick-settings")).toBe(false);
    expect(hiddenFromPanel({ qamHiddenToggles: ["profileDropdown"] }, "quick-settings")).toBe(
      false,
    );
    expect(hiddenFromPanel({ qamHiddenSections: ["profiles"] }, "quick-settings")).toBe(true);
  });

  it("hides the Profiles section by its id", () => {
    const doc = { qamHiddenToggles: ["hideRecents"], qamHiddenSections: ["online"] };
    expect(hiddenPatch(doc, "quick-settings")).toEqual({
      qamHiddenSections: ["online", "profiles"],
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
});
