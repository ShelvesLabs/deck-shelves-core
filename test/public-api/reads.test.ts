import type { DeckShelvesIntegration, DeckShelvesPublicAPI } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { activate } from "../../src/activation";
import type { AppArt, EnvironmentPort, SystemName } from "../../src/ports";
import type { SettingsDocument } from "../../src/settings/model";
import { manualEnvironment } from "../support/fakes";
import { fakeHost } from "../support/host";
import { fakeLibrary } from "../support/library";

type Doc = Record<string, unknown>;

const RANGE = ">=5.0.0-0 <6.0.0";

const settle = () => new Promise((done) => setTimeout(done, 0));

function documentOf(initial: Doc) {
  let doc = initial;
  const heard = new Set<() => void>();
  return {
    current: () => doc as SettingsDocument,
    subscribe(listener: () => void) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
    set(next: Doc) {
      doc = next;
      for (const listener of [...heard]) listener();
    },
    get listeners() {
      return heard.size;
    },
  };
}

// A Library whose art answers when the test says, counting its asks and its listeners.
function slowLibrary() {
  const library = fakeLibrary([]);
  const waiting = new Map<number, (art: AppArt) => void>();
  const counts = { asks: 0, listeners: 0 };
  const subscribe = library.subscribe.bind(library);
  Object.assign(library, {
    art(appId: number) {
      counts.asks += 1;
      return new Promise<AppArt>((done) => waiting.set(appId, done));
    },
    subscribe(listener: Parameters<typeof subscribe>[0]) {
      counts.listeners += 1;
      const stop = subscribe(listener);
      return () => {
        counts.listeners -= 1;
        stop();
      };
    },
  });
  const answer = async (appId: number, art: AppArt) => {
    waiting.get(appId)?.(art);
    await settle();
  };
  return { library, counts, answer };
}

function start(o: { doc?: Doc; environment?: EnvironmentPort; locale?: string } = {}) {
  const document = documentOf(o.doc ?? {});
  const slow = slowLibrary();
  const environment = o.environment ?? manualEnvironment();
  const core = activate({
    host: fakeHost(),
    environment,
    library: slow.library,
    document,
    journal: { records: [], next: 1 },
    contractVersion: "5.0.0",
    pluginVersion: "3.5.0",
    locale: o.locale,
  });
  const api = core.runtime.global.api as DeckShelvesPublicAPI;
  return { core, api, document, ...slow };
}

const integration = (name: string, more: Partial<DeckShelvesIntegration> = {}) =>
  ({ name, apiRange: RANGE, onMount() {}, ...more }) as DeckShelvesIntegration;

const art = (tag: string): AppArt => ({
  portrait: [`${tag}/portrait`],
  header: [`${tag}/header`],
  hero: [`${tag}/hero`],
  logo: [`${tag}/logo`],
  icon: [`${tag}/icon`],
});

// An Environment port with a system and a locale, each when given.
const withPort = (system?: SystemName, locale?: string): EnvironmentPort => ({
  ...manualEnvironment(),
  ...(system ? { system } : {}),
  ...(locale ? { locale: { current: () => locale, subscribe: () => () => {} } } : {}),
});

