import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as integrations from "../src/integrations";
import { kitPassed, runPortKit } from "../src/port-kit";
import { incomplete, PORTS, PORTS_VERSION, unavailable } from "../src/port-set";
import {
  hiddenLeftOut,
  type InputEvent,
  NETWORK_HOSTS,
  NetworkError,
  QAM_SECTION_ANCHORS,
  type QamSection,
  type QamTab,
} from "../src/ports";
import { startCore } from "../src/start";
import { backendHosts } from "./support/backend";
import { manualEnvironment, memoryStorage } from "./support/fakes";
import { fakeHost } from "./support/host";
import { fakeLibrary } from "./support/library";
import { fakeCoexistence, fakeNetwork } from "./support/network";
import { fakeSteamCollections } from "./support/steam-collections";
import { fakeTabSections } from "./support/tab-sections";

function bindings() {
  const roaming = new Map<string, string>();
  return {
    lifecycle: { activationId: "a1", newSession: true },
    environment: {
      ...manualEnvironment(),
      digest: async (text: string) => createHash("sha256").update(text).digest("hex"),
    },
    storage: memoryStorage(),
    library: fakeLibrary([]),
    account: { current: () => "account-1", subscribe: () => () => {} },
    roamingStorage: {
      read: async (key: string) => roaming.get(key),
      write: async (key: string, value: string) => {
        roaming.set(key, value);
      },
    },
    earlierRecords: { read: async () => undefined },
    steamCollections: fakeSteamCollections([], true).port,
    sidecar: { tabs: () => () => {}, subscribeOpen: () => () => {} },
    input: { subscribe: () => () => {} },
    filePicker: { pickFile: async () => undefined, pickFolder: async () => undefined },
    home: {
      mount: () => ({ ready: () => {}, remove: () => {} }),
      hideNative: () => () => {},
      subscribeRebuilt: () => () => {},
      cardAppearance: { current: () => undefined, subscribe: () => () => {} },
    },
    recents: {
      claim: () => true as const,
      holder: { current: () => "self" as const, subscribe: () => () => {}, release: () => {} },
      provide: () => () => {},
      statuses: () => () => {},
      requestRender: () => true,
    },
    appMenu: { entries: () => () => {}, openForCard: () => {} },
    navigation: {
      focusRow: () => {},
      focusApp: () => {},
      restore: () => {},
      closeMenus: () => {},
      focusRecents: () => {},
    },
    ...screenPorts(),
  };
}

// The ports the screens draw and act through, keeping what each one holds.
function screenPorts() {
  const panels = new Set<unknown>();
  const routes = new Map<string, unknown>();
  const log = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
  return {
    panels,
    routes,
    ui: { components: {}, react: { createElement: () => null } },
    quickAccess: {
      panel(panel: unknown) {
        panels.add(panel);
        return () => panels.delete(panel);
      },
      subscribeShown: () => () => {},
      mark: () => {},
    },
    pages: {
      register(path: string, page: unknown) {
        routes.set(path, page);
        return () => routes.delete(path);
      },
      open: () => {},
      back: () => {},
    },
    notifications: { toast: () => {}, log },
    hostPage: { open: () => {}, pages: ["updates" as const] },
    tabSections: fakeTabSections().port,
  };
}

