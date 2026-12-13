import { describe, expect, it } from "vitest";
import { appliedDocument, profiles, takeSnapshot } from "../../src/profiles/profiles";
import type { Profile, SettingsDocument } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";

const pins = [{ appId: 10, rank: 1 }];
const live: Doc = {
  enabled: true,
  globalLogoSize: 100,
  hideRecents: false,
  devModeEnabled: true,
  showcaseSeen: true,
  activeProfileName: "Old",
  syncTombstones: { gone: 5 },
  pinnedGames: pins,
  gameQueue: [],
  shelves: [{ id: "s1", title: "One" }],
  profiles: [],
};

describe("profiles", () => {
  it("keeps the install's own fields and the game lists out of a snapshot", () => {
    const snapshot = takeSnapshot(live);
    for (const field of [
      "devModeEnabled",
      "showcaseSeen",
      "activeProfileName",
      "syncTombstones",
      "pinnedGames",
      "gameQueue",
      "profiles",
    ])
      expect(snapshot).not.toHaveProperty(field);
    expect(snapshot).toMatchObject({ enabled: true, globalLogoSize: 100 });
  });

  it("applies a flag stored as 1 or 0 as a boolean", () => {
    const p: Profile = {
      id: "p",
      name: "P",
      createdAt: "x",
      snapshot: { hideRecents: 1, enabled: 0, globalLogoSize: 1 },
    };
    const next = appliedDocument(live, p);
    expect(next).toMatchObject({ hideRecents: true, enabled: false, globalLogoSize: 1 });
  });

  it("lays a profile over the document, keeping what its snapshot lacks", () => {
    const p: Profile = { id: "p", name: "P", createdAt: "x", snapshot: { hideRecents: true } };
    const next = appliedDocument(live, p);
    expect(next).toMatchObject({ hideRecents: true, enabled: true, globalLogoSize: 100 });
    expect(next.activeProfileName).toBe("P");
  });

  it("never changes the game lists when a profile applies", () => {
    const p: Profile = {
      id: "p",
      name: "P",
      createdAt: "x",
      snapshot: { pinnedGames: [], gameTags: [{ appId: 1 }] },
      linkShelves: true,
    };
    const next = appliedDocument(live, p);
    expect(next.pinnedGames).toEqual(pins);
    expect(next).not.toHaveProperty("gameTags");
  });

  it("takes the import snapshot at once and saves nothing for an empty merge", async () => {
    let doc: SettingsDocument = live;
    const taken: string[] = [];
    const files = new Map([
      ["/a.json", JSON.stringify({ profiles: [{ name: "", snapshot: {} }] })],
    ]);
    const actions = profiles({
      store: {
        current: () => doc,
        save: async (next) => {
          doc = next;
          return true;
        },
        requestSnapshot: () => {},
      },
      environment: { clock: { now: () => 0 } },
      snapshot: async (kind) => {
        taken.push(kind);
        return true;
      },
      files: { write: async () => true, read: async (path) => files.get(path) },
    });
    expect(await actions.importFrom("/a.json")).toBe(0);
    expect(taken).toEqual([]);
    expect(await actions.importFrom("/a.json", "replace")).toBe(0);
    expect(taken).toEqual(["import"]);
    expect(doc.activeProfileName).toBeNull();
  });

  it("imports nothing when the import snapshot was not kept", async () => {
    let saved = 0;
    const file = JSON.stringify({ profiles: [{ name: "New", snapshot: { enabled: true } }] });
    const actions = profiles({
      store: {
        current: () => live,
        save: async () => {
          saved += 1;
          return true;
        },
        requestSnapshot: () => {},
      },
      environment: { clock: { now: () => 0 } },
      snapshot: async () => false,
      files: { write: async () => true, read: async () => file },
    });
    expect(await actions.importFrom("/a.json")).toBe(0);
    expect(saved).toBe(0);
  });
});
