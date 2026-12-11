import type { Result } from "@santojon/resolver";
import { describe, expect, it } from "vitest";
import type { LibraryApp, RecentsProvider, RecentsStatus } from "../../src/ports";
import { activate } from "../../src/activation";
import { recentsController, rowRequest } from "../../src/recents/controller";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";
import { settled } from "../support/settle";
import type { Doc } from "../../src/settings/values";

const result = (ids: number[], state: Result["state"] = "ready"): Result =>
  ({
    ids,
    state,
    absent: [],
    revision: ids.join(),
    from: new Map(),
    children: [],
    complete: true,
    cut: [],
  }) as Result;

const apps = (...ids: number[]): LibraryApp[] =>
  ids.map((appId) => ({ appId, name: `App ${appId}`, kind: "game" }));

function fakeRecents(claimAnswer: true | "taken" | "unavailable" | "not-declared" = true) {
  let holder: "self" | "other" | "none" = "none";
  const holderHeard = new Set<() => void>();
  const statusHeard = new Set<(s: RecentsStatus) => void>();
  const calls: string[] = [];
  let provider: RecentsProvider | undefined;
  let provideAnswer: "taken" | "unavailable" | undefined;
  let answer = claimAnswer;
  return {
    calls,
    get provider() {
      return provider;
    },
    refuseProvide(why: "taken" | "unavailable") {
      provideAnswer = why;
    },
    setClaim(next: typeof claimAnswer) {
      answer = next;
    },
    status(s: RecentsStatus) {
      for (const l of [...statusHeard]) l(s);
    },
    giveTo(next: "self" | "other" | "none") {
      holder = next;
      for (const l of [...holderHeard]) l();
    },
    port: {
      claim() {
        calls.push("claim");
        if (answer === true) holder = "self";
        return answer;
      },
      holder: {
        current: () => holder,
        subscribe(l: () => void) {
          holderHeard.add(l);
          return () => holderHeard.delete(l);
        },
        release() {
          calls.push("release");
          holder = "none";
        },
      },
      provide(p: RecentsProvider) {
        if (provideAnswer) return provideAnswer;
        calls.push("provide");
        provider = p;
        return () => {
          calls.push("dispose");
          if (provider === p) provider = undefined;
        };
      },
      statuses(l: (s: RecentsStatus) => void) {
        statusHeard.add(l);
        return () => statusHeard.delete(l);
      },
      requestRender() {
        calls.push("render");
        return true;
      },
    },
  };
}

const ON: Doc = { enabled: true, hideRecents: true, recentsReplaceSource: true };

function controllerWith(
  fields: Doc,
  o: {
    resolve?: (shelf: Doc) => Promise<Result>;
    library?: ReturnType<typeof fakeLibrary>;
    recents?: ReturnType<typeof fakeRecents>;
  } = {},
) {
  const env = manualEnvironment(1_000_000);
  let doc: Doc = { ...ON, ...fields };
  const docHeard = new Set<() => void>();
  const failureHeard = new Set<() => void>();
  let failure: string | undefined;
  const resolved: Doc[] = [];
  const recents = o.recents ?? fakeRecents();
  const library = o.library ?? fakeLibrary(apps(1, 2, 3, 4, 5));
  const resolve = o.resolve ?? (async () => result([1, 2, 3]));
  const controller = recentsController({
    port: recents.port,
    document: {
      current: () => doc as never,
      subscribe(l) {
        docHeard.add(l);
        return () => docHeard.delete(l);
      },
    },
    rules: { holds: () => true, shows: () => true, subscribe: () => () => {} },
    resolver: {
      resolveShelf(s: Doc) {
        resolved.push(s);
        return resolve(s);
      },
      resolveSmartShelf(s: Doc) {
        resolved.push({ ...s, smart: true });
        return resolve(s);
      },
    },
    library,
    environment: env,
    failures: {
      report(failed, detail) {
        failure = failed ? (detail ?? "") : undefined;
        for (const l of [...failureHeard]) l();
      },
      failed: () => failure !== undefined,
      subscribe(l) {
        failureHeard.add(l);
        return () => failureHeard.delete(l);
      },
    },
  });
  return {
    env,
    controller,
    recents,
    library,
    resolved,
    failure: () => failure,
    clear() {
      failure = undefined;
      for (const l of [...failureHeard]) l();
    },
    async set(next: Doc) {
      doc = { ...doc, ...next };
      for (const l of [...docHeard]) l();
      await env.advance(0);
    },
  };
}

const shelf = (id: string, more: Doc = {}): Doc => ({
  id,
  title: id.toUpperCase(),
  enabled: true,
  source: { type: "filter", filter: { condition: { filter: "installed" } } },
  ...more,
});