describe("the port set", () => {
  it("declares the 29 ports, Lifecycle and Environment required", () => {
    expect(Object.keys(PORTS)).toHaveLength(29);
    const required = Object.entries(PORTS)
      .filter(([, rule]) => "required" in rule)
      .map(([name]) => name);
    expect(required).toEqual(["lifecycle", "environment"]);
  });

  it("lists what an edition left out, apart from what it must fill", () => {
    const b = bindings();
    expect(unavailable(b)).toContain("network");
    expect(unavailable({ ...b, ui: undefined })).toContain("ui");
    expect(unavailable(b)).toContain("library.openApp");
    expect(incomplete(b)).toEqual([]);
    expect(incomplete({ ...b, lifecycle: undefined })).toEqual(["lifecycle"]);
    expect(unavailable(b)).toEqual(expect.arrayContaining(["sidecar.open", "sidecar.close"]));
  });

  it("leaves the backend's events optional and declares no members that nothing reads", () => {
    const b = { ...bindings(), backend: { call: async () => undefined } };
    expect(unavailable(b)).toContain("backend.on");
    expect(incomplete(b)).toEqual([]);
    const declared = Object.values(PORTS).flatMap((rule) => [...rule.members]);
    expect(declared).not.toContain("storageCard");
    expect(declared).not.toContain("query");
    expect(PORTS.appEvents.members).toEqual(["subscribe"]);
  });

  it("gives an edition the one host the online features ask, the backend's own", () => {
    expect(NETWORK_HOSTS).toEqual(["store.steampowered.com"]);
    expect(backendHosts()).toEqual(NETWORK_HOSTS);
    expect(integrations.NETWORK_HOSTS).toBe(NETWORK_HOSTS);
    expect(PORTS.network.optional).toEqual(["wishlist", "country"]);
  });

  it("takes a Host page without the address opener and a press without a name", () => {
    const pages = { ...bindings(), hostPage: { open: () => {} } };
    expect(unavailable(pages)).toContain("hostPage.openAddress");
    expect(incomplete(pages)).toEqual([]);
    const heard: InputEvent[] = [];
    const input = {
      subscribe(listener: (event: InputEvent) => void) {
        listener({ device: "controller", button: 44, name: "L4", pressed: true });
        listener({ device: "controller", button: 77, pressed: true });
        return () => {};
      },
    };
    input.subscribe((event) => heard.push(event));
    expect(heard.map((e) => (e.device === "controller" ? [e.button, e.name] : []))).toEqual([
      [44, "L4"],
      [77, undefined],
    ]);
  });
});

describe("the start", () => {
  it("starts nothing without Lifecycle or Environment and answers a teardown that does nothing", async () => {
    const start = startCore({ environment: bindings().environment }, { host: fakeHost() });
    expect(start.activation).toBeUndefined();
    await start.teardown();
    expect(start.diagnostics().unavailable).toContain("lifecycle");
  });

  it("starts the domain and lists the unavailable ports beside the registrations", async () => {
    const { recents: _, home, ...rest } = bindings();
    const start = startCore({ ...rest, home: { mount: home.mount } }, { host: fakeHost() });
    expect(start.activation).toBeDefined();
    const diagnostics = start.diagnostics();
    expect(diagnostics).toMatchObject({ portsVersion: PORTS_VERSION, activationId: "a1" });
    expect(diagnostics.unavailable).toContain("recents");
    expect(diagnostics.unavailable).toContain("home.hideNative");
    expect(Array.isArray(diagnostics.registrations)).toBe(true);
    expect(JSON.stringify(diagnostics)).not.toContain("account-1");
    await start.teardown();
    await start.teardown();
  });
});