describe("the public API's reads", () => {
  it("start nothing until a plugin reads, and a subscription ends what it started", () => {
    const env = manualEnvironment();
    const h = start({ environment: env });
    const counts = () => ({
      timers: env.pending,
      library: h.counts.listeners,
      document: h.document.listeners,
    });
    const before = counts();
    h.api.listTriggerCatalog();
    h.api.listShelfTemplates();
    h.api.listShortcuts();
    h.api.listKeyboardShortcuts();
    h.api.getFocusedCard();
    h.api.getIntegrations();
    h.api.getEnvironment();
    h.api.registerTranslations("en", { "acme.title": "Acme" });
    expect(counts()).toEqual(before);
    h.api.getAssetUrls(7, "hero");
    expect(h.counts.listeners).toBe(before.library + 1);
    const stops = [h.api.subscribeFocusedCard(() => {}), h.api.subscribeIntegrations(() => {})];
    expect(h.document.listeners).toBe(before.document + 1);
    for (const stop of stops) stop();
    expect(counts()).toEqual({ ...before, library: before.library + 1 });
  });

  it("list the rule kinds and the templates as copies of the screens' tables", () => {
    const { api } = start();
    const kinds = api.listTriggerCatalog();
    expect(kinds).toHaveLength(25);
    expect(new Set(kinds.map((k) => k.category)).size).toBe(8);
    expect(kinds[0]).toEqual({
      kind: "timeWindow",
      category: "time",
      categoryTitleKey: "visibility_cat_time",
      defaults: { start: 9, end: 17 },
      invertible: false,
    });
    expect(kinds.find((k) => k.kind === "gameRunning")).toEqual({
      kind: "gameRunning",
      category: "session",
      categoryTitleKey: "visibility_cat_session",
      invertible: true,
    });
    const templates = api.listShelfTemplates();
    expect(templates).toHaveLength(26);
    expect(templates[0]).toEqual({
      id: "favorites",
      titleKey: "template_favorites",
      category: "status",
      requiresOnline: false,
      source: { type: "tab", tab: "favorites" },
    });
    const online = templates.filter((t) => t.requiresOnline);
    expect(online.map((t) => t.id)).toEqual([
      "my_language_audio",
      "my_language_subtitles",
      "wishlist",
      "wishlist_on_sale",
      "free_wishlist",
      "free_now",
    ]);
    expect(templates.slice(0, 20).every((t) => !t.requiresOnline)).toBe(true);
    expect(templates[19]?.id).toBe("my_language");
    expect(templates.flatMap((t) => (t.defaultSort ? [t.defaultSort] : []))).toEqual([
      "discount_high",
      "original_price_high",
      "original_price_high",
    ]);

    (kinds[0]?.defaults as Doc).start = 1;
    (templates[0]?.source as Doc).tab = "changed";
    expect(api.listTriggerCatalog()[0]?.defaults).toEqual({ start: 9, end: 17 });
    expect(api.listShelfTemplates()[0]?.source).toEqual({ type: "tab", tab: "favorites" });
  });

  it("list the shortcuts: the saved controller ones even when off, the keys as the bindings give them", () => {
    const { api } = start({
      doc: {
        buttonBindings: {
          cardQuickLaunch: "L4",
          navSearch: "L2+R2",
          navSideNav: "",
          navSidecarClose: "R5",
        },
        buttonBindingsDisabled: ["navSidecarClose"],
        cardActionShortcutsEnabled: false,
        keyboardBindings: { navSearch: "KeyF", navSidecarOpen: null, cardQuickLaunch: "KeyQ" },
      },
    });
    expect(api.listShortcuts()).toEqual([
      { action: "cardHideRemove", defaultCombo: "X", combo: "X" },
      { action: "cardHighlightToggle", defaultCombo: "Y", combo: "Y" },
      { action: "cardQuickLaunch", defaultCombo: "VIEW", combo: "L4" },
      { action: "navSearch", defaultCombo: "L1+R1", combo: "L2+R2" },
      { action: "navSideNav", defaultCombo: "L1+L1", combo: "L1+L1" },
      {
        action: "navSidecarOpen",
        defaultCombo: "DPAD_RIGHT+DPAD_RIGHT",
        combo: "DPAD_RIGHT+DPAD_RIGHT",
      },
      { action: "navSidecarClose", defaultCombo: "DPAD_LEFT", combo: "R5" },
    ]);
    expect(api.listKeyboardShortcuts()).toEqual([
      { action: "cardHideRemove", combo: null },
      { action: "cardHighlightToggle", combo: null },
      { action: "cardQuickLaunch", combo: null },
      { action: "navSearch", combo: "KeyF" },
      { action: "navSideNav", combo: null },
      { action: "navSidecarOpen", combo: null },
      { action: "navSidecarClose", combo: null },
    ]);
  });

  it("give the focused card at once and at each change, never the same twice in a row", () => {
    const { core, api } = start();
    const heard: unknown[] = [];
    const stop = api.subscribeFocusedCard((card) => heard.push(card));
    core.focusedCard.set({ appid: 101, shelfId: "a" });
    core.focusedCard.set({ appid: 101, shelfId: "a" });
    core.focusedCard.set({ appid: 102, shelfId: "b" });
    const late: unknown[] = [];
    api.subscribeFocusedCard((card) => late.push(card));
    api.subscribeFocusedCard(() => {
      throw new Error("a plugin's own failure");
    });
    core.focusedCard.set(null);
    expect(heard).toEqual([null, { appid: 101, shelfId: "a" }, { appid: 102, shelfId: "b" }, null]);
    expect(late).toEqual([{ appid: 102, shelfId: "b" }, null]);
    expect(api.getFocusedCard()).toBeNull();
    stop();
    core.focusedCard.set({ appid: 103, shelfId: "a" });
    expect(heard).toHaveLength(4);
    expect(api.getFocusedCard()).toEqual({ appid: 103, shelfId: "a" });
  });

  it("answer the art the core holds, asking the port once since its last change", async () => {
    const h = start();
    expect(h.api.getAssetUrls(7, "hero")).toEqual([]);
    expect(h.api.getAssetUrls(7, "portrait")).toEqual([]);
    expect(h.counts.asks).toBe(1);
    await h.answer(7, art("first"));
    const kinds = ["hero", "heroBlur", "portrait", "landscape", "logo", "icon", "storeBackground"];
    expect(kinds.map((kind) => h.api.getAssetUrls(7, kind as "hero"))).toEqual([
      ["first/hero"],
      [],
      ["first/portrait"],
      ["first/header"],
      ["first/logo"],
      ["first/icon"],
      [],
    ]);
    expect(h.api.getAssetUrls(7, "constructor" as "hero")).toEqual([]);
    expect(h.counts.asks).toBe(1);

    h.library.change([7]);
    expect(h.api.getAssetUrls(7, "hero")).toEqual(["first/hero"]);
    expect(h.api.getAssetUrls(7, "hero")).toEqual(["first/hero"]);
    expect(h.counts.asks).toBe(2);
    await h.answer(7, art("second"));
    expect(h.api.getAssetUrls(7, "hero")).toEqual(["second/hero"]);
  });

  it("answer no art where the place has no art member", () => {
    const core = activate({
      host: fakeHost(),
      environment: manualEnvironment(),
      library: fakeLibrary([]),
      journal: { records: [], next: 1 },
      contractVersion: "5.0.0",
    });
    expect(core.runtime.global.api.getAssetUrls(7, "hero")).toEqual([]);
  });

  it("list the registered integrations by name, and tell only a list that changed", async () => {
    const h = start();
    const g = h.core.runtime.global;
    g.register(
      integration("acme", {
        onMount(api) {
          api.registerTranslations("en", { integration_acme: "Acme Ratings" });
        },
      }),
    );
    g.register(integration("bravo"));
    g.register({ name: "old", onMount() {} } as DeckShelvesIntegration);
    g.register(integration("bravo"));
    await settle();
    expect(h.api.getIntegrations()).toEqual([
      { id: "acme", displayName: "Acme Ratings", installed: true, enabled: true, status: "ready" },
      { id: "bravo", displayName: "bravo", installed: true, enabled: true, status: "ready" },
      { id: "old", displayName: "old", installed: false, enabled: true, status: "absent" },
    ]);

    const heard: { id: string; enabled: boolean }[][] = [];
    h.api.subscribeIntegrations((list) =>
      heard.push(list.map(({ id, enabled }) => ({ id, enabled }))),
    );
    h.document.set({ integrationsEnabled: { bravo: false } });
    expect(heard.at(-1)?.[1]).toEqual({ id: "bravo", enabled: false });
    g.register(integration("charlie"));
    await settle();
    expect(heard).toHaveLength(2);
    expect(heard[1]?.map((e) => e.id)).toEqual(["acme", "bravo", "old", "charlie"]);
    h.document.set({ integrationsEnabled: { bravo: false }, lightModeEnabled: true });
    expect(heard).toHaveLength(2);
  });

  it("keep the first text a language tag gets for a key, and leave out what is not text", () => {
    const { core, api } = start();
    api.registerTranslations("PT-br", { "acme.title": "Título", "acme.count": 3 } as never);
    api.registerTranslations("pt-BR", { "acme.title": "Outro", "acme.more": "Mais" });
    api.registerTranslations(5 as never, { "acme.title": "Five" });
    api.registerTranslations("en", null as never);
    expect(core.texts.find("pt-BR", "acme.title")).toBe("Título");
    expect(core.texts.find("pt-BR", "acme.more")).toBe("Mais");
    expect(core.texts.find("pt-BR", "acme.count")).toBeUndefined();
  });

  it("tell the place's system and locale, then the start's, then English", () => {
    const read = (environment: EnvironmentPort, locale?: string) =>
      start({ environment, locale }).api.getEnvironment();
    expect(read(withPort("steamos", "pt-BR"), "fr-FR")).toEqual({
      pluginVersion: "3.5.0",
      apiVersion: 5,
      contractVersion: "5.0.0",
      locale: "pt-BR",
      isGamepadUi: true,
      os: "SteamOS",
    });
    const systems: SystemName[] = ["linux", "windows", "macos"];
    expect(systems.map((s) => read(withPort(s)).os)).toEqual(["Linux", "Windows", "macOS"]);
    expect("os" in read(withPort())).toBe(false);
    expect(read(withPort(), "fr-FR").locale).toBe("fr-FR");
    expect(read(withPort()).locale).toBe("en-US");
  });

  it("tell a subscription of the document only an answer that changed", () => {
    const shelf = { id: "a", title: "A", enabled: true, source: { type: "tab", tab: "favorites" } };
    const h = start({ doc: { shelves: [shelf] } });
    const shelves: unknown[] = [];
    const snapshots: unknown[] = [];
    h.api.subscribeShelves((list) => shelves.push(list));
    h.api.subscribeSettingsSnapshot((snapshot) => snapshots.push(snapshot));
    h.document.set({ shelves: [shelf], cardSize: "large" });
    h.document.set({ shelves: [{ ...shelf, title: "B" }], cardSize: "large" });
    h.document.set({ shelves: [{ ...shelf, title: "B" }], lightModeEnabled: true });
    expect(shelves).toHaveLength(1);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({ lightModeEnabled: true });
  });

  it("answer the two lists from the document's shelves, and tell each list's subscription alone", () => {
    const source = { type: "tab", tab: "favorites" };
    const shelf = { id: "a", title: "A", enabled: true, limit: 5, source };
    const smart = {
      id: "m",
      title: "M",
      hidden: true,
      mode: "quick_play",
      smartParams: { maxMinutes: 20 },
      condition: { filter: "installed" },
      sort: ["playtime"],
      visibleHours: [{ start: 9, end: 17 }],
    };
    const twin = { id: "a", mode: "on_deck" };
    const h = start({ doc: { shelves: [shelf], smartShelves: [smart, twin] } });
    expect(h.api.getShelves()).toEqual([
      { id: "a", title: "A", enabled: true, hidden: false, source, limit: 5 },
    ]);
    expect(h.api.getSmartShelves()).toEqual([
      {
        id: "m",
        title: "M",
        mode: "quick_play",
        enabled: true,
        hidden: true,
        sort: ["playtime"],
        smartParams: { maxMinutes: 20 },
      },
      { id: "a", title: "", mode: "on_deck", enabled: true, hidden: false },
    ]);
    h.document.set({
      shelves: [{ ...shelf, unlimited: true }],
      smartShelves: [{ ...smart, unlimited: false }],
    });
    expect(h.api.getShelves()[0]).toMatchObject({ limit: 5, unlimited: true });
    expect(h.api.getSmartShelves()[0].unlimited).toBe(false);
    h.document.set({ shelves: [shelf], smartShelves: [smart, twin] });
    const told = { shelves: 0, smart: 0 };
    h.api.subscribeShelves(() => told.shelves++);
    h.api.subscribeSmartShelves(() => told.smart++);
    const renamed = { ...shelf, title: "B" };
    h.document.set({ shelves: [renamed], smartShelves: [smart, twin] });
    expect(told).toEqual({ shelves: 1, smart: 0 });
    h.document.set({ shelves: [renamed], smartShelves: [{ ...smart, title: "N" }, twin] });
    expect(told).toEqual({ shelves: 1, smart: 1 });
    h.document.set({ shelves: [renamed], smartShelves: [{ ...smart, title: "N" }, twin, null] });
    expect(told).toEqual({ shelves: 1, smart: 1 });
  });
});
