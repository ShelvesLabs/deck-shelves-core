// A tab the place does not list and the client does not have resolves as the collection it names,
// as the earlier line listed collections among the tabs.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { LibraryApp } from "../../src/ports";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const APPS: LibraryApp[] = [
  { appId: 1, name: "Delta Run", kind: "game" },
  { appId: 2, name: "Alpine Drift", kind: "game" },
  { appId: 3, name: "Cedar Hall", kind: "game", hidden: true },
  { appId: 4, name: "Basalt", kind: "game" },
];

function start(apps = APPS) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const library = fakeLibrary(apps, {
    collections: [
      { id: "uc-mixed", name: "Mixed", appIds: [1, 3, 2, 99] },
      { id: "uc-Upper", name: "Upper", appIds: [4] },
    ],
  });
  const core = activate({
    host: fakeHost(),
    environment: env,
    library,
    journal: { records: [], next: 1 },
  });
  const ids = async (tab: string) =>
    (
      await settled(
        env,
        core.shelves.resolveShelf({ id: "t", limit: 20, source: { type: "tab", tab } }),
      )
    ).ids;
  return { core, ids };
}

describe("a tab named by a collection", () => {
  it("gives the collection's library apps by name, without the hidden ones", async () => {
    const { core, ids } = start();
    expect(await ids("uc-mixed")).toEqual([2, 1]);
    expect(await ids("/library/collection/uc-mixed")).toEqual([2, 1]);
    expect(await ids("uc-Upper")).toEqual([4]);
    expect(await ids("no-such-tab")).toEqual([]);
    await core.teardown();
  });

  it("leaves the client's own tabs as they are", async () => {
    const { core, ids } = start();
    expect(await ids("favorites")).toEqual([]);
    expect(await ids("all")).toEqual([2, 4, 1]);
    await core.teardown();
  });
});

const OWN: LibraryApp[] = [
  {
    appId: 1,
    name: "Alpine",
    kind: "game",
    installed: true,
    displayStatus: 11,
    deckCompatibility: "verified",
  },
  { appId: 2, name: "Basalt", kind: "game", installed: false, installedElsewhere: true },
  { appId: 3, name: "Cedar", kind: "game", installed: true, displayStatus: 27 },
  { appId: 4, name: "Delta", kind: "shortcut", installed: true },
  { appId: 5, name: "Ember", kind: "game", installed: false, installedElsewhere: false },
  { appId: 6, name: "Fjord", kind: "soundtrack", installed: true },
  { appId: 7, name: "Glade", kind: "game", machineCompatibility: "verified" },
  { appId: 8, name: "Harbor", kind: "game", machineCompatibility: "playable" },
  { appId: 9, name: "Iris", kind: "game", frameCompatibility: "verified" },
  { appId: 10, name: "Juniper", kind: "game", steamosCompatibility: "playable" },
  { appId: 11, name: "Kelp", kind: "game", storeCategoryIds: ["18"] },
  { appId: 12, name: "Lumen", kind: "game", storeCategoryIds: ["28", "55"] },
  { appId: 13, name: "Moss", kind: "game", storeCategoryIds: ["57"] },
  { appId: 14, name: "Nadir", kind: "game", installed: true, displayStatus: 11, hidden: true },
  {
    appId: 15,
    name: "Oxbow",
    kind: "shortcut",
    machineCompatibility: "verified",
    deckCompatibility: "verified",
    storeCategoryIds: ["28"],
  },
  {
    appId: 16,
    name: "Pumice",
    kind: "demo",
    steamosCompatibility: "playable",
    deckCompatibility: "playable",
  },
  {
    appId: 17,
    name: "Quarry",
    kind: "tool",
    frameCompatibility: "verified",
    deckCompatibility: "verified",
  },
  { appId: 18, name: "Rill", kind: "beta", installed: true, storeCategoryIds: ["57"] },
  { appId: 19, name: "Sorrel", kind: "shortcut", installed: false, installedElsewhere: true },
];

describe("the client's own tabs the place does not list", () => {
  it("keep games, demos and betas installed on any computer the account can play", async () => {
    const { core, ids } = start(OWN);
    expect(await ids("ready_to_play")).toEqual([1, 2, 18]);
    await core.teardown();
  });

  it("keep the games, demos and betas installed here", async () => {
    const { core, ids } = start(OWN);
    expect(await ids("installed")).toEqual([1, 3, 18]);
    await core.teardown();
  });

  it("keep soundtracks, and the rated games, demos and shortcuts of devices", async () => {
    const { core, ids } = start(OWN);
    expect(await ids("soundtracks")).toEqual([6]);
    expect(await ids("great_on_deck")).toEqual([1, 15]);
    expect(await ids("great_on_machine")).toEqual([7, 15]);
    expect(await ids("great_on_frame")).toEqual([9]);
    expect(await ids("steamos_compatible")).toEqual([10, 16]);
    expect(await ids("controller_friendly")).toEqual([11, 12, 15]);
    expect(await ids("dualshock")).toEqual([12]);
    expect(await ids("dualsense")).toEqual([13, 18]);
    await core.teardown();
  });
});
