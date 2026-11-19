import { describe, expect, it } from "vitest";
import { scanText } from "./check-client-globals.mjs";

const matches = (text, ownsGlobals) => scanText(text, ownsGlobals).map((h) => h.match);

describe("check-client-globals", () => {
  it("flags the client's names anywhere, even where globals are owned", () => {
    expect(matches("SteamClient.Apps.RunGame(id);", true)).toEqual(["SteamClient"]);
    expect(matches("const apps = appStore.allApps;", false)).toEqual(["appStore"]);
  });

  it("flags the global object outside the features that own globals", () => {
    expect(matches("globalThis.something = 1;", false)).toEqual(["globalThis"]);
    expect(matches("globalThis.something = 1;", true)).toEqual([]);
  });

  it("ignores comments and the text of strings", () => {
    expect(matches('// window\nconst label = "window";', false)).toEqual([]);
  });
});
