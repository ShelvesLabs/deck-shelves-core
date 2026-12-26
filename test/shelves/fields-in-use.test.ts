// The place hears the official game fields the shelves on show read, so it loads only what they
// need, and tells what it loaded as a library change.
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { FriendsActivity, LibraryApp, RecentsPort } from "../../src/ports";
import { recentsController } from "../../src/recents/controller";
import type { DocumentSource } from "../../src/public-api/reads";
import { recipeReads } from "../../src/providers/recipes";
import { defaultSettings, migrate } from "../../src/settings/model";
import type { Doc } from "../../src/settings/values";
import { canonicalShelf } from "../../src/shelves/canonical";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";

const APPS: LibraryApp[] = [
  { appId: 1, name: "Amber Coast", kind: "game", lastPlayed: 1_000, developers: ["North"] },
  { appId: 2, name: "Birch Hollow", kind: "game", lastPlayed: 3_000, developers: ["South"] },
];

const DEVELOPER = {
  id: "studio",
  enabled: true,
  limit: 10,
  sort: "recent",
  source: {
    type: "filter",
    filter: {
      condition: { filter: "developer", options: { developers: ["North"] } },
    },
  },
};
const FRIENDS = { id: "friends", enabled: true, mode: "friends_playing", limit: 10 };

function documentOf(extra: Doc): DocumentSource & { set(next: Doc): void } {
  let doc = { ...migrate(defaultSettings()), ...extra } as Doc;
  const listeners = new Set<() => void>();
  return {
    current: () => doc as never,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      doc = { ...doc, ...next };
      for (const l of [...listeners]) l();
    },
  };
}

function start(withMember = true) {
  const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
  let friends: FriendsActivity = { playingNow: {}, playedRecently: [] };
  let reads = 0;
  const told: string[][] = [];
  const base = fakeLibrary(APPS);
  const library = Object.assign(base, {
    friends: () => {
      reads += 1;
      return friends;
    },
    ...(withMember ? { fieldsInUse: (fields: readonly string[]) => told.push([...fields]) } : {}),
  });
  const document = documentOf({
    onlineFeaturesEnabled: true,
    smartShelvesEnabled: true,
    shelves: [DEVELOPER],
    smartShelves: [FRIENDS],
  });
  const core = activate({
    host: fakeHost(),
    environment: env,
    library,
    document,
    online: () => true,
    journal: { records: [], next: 1 },
  });
  const show = async (id: string) => {
    const stop = core.live.subscribe(id, () => {});
    await settled(env, Promise.resolve(), 0);
    for (let turn = 0; turn < 20; turn++) await env.advance(0);
    return stop;
  };
  const setFriends = (next: FriendsActivity) => {
    friends = next;
  };
  return { env, core, library, document, told, show, setFriends, reads: () => reads };
}

const settle = async (env: ReturnType<typeof manualEnvironment>) => {
  for (let turn = 0; turn < 20; turn++) await env.advance(0);
};

describe("the fields in use", () => {
  it("tells the sorted fields the shelves on show read, once per change, and empty at teardown", async () => {
    const { core, told, show } = start();
    const hideStudio = await show("studio");
    expect(told.at(-1)).toEqual(expect.arrayContaining(["game.developers", "game.lastPlayed"]));
    expect(told.at(-1)).toEqual([...(told.at(-1) ?? [])].sort());
    expect(told.at(-1)).not.toContain("game.friendsPlayingNow");

    const hideFriends = await show("friends");
    expect(told.at(-1)).toEqual(
      expect.arrayContaining(["game.developers", ...recipeReads("friends_playing")]),
    );
    const count = told.length;
    hideFriends();
    expect(told).toHaveLength(count + 1);
    expect(told.at(-1)).not.toContain("game.friendsPlayingNow");
    expect(told.at(-1)).toContain("game.developers");

    hideStudio();
    expect(told.at(-1)).toEqual([]);
    const before = told.length;
    await core.teardown();
    expect(told).toHaveLength(before);
  });

  it("tells a filter that changes on a shelf on show, and the empty set when the core stops", async () => {
    const { env, core, document, told, show } = start();
    await show("studio");
    document.set({ shelves: [{ ...DEVELOPER, source: { type: "filter", filter: {} } }] });
    await settle(env);
    expect(told.at(-1)).not.toContain("game.developers");
    await core.teardown();
    expect(told.at(-1)).toEqual([]);
  });

  it("counts an open preview as a shelf on show", async () => {
    const { core, told } = start();
    core.fieldsInUse.show("studio-preview", canonicalShelf(DEVELOPER, "shelf"));
    expect(told.at(-1)).toContain("game.developers");
    const emptied = { ...DEVELOPER, source: { type: "filter" } };
    core.fieldsInUse.show("studio-preview", canonicalShelf(emptied, "shelf"));
    expect(told.at(-1)).not.toContain("game.developers");
    core.fieldsInUse.hide("studio-preview");
    expect(told.at(-1)).toEqual([]);
    await core.teardown();
  });

  it("counts the shelf the recents row shows as a shelf on show", async () => {
    const { env, core, library, document, told } = start();
    const port: RecentsPort = {
      claim: () => true,
      holder: { current: () => "self", subscribe: () => () => {}, release: () => {} },
      provide: () => () => {},
      statuses: () => () => {},
      requestRender: () => true,
    };
    document.set({ enabled: true, hideRecents: true, recentsReplaceSource: true });
    const row = recentsController({
      port,
      document,
      rules: core.rules,
      resolver: core.shelves,
      library,
      environment: env,
      failures: { report: () => {}, failed: () => false, subscribe: () => () => {} },
      fieldsInUse: core.fieldsInUse,
    });
    await settle(env);
    expect(told.at(-1)).toEqual(expect.arrayContaining(["game.developers", "game.lastPlayed"]));
    document.set({ recentsReplaceSource: false });
    await settle(env);
    expect(told.at(-1)).toEqual([]);
    row.stop();
    await core.teardown();
  });

  it("tells nothing to a place without the member, and starts as before", async () => {
    const { core, told, show } = start(false);
    const stop = await show("studio");
    expect(core.live.current("studio")?.ids).toEqual([1]);
    stop();
    await core.teardown();
    expect(told).toEqual([]);
  });
});

describe("friends' activity", () => {
  it("is read again on each library change, never on a clock of its own", async () => {
    const { env, core, library, show, setFriends, reads } = start();
    await show("friends");
    expect(core.live.current("friends")?.ids).toEqual([]);

    const quiet = reads();
    await env.advance(3_600_000);
    await settle(env);
    expect(reads()).toBe(quiet);

    setFriends({ playingNow: { "2": 2 }, playedRecently: [] });
    library.change([2]);
    await settle(env);
    expect(core.live.current("friends")?.ids).toEqual([2]);
    await core.teardown();
  });
});
