import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { kitPassed, runPortKit } from "../src/port-kit";
import { incomplete, PORTS, PORTS_VERSION, unavailable } from "../src/port-set";
import type { InputEvent } from "../src/ports";
import { startCore } from "../src/start";
import { manualEnvironment, memoryStorage } from "./support/fakes";
import { fakeHost } from "./support/host";
import { fakeLibrary } from "./support/library";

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
  };
}

describe("the port set", () => {
  it("declares the 24 ports, Lifecycle and Environment required", () => {
    expect(Object.keys(PORTS)).toHaveLength(24);
    const required = Object.entries(PORTS)
      .filter(([, rule]) => "required" in rule)
      .map(([name]) => name);
    expect(required).toEqual(["lifecycle", "environment"]);
  });

  it("lists what an edition left out, apart from what it must fill", () => {
    const b = bindings();
    expect(unavailable(b)).toContain("ui");
    expect(unavailable(b)).toContain("library.openApp");
    expect(incomplete(b)).toEqual([]);
    expect(incomplete({ ...b, lifecycle: undefined })).toEqual(["lifecycle"]);
    expect(unavailable(b)).toEqual(expect.arrayContaining(["sidecar.open", "sidecar.close"]));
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

  it("fails another major, a missing Lifecycle, a writing Earlier records and an id that changes", async () => {
    const b = bindings();
    const failed = async (over: object, statedVersion = PORTS_VERSION, again?: () => object) =>
      (await runPortKit({ ...b, ...over }, { statedVersion, again }))
        .filter((r) => !r.ok)
        .map((r) => r.check);
    expect(await failed({}, "2.0.0")).toEqual(["ports version"]);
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
      folders: async () => [{ id: 0, name: "Card", kind: "sd", mounted: "yes" }],
      featureNames: () => ({ "2": 2 }),
    });
    expect(bad.filter((r) => !r.ok).map((r) => r.check)).toEqual([
      "library folders are named",
      "library feature names are texts",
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