describe("the port kit", () => {
  it("passes against the core's fakes", async () => {
    const results = await runPortKit(bindings(), { statedVersion: PORTS_VERSION, again: bindings });
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(kitPassed(results)).toBe(true);
  });

  it("is at 2.11.0 and passes bindings that state 2.10.0", async () => {
    expect(PORTS_VERSION).toBe("2.11.0");
    const results = await runPortKit(bindings(), { statedVersion: "2.10.0", again: bindings });
    expect(kitPassed(results)).toBe(true);
  });

  it("reads what the Steam collections offer and asks for no change", async () => {
    const b = bindings();
    const failed = async (steamCollections: object) =>
      (await runPortKit({ ...b, steamCollections }, { statedVersion: PORTS_VERSION }))
        .filter((r) => !r.ok)
        .map((r) => r.check);
    const some = fakeSteamCollections([], true);
    expect(await failed(some.port)).toEqual([]);
    expect(some.calls).toEqual([]);
    const plain = fakeSteamCollections();
    plain.offer({ confirmed: undefined });
    expect(await failed(plain.port)).toEqual([]);
    expect(unavailable({ ...b, steamCollections: plain.port })).toContain(
      "steamCollections.createDynamic",
    );
    for (const report of [
      { store: true, ready: 1 },
      { ...plain.port.report(), confirmedDynamic: "yes" },
    ])
      expect(await failed({ ...some.port, report: () => report })).toEqual([
        "steam collections report what they offer",
      ]);
  });

  it("takes a yes, a no or nothing of the Appearance answers", async () => {
    const answer = (now: unknown, stop: unknown = () => {}) => ({
      current: () => now,
      subscribe: () => stop,
    });
    const failed = async (appearance: object) =>
      (await runPortKit({ ...bindings(), appearance }, { statedVersion: PORTS_VERSION }))
        .filter((r) => !r.ok)
        .map((r) => r.check);
    const theme = "appearance theme is a yes, a no or unknown";
    const motion = "appearance reduced motion is a yes, a no or unknown";
    expect(await failed({ theme: answer(true), reducedMotion: answer(false) })).toEqual([]);
    expect(await failed({ reducedMotion: answer(undefined) })).toEqual([]);
    expect(await failed({ theme: answer("dark"), reducedMotion: answer(null) })).toEqual([
      theme,
      motion,
    ]);
    expect(await failed({ theme: answer(true, null) })).toEqual([theme]);
    expect(unavailable({ ...bindings(), appearance: {} })).toEqual(
      expect.arrayContaining(["appearance.theme", "appearance.reducedMotion"]),
    );
    expect(incomplete({ ...bindings(), appearance: {} })).toEqual([]);
  });

  it("takes its own key back from a roaming storage that removes, and fails one that keeps it", async () => {
    const check = "roaming storage keeps a text";
    const kept = new Map<string, string>();
    const roaming = {
      read: async (key: string) => kept.get(key),
      write: async (key: string, value: string) => void kept.set(key, value),
    };
    const run = async (remove?: (key: string) => Promise<void>) => {
      const roamingStorage = remove ? { ...roaming, remove } : roaming;
      const results = await runPortKit(
        { ...bindings(), roamingStorage },
        { statedVersion: PORTS_VERSION },
      );
      return results.find((r) => r.check === check)?.ok;
    };
    expect(unavailable(bindings())).toContain("roamingStorage.remove");
    expect(await run(async (key) => void kept.delete(key))).toBe(true);
    expect([...kept.keys()]).toEqual([]);
    expect(await run()).toBe(true);
    expect([...kept.keys()]).toEqual(["port-kit-check"]);
    expect(await run(async () => {})).toBe(false);
  });

  it("asks a roaming storage that removes to tell a missing key from a read that failed", async () => {
    const kept = new Map<string, string>();
    const failed = async (more: object) => {
      const roamingStorage = {
        read: async (key: string) => {
          if (!kept.has(key)) throw new Error("not found");
          return kept.get(key);
        },
        write: async (key: string, value: string) => void kept.set(key, value),
        ...more,
      };
      const ports = { ...bindings(), roamingStorage };
      const results = await runPortKit(ports, { statedVersion: PORTS_VERSION });
      return results.filter((r) => !r.ok).map((r) => r.check);
    };
    const remove = async (key: string) => void kept.delete(key);
    expect(await failed({})).toEqual([]);
    expect(await failed({ remove })).toEqual([
      "roaming storage keeps a text",
      "roaming storage reads a missing key as nothing",
    ]);
    expect(await failed({ remove, read: async (key: string) => kept.get(key) })).toEqual([]);
  });

  it("lets a library say whether it tells the hidden apps, with a yes or a no", async () => {
    const b = bindings();
    expect(unavailable(b)).toContain("library.tellsHidden");
    expect(incomplete(b)).toEqual([]);
    const check = "library says whether it tells the hidden apps";
    const said = async (answer?: unknown) => {
      const library = Object.assign(
        fakeLibrary([]),
        answer === undefined ? {} : { tellsHidden: () => answer },
      );
      const results = await runPortKit({ ...b, library }, { statedVersion: PORTS_VERSION });
      return results.filter((r) => r.check === check).map((r) => r.ok);
    };
    expect(await said()).toEqual([]);
    expect(await said(false)).toEqual([true]);
    expect(await said(true)).toEqual([true]);
    expect(await said("no")).toEqual([false]);
    expect(hiddenLeftOut(b.library)).toBe(false);
    expect(hiddenLeftOut({ ...b.library, tellsHidden: () => true })).toBe(false);
    expect(hiddenLeftOut({ ...b.library, tellsHidden: () => false })).toBe(true);
  });

  it("lists the place before the overlay level, which earlier bindings leave unanswered", async () => {
    expect(QAM_SECTION_ANCHORS.performance).toEqual([
      "top",
      "before-overlay-level",
      "after-overlay-level",
      "end",
    ]);
    const known = fakeTabSections();
    const earlier = {
      ...known.port,
      anchors(tab: QamTab) {
        const answer = known.port.anchors(tab);
        const anchors = answer.anchors.filter((anchor) => anchor !== "before-overlay-level");
        return { ...answer, anchors };
      },
    };
    const results = await runPortKit(
      { ...bindings(), tabSections: earlier },
      { statedVersion: "2.10.0" },
    );
    expect(results.filter((r) => !r.ok)).toEqual([]);
  });

  it("fails another major, a missing Lifecycle, a writing Earlier records and an id that changes", async () => {
    const b = bindings();
    const failed = async (over: object, statedVersion = PORTS_VERSION, again?: () => object) =>
      (await runPortKit({ ...b, ...over }, { statedVersion, again }))
        .filter((r) => !r.ok)
        .map((r) => r.check);
    expect(await failed({}, "1.8.0")).toEqual(["ports version"]);
    expect(await failed({ lifecycle: undefined })).toEqual(["required ports and members"]);
    expect(
      await failed({ earlierRecords: { read: async () => undefined, write: async () => {} } }),
    ).toEqual(["earlier records cannot write"]);
    expect(
      await failed({}, PORTS_VERSION, () => ({
        account: { current: () => "other", subscribe: () => () => {} },
      })),
    ).toEqual(["account keeps its id across two starts"]);
    expect(
      await failed({
        sidecar: { tabs: () => () => {}, subscribeOpen: () => undefined },
        input: { subscribe: () => undefined },
      }),
    ).toEqual(["input subscription stops", "sidecar subscription stops"]);
    expect(
      await failed({
        home: {
          mount: () => ({}),
          cardAppearance: { current: () => undefined, subscribe: () => 0 },
        },
      }),
    ).toEqual(["home card appearance subscription stops"]);
    expect(
      await failed({
        recents: {
          ...b.recents,
          holder: { current: () => "mine", subscribe: () => () => {}, release: () => {} },
          statuses: () => 0,
        },
        appMenu: { entries: () => undefined },
      }),
    ).toEqual([
      "recents subscription stops",
      "recents holder reads and its subscription stops",
      "app menu entries are taken back",
    ]);
  });

  it("checks that tab sections answer each tab whole, refuse what they do not offer and end once", async () => {
    const b = bindings();
    const failed = async (tabSections: object) =>
      (await runPortKit({ ...b, tabSections }, { statedVersion: PORTS_VERSION }))
        .filter((r) => !r.ok)
        .map((r) => r.check);
    const some = fakeTabSections();
    some.set("performance", "after-overlay-level", "not-found");
    expect(await failed(some.port)).toEqual([]);
    expect(await failed(fakeTabSections("unsupported").port)).toEqual([]);
    const silent = { ...some.port, anchors: () => ({ anchors: [], reasons: {} }) };
    expect(await failed(silent)).toEqual([
      "tab sections answer every tab with a reason for each other anchor",
      "tab sections refuse an anchor they do not offer",
    ]);
    const taking = {
      ...some.port,
      add: () => ({ update: () => true, markReady() {}, remove() {} }),
    };
    expect(await failed(taking)).toEqual([
      "tab sections refuse an anchor they do not offer",
      "tab sections end a removed section once",
    ]);
    const telling = {
      ...some.port,
      add(section: QamSection) {
        const handle = some.port.add(section);
        const remove = () => {
          handle.remove();
          section.onStatus?.({ kind: "unavailable" });
        };
        return { ...handle, remove };
      },
    };
    expect(await failed(telling)).toEqual(["tab sections end a removed section once"]);
    expect(await failed({ ...some.port, onChange: () => undefined })).toEqual([
      "tabSections subscription stops",
    ]);
  });

  it("checks the art of the library's first app, each kind a list of addresses", async () => {
    const b = bindings();
    const art = (kinds: object) => {
      const library = Object.assign(fakeLibrary([{ appId: 7, name: "Seven" }]), {
        art: async () => kinds,
      });
      return runPortKit({ ...b, library }, { statedVersion: PORTS_VERSION });
    };
    const full = { portrait: ["p"], header: [], hero: [], logo: [], icon: [] };
    expect(kitPassed(await art(full))).toBe(true);
    const failedChecks = (await art({ portrait: "p" })).filter((r) => !r.ok);
    expect(failedChecks).toMatchObject([{ check: "library art lists each kind's addresses" }]);
  });

  it("checks the clock's time zone name only when the place gives one", async () => {
    const b = bindings();
    const zone = async (timeZoneName: () => string) => {
      const environment = { ...b.environment, clock: { ...b.environment.clock, timeZoneName } };
      const results = await runPortKit({ ...b, environment }, { statedVersion: PORTS_VERSION });
      return results.filter((r) => !r.ok).map((r) => r.check);
    };
    expect(await zone(() => "America/Recife")).toEqual([]);
    expect(await zone(() => "Not/AZone")).toEqual(["environment clock"]);
    expect(await zone(() => "")).toEqual(["environment clock"]);
  });

  it("checks the library folders and the Steam feature names when the place gives them", async () => {
    const b = bindings();
    const run = (more: object) =>
      runPortKit(
        { ...b, library: Object.assign(fakeLibrary([]), more) },
        { statedVersion: PORTS_VERSION },
      );
    const good = {
      folders: async () => [{ id: "0", name: "Internal", kind: "internal", mounted: true }],
      featureNames: () => ({ "2": "Single-player" }),
    };
    expect(kitPassed(await run(good))).toBe(true);
    const bad = await run({
      folders: async () => [{ id: 0, name: "Card", kind: "card", mounted: "yes" }],
      featureNames: () => ({ "2": 2 }),
    });
    expect(bad.filter((r) => !r.ok).map((r) => r.check)).toEqual([
      "library folders are named",
      "library feature names are texts",
    ]);
  });

  it("checks friends, a quick action, descriptions and the fields in use, never running the action", async () => {
    const b = bindings();
    let ran = 0;
    const run = (more: object) =>
      runPortKit(
        { ...b, library: Object.assign(fakeLibrary([{ appId: 7, name: "Seven" }]), more) },
        { statedVersion: PORTS_VERSION },
      );
    const good = await run({
      friends: () => ({
        playingNow: { "7": 2 },
        playedRecently: [7],
        lastPlayed: { "7": 1_790_000_000_000 },
      }),
      friendsIn: () => [{ avatar: "a" }, {}],
      quickAction: () => ({ kind: "install", run: () => ran++ }),
      descriptions: async () => ({ short: "A game." }),
      fieldsInUse: () => {},
    });
    expect(kitPassed(good)).toBe(true);
    expect(good.map((r) => r.check)).toEqual(
      expect.arrayContaining([
        "library friends count by app",
        "library friends in an app are a list",
        "library quick action has a kind and a run",
        "library descriptions are texts",
        "library takes the fields in use",
      ]),
    );
    expect(ran).toBe(0);
    const bad = await run({
      friends: () => ({ playingNow: { "7": "two" }, playedRecently: [7] }),
      friendsIn: () => "none",
      quickAction: () => ({ kind: "launch", run: () => ran++ }),
      descriptions: async () => ({ short: 1 }),
      fieldsInUse: () => {
        throw new Error("deaf");
      },
    });
    expect(bad.filter((r) => !r.ok).map((r) => r.check)).toEqual([
      "library friends count by app",
      "library friends in an app are a list",
      "library quick action has a kind and a run",
      "library descriptions are texts",
      "library takes the fields in use",
    ]);
    const times = (lastPlayed: object) =>
      run({ friends: () => ({ playingNow: {}, playedRecently: [], lastPlayed }) });
    for (const lastPlayed of [{ "7": 0 }, { "7": Number.NaN }, { seven: 1 }, [1]]) {
      const failed = (await times(lastPlayed)).filter((r) => !r.ok).map((r) => r.check);
      expect(failed).toEqual(["library friends count by app"]);
    }
    const noRun = await run({ quickAction: () => ({ kind: "play" }) });
    expect(noRun.filter((r) => !r.ok).map((r) => r.check)).toEqual([
      "library quick action has a kind and a run",
    ]);
  });

  it("checks that the languages of an app are tags read at once and that the lists end", async () => {
    const b = bindings();
    const apps = [
      { appId: 7, name: "Seven" },
      { appId: 8, name: "Eight" },
    ];
    const failed = async (languages: object) => {
      const library = Object.assign(fakeLibrary(apps), { languages });
      const results = await runPortKit({ ...b, library }, { statedVersion: PORTS_VERSION });
      return results.filter((r) => !r.ok).map((r) => r.check);
    };
    const lists = async () => {};
    const of = (appId: number) => (appId === 7 ? ["en", "pt-BR", "es-419"] : undefined);
    expect(await failed({ of, lists })).toEqual([]);
    const read = "library languages of an app are tags, never an empty list";
    expect(await failed({ of: (appId: number) => (appId === 8 ? [] : ["en"]), lists })).toEqual([
      read,
    ]);
    expect(await failed({ of: () => ["english"], lists })).toEqual([read]);
    expect(await failed({ of: async () => ["en"], lists })).toEqual([read]);
    expect(await failed({ of: () => Promise.reject(new Error("offline")), lists })).toEqual([read]);
    const rejecting = async () => {
      throw new Error("offline");
    };
    expect(await failed({ of, lists: rejecting })).toEqual([
      "library language lists settle once ended",
    ]);
  });

  it("asks the store nothing of the languages, and checks the client's language when given", async () => {
    const b = bindings();
    const asked: unknown[] = [];
    const languages = {
      of: () => undefined,
      lists: async (appIds: readonly number[], options: { signal?: AbortSignal }) => {
        asked.push([appIds, options.signal?.aborted]);
      },
    };
    const checked = (clientLanguage?: object) =>
      runPortKit(
        {
          ...b,
          library: Object.assign(fakeLibrary([]), { languages }),
          environment: { ...b.environment, clientLanguage },
        },
        { statedVersion: PORTS_VERSION },
      );
    const failed = async (clientLanguage?: object) =>
      (await checked(clientLanguage)).filter((r) => !r.ok).map((r) => r.check);
    const subscribe = () => () => {};
    expect(await failed()).toEqual([]);
    expect(asked).toEqual([[[], true]]);
    expect(await failed({ current: () => "pt-BR", subscribe })).toEqual([]);
    expect(await failed({ current: () => undefined, subscribe })).toEqual([]);
    const check = "environment client language is a tag and its subscription stops";
    expect(await failed({ current: () => "brazilian", subscribe })).toEqual([check]);
    expect(await failed({ current: () => "pt-BR", subscribe: () => undefined })).toEqual([check]);
  });

  it("checks the device's fields in use and that the column gives its tabs back", async () => {
    const b = bindings();
    const run = (device: object, tabs: () => unknown) =>
      runPortKit(
        {
          ...b,
          environment: {
            ...b.environment,
            device: { read: () => ({}), subscribe: () => () => {}, ...device },
          },
          sidecar: { tabs, subscribeOpen: () => () => {} },
        },
        { statedVersion: PORTS_VERSION },
      );
    const asked: unknown[] = [];
    const good = await run(
      { fieldsInUse: (fields: unknown) => asked.push(fields) },
      () => () => {},
    );
    expect(kitPassed(good)).toBe(true);
    expect(good.map((r) => r.check)).toEqual(
      expect.arrayContaining([
        "environment device takes the fields in use",
        "sidecar takes its tabs back",
      ]),
    );
    expect(asked).toEqual([[]]);
    const bad = await run(
      {
        fieldsInUse: () => {
          throw new Error("deaf");
        },
      },
      () => undefined,
    );
    expect(bad.filter((r) => !r.ok).map((r) => r.check)).toEqual([
      "environment device takes the fields in use",
      "sidecar takes its tabs back",
    ]);
  });

  it("checks the recent games, the screenshots, the recents row and the keyboard when given", async () => {
    const b = bindings();
    const run = (library: object, home: object, input: object) =>
      runPortKit(
        {
          ...b,
          library: Object.assign(fakeLibrary([]), library),
          home: { mount: () => ({ ready() {}, remove() {} }), ...home },
          input: { subscribe: () => () => {}, ...input },
        },
        { statedVersion: PORTS_VERSION },
      );
    const good = await run(
      {
        recent: async () => [10, 20],
        screenshots: async () => [{ appId: 10, address: "shot:10" }],
      },
      { recentsRow: () => [10], overlay: () => undefined },
      { keyboard: { show() {}, hide() {}, take: () => () => {} } },
    );
    expect(kitPassed(good)).toBe(true);
    const bad = await run(
      {
        recent: async () => ["10"],
        screenshots: async () => Array.from({ length: 31 }, (_, i) => ({ appId: i, address: "" })),
      },
      { recentsRow: () => "10" },
      { keyboard: { show() {} } },
    );
    expect(bad.filter((r) => !r.ok).map((r) => r.check)).toEqual([
      "library recent games are app ids",
      "library screenshots have an app and an address",
      "home recents row lists app ids",
      "input keyboard shows and hides",
    ]);
  });
});

