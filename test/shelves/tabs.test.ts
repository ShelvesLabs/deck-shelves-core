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

function start() {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  const library = fakeLibrary(APPS, {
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