describe("the recents row's request", () => {
  it("keeps a manual shelf's order and hidden games, with room for the placed ones", () => {
    const manual = rowRequest(
      shelf("a", { sort: "manual", manualOrder: [3, 1], hiddenAppIds: [2], limit: 5 }),
    );
    expect(manual).toMatchObject({ sort: "manual", limit: 7, manualOrder: [3, 1] });
    expect(manual.hiddenAppIds).toEqual([2]);
    const plain = rowRequest(shelf("b", { sortReverse: true, hiddenAppIds: [2] }));
    expect(plain.hiddenAppIds).toBeUndefined();
    expect(plain.dedupeByExactName).toBe(false);
  });

  it("places a game the source holds past the row's limit, before the source's own", async () => {
    const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
    const core = activate({
      host: fakeHost(),
      environment: env,
      library: fakeLibrary(apps(1, 2, 3, 4, 5, 6)),
      journal: { records: [], next: 1 },
    });
    const placed = shelf("a", {
      source: { type: "filter", filter: {} },
      sort: "manual",
      manualOrder: [6, 9],
      hiddenAppIds: [2],
      limit: 2,
    });
    const result = await settled(env, core.shelves.resolveShelf(rowRequest(placed)));
    expect(result.ids).toEqual([6, 1, 3, 4]);
    await core.teardown();
  });
});