describe("the port kit on the screens' ports", () => {
  const failed = async (over: object) =>
    (await runPortKit({ ...bindings(), ...over }, { statedVersion: PORTS_VERSION }))
      .filter((r) => !r.ok)
      .map((r) => r.check);

  it("passes ports that give back what they take, and leaves nothing put", async () => {
    const b = bindings();
    const results = await runPortKit(b, { statedVersion: PORTS_VERSION });
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.map((r) => r.check)).toEqual(
      expect.arrayContaining([
        "ui gives its components and React",
        "quick access takes its panel back",
        "quickAccess subscription stops",
        "pages take a registration back",
        "notifications log at each level",
        "host page lists only its own pages",
      ]),
    );
    expect(b.panels.size).toBe(0);
    expect(b.routes.size).toBe(0);
  });

  it("fails each port that does not", async () => {
    const ports = screenPorts();
    expect(await failed({ ui: { components: {}, react: {} } })).toEqual([
      "ui gives its components and React",
    ]);
    expect(await failed({ quickAccess: { ...ports.quickAccess, panel: () => undefined } })).toEqual(
      ["quick access takes its panel back"],
    );
    expect(await failed({ pages: { ...ports.pages, register: () => "removed" } })).toEqual([
      "pages take a registration back",
    ]);
    const log = { ...ports.notifications.log, warn: undefined };
    expect(await failed({ notifications: { toast: () => {}, log } })).toEqual([
      "notifications log at each level",
    ]);
    expect(await failed({ hostPage: { open: () => {}, pages: ["settings"] } })).toEqual([
      "host page lists only its own pages",
    ]);
  });
});

describe("the Network and Coexistence fakes", () => {
  const store = "https://store.steampowered.com/api/appdetails?appids=10";

  it("answer a request whatever its status, and tell each failure apart", async () => {
    const moved = "https://store.steampowered.com/moved";
    const network = fakeNetwork({
      [store]: { status: 429, headers: { "retry-after": "60" }, body: "" },
      [moved]: { status: 302, headers: {}, body: "" },
      "https://store.steampowered.com/offline": "offline",
      "https://store.steampowered.com/slow": "timed-out",
    });
    expect(await network.request({ address: store })).toMatchObject({ status: 429 });
    expect(await network.request({ address: moved })).toMatchObject({ status: 302 });
    const reasons = await Promise.all(
      ["offline", "slow", "broken"].map((path) =>
        network
          .request({ address: `https://store.steampowered.com/${path}` })
          .catch((error: NetworkError) => error.reason),
      ),
    );
    expect(reasons).toEqual(["offline", "timed-out", "failed"]);
  });

  it("refuse another host and plain HTTP without sending them", async () => {
    const network = fakeNetwork();
    for (const address of ["https://example.invalid/", "http://store.steampowered.com/"])
      await expect(network.request({ address })).rejects.toMatchObject({ reason: "refused" });
    expect(network.sent).toEqual([]);
  });

  it("give the wishlist in its order, or fail as a request does", async () => {
    expect(await fakeNetwork({}, [30, 10, 20]).wishlist?.()).toEqual([30, 10, 20]);
    await expect(fakeNetwork({}, "offline").wishlist?.()).rejects.toBeInstanceOf(NetworkError);
    expect(fakeNetwork().wishlist).toBeUndefined();
  });

  it("publish this copy in place of the one before, never among the others", () => {
    const copies = fakeCoexistence();
    const heard: number[] = [];
    copies.subscribe(() => heard.push(copies.others().length));
    copies.publish({ edition: "one", version: "3.5.0", acts: false });
    const withdraw = copies.publish({ edition: "one", version: "3.5.0", acts: true });
    expect(copies.own()).toMatchObject({ acts: true });
    const leave = copies.arrive({ edition: "two", version: "3.4.2", acts: true });
    expect(copies.others()).toEqual([{ edition: "two", version: "3.4.2", acts: true }]);
    leave();
    withdraw();
    expect(copies.own()).toBeUndefined();
    expect(heard).toEqual([1, 0]);
  });
});