describe("the recents controller", () => {
  it("gives the first eligible shelf's games once the row applied them", async () => {
    const h = controllerWith({
      shelves: [
        shelf("off", { enabled: false }),
        shelf("online", { source: { type: "wishlist" } }),
        shelf("a"),
      ],
    });
    await h.env.advance(0);
    expect(h.recents.calls).toEqual(["claim", "provide", "render"]);
    expect(h.recents.provider?.content()).toEqual({
      appIds: [1, 2, 3],
      title: "A",
      largeFirstTile: false,
    });
    expect(h.controller.inUse()).toBe(false);
    h.recents.status({ kind: "applied" });
    expect(h.controller.inUse()).toBe(true);
    expect(h.controller.shelf()).toBe("a");
    expect(h.controller.menuApp()).toBe(1);
    h.recents.provider?.onTileFocus(3);
    expect(h.controller.menuApp()).toBe(3);
  });

  it("asks for a large first tile with the shelf's or the global highlight", async () => {
    const h = controllerWith({ shelves: [shelf("a", { highlightFirst: true, limit: 2 })] });
    await h.env.advance(0);
    expect(h.recents.provider?.content()).toMatchObject({ appIds: [1, 2], largeFirstTile: true });
    await h.set({ shelves: [shelf("a", { limit: 2 })], globalHighlightAll: true });
    expect(h.recents.provider?.content()?.largeFirstTile).toBe(true);
  });

  it("tries a failing shelf twice more, 1.2 s apart, then the next; an empty one goes to the next at once", async () => {
    let calls = 0;
    const h = controllerWith(
      { shelves: [shelf("a"), shelf("b"), shelf("c")] },
      {
        resolve: async (s) => {
          calls++;
          if (s.id === "a") throw new Error("not yet");
          return result(s.id === "b" ? [] : [5]);
        },
      },
    );
    await h.env.advance(0);
    expect(calls).toBe(1);
    await h.env.advance(1_200);
    await h.env.advance(1_200);
    expect(h.resolved.map((s) => s.id)).toEqual(["a", "a", "a", "b", "c"]);
    expect(h.recents.provider?.content()).toMatchObject({ appIds: [5], title: "C" });
  });

  it("keeps the library's games, apps and shortcuts, else every app it knows, and waits for it to load", async () => {
    const library = fakeLibrary(
      [
        { appId: 1, name: "Tool", kind: "tool" },
        { appId: 2, name: "Game", kind: "game" },
        { appId: 3, name: "Shortcut", kind: "shortcut" },
      ],
      {},
      false,
    );
    const h = controllerWith(
      { shelves: [shelf("a")] },
      { library, resolve: async () => result([1, 2, 3, 4]) },
    );
    await h.env.advance(0);
    expect(h.resolved).toHaveLength(0);
    library.load();
    await h.env.advance(1_500);
    expect(h.recents.provider?.content()?.appIds).toEqual([2, 3]);
  });

  it("holds the slot only while the plugin is on with Hide recent games, and provides only with both settings", async () => {
    const h = controllerWith({ shelves: [shelf("a")], recentsReplaceSource: false });
    await h.env.advance(0);
    expect(h.recents.calls).toEqual(["claim"]);
    await h.set({ recentsReplaceSource: true });
    expect(h.recents.calls).toEqual(["claim", "provide", "render"]);
    await h.set({ recentsReplaceSource: false });
    expect(h.recents.calls.at(-1)).toBe("dispose");
    await h.set({ hideRecents: false });
    expect(h.recents.calls.at(-1)).toBe("release");
  });

  it("turns off on a failure until Retry, and says why", async () => {
    const h = controllerWith({ shelves: [shelf("a")] });
    await h.env.advance(0);
    h.recents.status({ kind: "applied" });
    h.recents.status({ kind: "failed", detail: "The recent games row was not found on the Home." });
    expect(h.failure()).toBe("The recent games row was not found on the Home.");
    expect(h.controller.inUse()).toBe(false);
    expect(h.recents.provider).toBeUndefined();
    h.clear();
    await h.env.advance(0);
    expect(h.recents.calls.filter((c) => c === "provide")).toHaveLength(2);
  });

  it("stays quiet when the row cannot be filled, keeping the slot for hiding", async () => {
    const recents = fakeRecents();
    recents.refuseProvide("unavailable");
    const h = controllerWith({ shelves: [shelf("a")] }, { recents });
    await h.env.advance(90_000);
    expect(h.recents.calls).toEqual(["claim"]);
    expect(h.resolved).toHaveLength(0);
    expect(h.failure()).toBeUndefined();
    expect(h.controller.blocked()).toBe(true);
  });

  it("leaves a taken row alone and claims again when its holder changes", async () => {
    const recents = fakeRecents("taken");
    const h = controllerWith({ shelves: [shelf("a")] }, { recents });
    await h.env.advance(0);
    expect(h.recents.calls).toEqual(["claim"]);
    expect(h.controller.blocked()).toBe(false);
    await h.set({ shelves: [shelf("a", { title: "New" })] });
    expect(h.recents.calls).toEqual(["claim"]);
    recents.setClaim(true);
    recents.giveTo("none");
    await h.env.advance(0);
    expect(h.recents.calls).toEqual(["claim", "claim", "provide", "render"]);
    expect(h.controller.blocked()).toBe(false);
    await h.set({ recentsReplaceSource: false });
    expect(h.controller.blocked()).toBe(false);
  });

  it("tells the shelf the row would show while the row is taken, and none with the option off or failed", async () => {
    const h = controllerWith(
      { shelves: [shelf("a", { hidden: true }), shelf("b")] },
      {
        recents: fakeRecents("taken"),
      },
    );
    await h.env.advance(0);
    expect(h.controller.wouldShow()?.id).toBe("b");
    await h.set({ recentsReplaceSource: false });
    expect(h.controller.wouldShow()).toBeUndefined();
    await h.set({ recentsReplaceSource: true, enabled: false });
    expect(h.controller.wouldShow()).toBeUndefined();
  });

  it("waits 2 s after the last tile focus before asking for a render", async () => {
    let games = [1, 2];
    const h = controllerWith({ shelves: [shelf("a")] }, { resolve: async () => result(games) });
    await h.env.advance(0);
    h.recents.provider?.onTileFocus(1);
    games = [2, 1];
    h.library.change();
    await h.env.advance(1_500);
    expect(h.recents.calls.filter((c) => c === "render")).toHaveLength(1);
    await h.env.advance(2_000);
    expect(h.recents.calls.filter((c) => c === "render")).toHaveLength(2);
  });

  it("answers the row from memory and resolves after the call when it holds no games", async () => {
    const h = controllerWith({ shelves: [shelf("a")] }, { resolve: () => new Promise(() => {}) });
    await h.env.advance(0);
    expect(h.recents.provider?.content()).toBeUndefined();
    expect(h.resolved).toHaveLength(1);
  });

  it("keeps its games when the shelf's provider leaves before it answers", async () => {
    const env = manualEnvironment(Date.parse("2026-10-15T15:00:00Z"));
    const core = activate({
      host: fakeHost(),
      environment: env,
      library: fakeLibrary(apps(1, 2, 3, 4, 5)),
      journal: { records: [], next: 1 },
    });
    let answer = [1, 2];
    const leave = core.runtime.global.api.registerShelfSource({
      id: "acme.picks",
      displayName: "Picks",
      resolve: () => {
        if (answer.length === 0) leave();
        return answer;
      },
    });
    let last: Promise<Result> | undefined;
    const h = controllerWith(
      { shelves: [shelf("a", { source: { type: "external", sourceId: "acme.picks" } })] },
      { resolve: (s) => (last = settled(env, core.shelves.resolveShelf(s))) },
    );
    const answered = async (ms: number) => {
      await h.env.advance(ms);
      await last;
      await h.env.advance(0);
    };
    await answered(0);
    expect(h.recents.provider?.content()?.appIds).toEqual([1, 2]);
    answer = [];
    h.library.change();
    await answered(1_500);
    expect(await last).toMatchObject({ ids: [], state: "absent" });
    expect(h.recents.provider?.content()?.appIds).toEqual([1, 2]);
    await core.teardown();
  });

  it("stops everything at once", async () => {
    const h = controllerWith({ shelves: [shelf("a")] });
    await h.env.advance(0);
    h.recents.status({ kind: "applied" });
    h.controller.stop();
    expect(h.controller.inUse()).toBe(false);
    expect(h.recents.calls.slice(-2)).toEqual(["dispose", "release"]);
    expect(h.env.pending).toBe(0);
  });
});