describe("the port kit on the Network, Coexistence and Backend", () => {
  const kitFor = (over: object) =>
    runPortKit({ ...bindings(), ...over }, { statedVersion: PORTS_VERSION });
  const failedOf = async (over: object) =>
    (await kitFor(over)).filter((r) => !r.ok).map((r) => r.check);

  it("passes a Network that refuses a host off its list and a Coexistence of others only", async () => {
    const results = await kitFor({
      network: fakeNetwork({}, [10, 20]),
      coexistence: fakeCoexistence(),
      backend: { call: async () => undefined },
    });
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.map((r) => r.check)).toEqual(
      expect.arrayContaining([
        "network refuses a host off its list",
        "network wishlist gives app ids",
        "coexistence never lists this copy among the others",
        "coexistence subscription stops",
      ]),
    );
  });

  it("fails a Network that sends anything, a wishlist of names and a copy among the others", async () => {
    const copies = fakeCoexistence();
    const listing = {
      ...copies,
      others: () => [...copies.others(), ...(copies.own() ? [copies.own()] : [])],
    };
    expect(
      await failedOf({
        network: {
          request: async () => ({ status: 200, headers: {}, body: "" }),
          wishlist: async () => ["Alpha"],
        },
        coexistence: listing,
      }),
    ).toEqual([
      "network refuses a host off its list",
      "network wishlist gives app ids",
      "coexistence never lists this copy among the others",
    ]);
  });

  it("fails a refusal that is not told as one, and a backend event that never stops", async () => {
    expect(
      await failedOf({
        network: { request: async () => Promise.reject(new NetworkError("offline")) },
        backend: { call: async () => undefined, on: () => undefined },
      }),
    ).toEqual(["backend event subscription stops", "network refuses a host off its list"]);
  });
});
