// The Home area drawn in a DOM over the kit's fakes: a Home port that records the area it gets, a
// Library with art, friends and quick actions, and a focus target that keeps the props it was
// handed, so a test can press any button on a card.
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type {
  AppArt,
  AppDescriptions,
  AppEvent,
  CardAppearance,
  FriendInApp,
  HomeOverlayOptions,
  IdleTimeouts,
  InputEvent,
  LibraryApp,
  OverlayClosed,
  OverlayFocus,
  QuickAction,
  Screenshot,
  SystemName,
} from "../../src/ports";
import { type ScreensOptions, screens } from "../../src/presentation";
import { parseSettings } from "../../src/settings/model";
import { startCore } from "../../src/start";
import { recordingLog, scriptedBackend } from "./fakes";
import { fakeHost } from "./host";
import { kit } from "./kit";
import { fakeLibrary } from "./library";
import { settled } from "./settle";
import type { Doc } from "../../src/settings/values";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

export const CODES = {
  OK: 0,
  CANCEL: 1,
  SECONDARY: 2,
  OPTIONS: 3,
  BUMPER_LEFT: 4,
  BUMPER_RIGHT: 5,
  TRIGGER_LEFT: 6,
  TRIGGER_RIGHT: 7,
  DIR_UP: 8,
  DIR_DOWN: 9,
  DIR_LEFT: 10,
  DIR_RIGHT: 11,
  SELECT: 12,
  START: 13,
} as const;

type Handler = (event?: unknown) => unknown;

/** The props a focus target is handed: the card's handlers and footer texts, and the rest as given. */
export interface Handed {
  [key: string]: unknown;
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  role?: React.AriaRole;
  ref?: React.Ref<HTMLDivElement>;
  onActivate?: Handler;
  onButtonDown?: Handler;
  onCancelButton?: Handler;
  onOptionsButton?: Handler;
  onSecondaryButton?: Handler;
}

const handed = new WeakMap<Element, Handed>();

function FocusTarget(props: Handed) {
  const { children, className, style, role, ref } = props;
  const dom = Object.fromEntries(
    Object.entries(props).filter(
      ([k]) =>
        k.startsWith("data-") ||
        k.startsWith("aria-") ||
        k === "onFocus" ||
        k === "onBlur" ||
        k === "onContextMenu",
    ),
  );
  return (
    <div
      ref={(el) => {
        if (el) handed.set(el, props);
        if (typeof ref === "function") ref(el);
        else if (ref) ref.current = el;
      }}
      className={className}
      style={style}
      role={role}
      {...dom}
    >
      {children}
    </div>
  );
}

/** The place's focus components, as a test binds them. */
export const hostComponents = { focus: { FocusTarget, buttonCodes: CODES } };

/** What the place's focus target got for an element: its handlers and footer texts. */
export const focusProps = (el: Element): Handed => handed.get(el) ?? {};

/** Focus on an element: through the place's own focus when it hears it, else the DOM's. */
export function focusOn(el: Element) {
  const props = focusProps(el);
  if (typeof props.onGamepadFocus === "function") props.onGamepadFocus();
  else el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
}

/** A press of a button by name on a card, through the props the place got. */
export function pressOn(el: Element, button: keyof typeof CODES) {
  const props = focusProps(el);
  const event = { detail: { button: CODES[button] }, preventDefault() {}, stopPropagation() {} };
  if (button === "OK") props.onActivate?.(event);
  else props.onButtonDown?.(event);
}

/** `count` installed games, "Game 01" up, ids from 101. */
export function games(count: number, more: (i: number) => Partial<LibraryApp> = () => ({})) {
  return Array.from(
    { length: count },
    (_, i): LibraryApp => ({
      appId: 101 + i,
      name: `Game ${String(i + 1).padStart(2, "0")}`,
      kind: "game",
      installed: true,
      ...more(i),
    }),
  );
}

export const byName = (id: string, fields: Doc = {}): Doc => ({
  id,
  title: id.toUpperCase(),
  enabled: true,
  source: { type: "filter", filter: { condition: { filter: "installed" } } },
  sort: "alphabetical",
  ...fields,
});

export interface HomeOptions {
  readonly apps?: LibraryApp[];
  readonly appearance?: CardAppearance;
  readonly system?: SystemName;
  readonly family?: string;
  readonly friends?: Record<number, FriendInApp[]>;
  readonly quick?: Record<number, QuickAction["kind"]>;
  readonly noHome?: boolean;
  readonly safeMode?: boolean;
  readonly libraryLoaded?: boolean;
  readonly ports?: Doc;
  /** The place never draws the area. */
  readonly noDraw?: boolean;
  /** A Home port that opens the overlay. */
  readonly overlay?: boolean;
  /** A Home port with a top of the Home above the recents row. */
  readonly top?: boolean;
  /** A Home port with a layer over the client's focus ring. */
  readonly aboveFocus?: boolean;
  /** A Home port that tells when something of the client's lies over the Home. */
  readonly covered?: boolean;
  /** The apps the client's recents row shows. */
  readonly recentsRow?: number[];
  /** The client's recent games and the user's screenshots, through the library. */
  readonly recent?: number[];
  readonly screenshots?: Screenshot[];
  /** An Input port, with the on-screen keyboard unless `"no-keyboard"`. */
  readonly input?: true | "no-keyboard";
  /** A Client settings port with these idle timeouts. */
  readonly idle?: IdleTimeouts;
  readonly appEvents?: boolean;
  /** Every app has a logo. */
  readonly logos?: boolean;
  /** The Library port's descriptions, in place of a short text for every app. */
  readonly descriptions?: (appId: number) => Promise<AppDescriptions>;
  /** The Library port's art, in place of one address of each kind for every app. */
  readonly art?: (appId: number) => Promise<AppArt>;
  /** The edition's options of the screens, its places among them. */
  readonly screens?: ScreensOptions;
}

// One address of each kind for every app, unless the test gives its own art.
const artFor = (options: HomeOptions) =>
  options.art ??
  ((appId: number): Promise<AppArt> =>
    Promise.resolve({
      portrait: [`art:${appId}/portrait`],
      header: [`art:${appId}/header`],
      hero: [`art:${appId}/hero`],
      logo: options.logos ? [`art:${appId}/logo`] : [],
      icon: [`art:${appId}/icon`],
    }));

export interface OpenedOverlay extends HomeOverlayOptions {
  open: boolean;
  /** How it was closed by the plugin: its focus, or null without one. */
  closedWith?: OverlayFocus | null;
}

interface Placed {
  content: () => unknown;
  ready: boolean;
  removed: boolean;
  failed: (d: string) => void;
}

// A Home port's top of the Home, when the test asks for one, keeping what the plugin puts there.
const topOfHome = (on: boolean | undefined, tops: Placed[]) =>
  on
    ? {
        mountTop: (content: () => unknown, failed: (detail: string) => void) =>
          placed(tops, content, failed),
      }
    : {};

// A Home port's layer over the focus ring, when the test asks for one.
const layerOverRing = (on: boolean | undefined, layers: Placed[]) =>
  on
    ? {
        aboveFocus: (content: () => unknown, failed: (detail: string) => void) =>
          placed(layers, content, failed),
      }
    : {};

// What a Home port says of the client covering the Home, which the test sets.
function clientCover() {
  let on = false;
  const heard = new Set<() => void>();
  return {
    reading: {
      current: () => on,
      subscribe(listener: () => void) {
        heard.add(listener);
        return () => heard.delete(listener);
      },
    },
    set(next: boolean) {
      on = next;
      for (const listener of [...heard]) listener();
    },
  };
}

const coverOver = (on: boolean | undefined, cover: ReturnType<typeof clientCover>) =>
  on ? { covered: cover.reading } : {};

function placed(tops: Placed[], content: () => unknown, failed: (detail: string) => void) {
  const one = { content, ready: false, removed: false, failed };
  tops.push(one);
  return {
    ready: () => {
      one.ready = true;
    },
    remove: () => {
      one.removed = true;
    },
  };
}

export async function drawHome(fields: Doc, options: HomeOptions = {}) {
  const k = kit();
  const written: Doc[] = [];
  const file = parseSettings(fields).document;
  const backend = scriptedBackend({
    get_settings: () => ({ ok: true, state: written.at(-1) ?? file, rev: written.length + 1 }),
    set_settings: ({ settings }) => {
      written.push(settings as Doc);
      return true;
    },
    keep_account_salt: ({ salt }) => ({ salt }),
    create_safety_snapshot: () => ({ ok: true, backups: [] }),
    create_backup: () => ({ ok: true, backups: [] }),
    earlier_import_marker: () => undefined,
    was_settings_recovered: () => false,
  });
  const calls: string[] = [];
  const fake = fakeLibrary(options.apps ?? games(30), {}, options.libraryLoaded ?? true);
  const library = Object.assign(fake, {
    art: artFor(options),
    ...(options.recent ? { recent: async () => options.recent ?? [] } : {}),
    ...(options.screenshots ? { screenshots: async () => options.screenshots ?? [] } : {}),
    openApp: (appId: number) => calls.push(`open ${appId}`),
    openSource: (_source: unknown, title: string) => calls.push(`source ${title}`),
    friendsIn: (appId: number) => options.friends?.[appId] ?? [],
    descriptions: options.descriptions ?? (async (appId: number) => ({ short: `About ${appId}` })),
    quickAction: (appId: number): QuickAction | undefined => {
      const kind = options.quick?.[appId];
      return kind ? { kind, run: () => calls.push(`${kind} ${appId}`) } : undefined;
    },
  });
  let areas: Placed[] = [];
  const tops: Placed[] = [];
  const layers: Placed[] = [];
  const cover = clientCover();
  let appearance = options.appearance;
  const appearanceHeard = new Set<() => void>();
  const blocks: string[] = [];
  const hidden = new Set<string>();
  const rebuilt = new Set<() => void>();
  const nav: string[] = [];
  const overlays: OpenedOverlay[] = [];
  let menusOpen = false;
  let clientSaver = false;
  const inputHeard = new Set<(event: InputEvent) => void>();
  const appHeard = new Set<(event: AppEvent) => void>();
  const keyHeard = new Set<(key: string) => void>();
  const idleWrites: IdleTimeouts[] = [];
  let idle = options.idle;
  const home = {
    ...(options.overlay
      ? {
          overlay(opened: HomeOverlayOptions) {
            const record: OpenedOverlay = { ...opened, open: true };
            for (const earlier of overlays) earlier.open = false;
            overlays.push(record);
            return {
              close(focus?: OverlayFocus) {
                if (!record.open) return;
                record.open = false;
                record.closedWith = focus ?? null;
              },
            };
          },
        }
      : {}),
    ...(options.recentsRow ? { recentsRow: () => options.recentsRow ?? [] } : {}),
    ...topOfHome(options.top, tops),
    ...layerOverRing(options.aboveFocus, layers),
    ...coverOver(options.covered, cover),
    hideNative(block: string) {
      hidden.add(block);
      blocks.push(`hide ${block}`);
      return () => {
        hidden.delete(block);
        blocks.push(`show ${block}`);
      };
    },
    subscribeRebuilt(listener: () => void) {
      rebuilt.add(listener);
      return () => rebuilt.delete(listener);
    },
    mount(content: () => unknown, failed: (detail: string) => void) {
      const area = { content, ready: false, removed: false, failed };
      areas = [...areas, area];
      return {
        ready: () => {
          area.ready = true;
        },
        remove: () => {
          area.removed = true;
        },
      };
    },
    cardAppearance: {
      current: () => appearance,
      subscribe(listener: () => void) {
        appearanceHeard.add(listener);
        return () => appearanceHeard.delete(listener);
      },
    },
  };
  let readings: Doc = { family: options.family };
  const readingsHeard = new Set<() => void>();
  const environment = {
    ...k.bindings.environment,
    ...(options.system ? { system: options.system } : {}),
    device: {
      read: () => readings,
      subscribe(listener: () => void) {
        readingsHeard.add(listener);
        return () => readingsHeard.delete(listener);
      },
    },
  };
  const bindings = {
    ...k.bindings,
    lifecycle: { activationId: "a1", ...(options.safeMode ? { safeMode: true } : {}) },
    environment,
    backend,
    library,
    ui: {
      components: hostComponents,
      react: React,
    },
    notifications: { toast: () => {}, log: recordingLog() },
    appMenu: {
      openForCard: (appId: number, shelfId: string) => {
        calls.push(`menu ${appId} ${shelfId}`);
      },
    },
    navigation: {
      focusRow: (rowId: string) => nav.push(`row ${rowId}`),
      focusApp: (rowId: string, appId: number) => calls.push(`focus ${rowId} ${appId}`),
      restore: () => {},
      closeMenus: () => nav.push("close menus"),
      focusRecents: (appId?: number) => nav.push(appId ? `recents ${appId}` : "recents"),
      menusOpen: () => menusOpen,
    },
    ...(options.input
      ? {
          input: {
            subscribe(listener: (event: InputEvent) => void) {
              inputHeard.add(listener);
              return () => inputHeard.delete(listener);
            },
            ...(options.input === true
              ? {
                  keyboard: {
                    show: (field?: unknown) => calls.push(field ? "keyboard by field" : "keyboard"),
                    hide: () => calls.push("keyboard hidden"),
                    take(listener: (key: string) => void) {
                      keyHeard.add(listener);
                      return () => keyHeard.delete(listener);
                    },
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(idle
      ? {
          clientSettings: {
            readIdle: async () => idle ?? {},
            writeIdle: async (next: IdleTimeouts) => {
              idleWrites.push(next);
              idle = next;
            },
            screensaverShown: () => clientSaver,
          },
        }
      : {}),
    ...(options.appEvents
      ? {
          appEvents: {
            subscribe(listener: (event: AppEvent) => void) {
              appHeard.add(listener);
              return () => appHeard.delete(listener);
            },
          },
        }
      : {}),
    ...(options.noHome ? {} : { home }),
    ...options.ports,
  };
  const start = startCore(bindings, {
    host: fakeHost(),
    pluginVersion: "3.5.0",
    screens: screens(options.screens),
  });
  if (start.features) await settled(k.env, start.features.started, 1_000);

  // The top of the Home comes before the area in the page, as the recents row between them does.
  const topBox = document.body.appendChild(document.createElement("div"));
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const topRoot = createRoot(topBox);
  const flush = async (rounds = 4) => {
    for (let i = 0; i < rounds; i++)
      await act(async () => {
        await k.env.advance(0);
      });
  };
  const overlayBox = document.body.appendChild(document.createElement("div"));
  const overlayRoot = createRoot(overlayBox);
  const layerBox = document.body.appendChild(document.createElement("div"));
  const layerRoot = createRoot(layerBox);
  const area = options.noDraw ? undefined : areas[0];
  if (area)
    await act(async () => {
      root.render(area.content() as React.ReactNode);
    });
  await act(async () => {
    topRoot.render((tops[0]?.content() as React.ReactNode) ?? null);
    layerRoot.render((layers[0]?.content() as React.ReactNode) ?? null);
  });
  await flush();
  written.length = 0;
  const shelfOf = (id: string) => {
    const found = container.querySelector<HTMLElement>(`.ds-shelf[data-shelfid="${id}"]`);
    if (!found) throw new Error(`no row ${id}`);
    return found;
  };
  const cards = (id: string) =>
    Array.from(shelfOf(id).querySelectorAll<HTMLElement>(".ds-card[data-appid]"));
  const card = (id: string, appId: number) => {
    const found = shelfOf(id).querySelector<HTMLElement>(`.ds-card[data-appid="${appId}"]`);
    if (!found) throw new Error(`no card ${appId} in ${id}`);
    return found;
  };
  return {
    env: k.env,
    start,
    bindings,
    container,
    topBox,
    tops,
    layerBox,
    layers,
    /** Something of the client's comes over the Home, or leaves it. */
    async setCovered(next: boolean) {
      await act(async () => cover.set(next));
    },
    areas: () => areas,
    calls,
    written,
    /** The client's blocks hidden now, and every hide and show in turn. */
    hidden,
    blocks,
    nav,
    async rebuild() {
      await act(async () => {
        for (const listener of [...rebuilt]) listener();
      });
    },
    library: fake,
    flush,
    shelfOf,
    cards,
    card,
    /** The last document saved, as the backend got it. */
    saved: (): Doc => written.at(-1) ?? {},
    async press(el: Element, button: keyof typeof CODES) {
      await act(async () => pressOn(el, button));
      await flush();
    },
    /** The device's readings change, as a game starting does. */
    async setReadings(next: Doc) {
      readings = { ...readings, ...next };
      await act(async () => {
        for (const listener of [...readingsHeard]) listener();
      });
    },
    async setAppearance(next: CardAppearance | undefined) {
      appearance = next;
      await act(async () => {
        for (const listener of [...appearanceHeard]) listener();
      });
    },
    overlays,
    overlayBox,
    /** The overlay open now, drawn where the place would draw it. */
    async drawOverlay() {
      const now = [...overlays].reverse().find((o) => o.open);
      await act(async () => {
        overlayRoot.render((now?.content() as React.ReactNode) ?? null);
      });
      await flush();
      return now;
    },
    /** The place closes the overlay by itself. */
    async closeOverlay(reason: OverlayClosed) {
      const now = [...overlays].reverse().find((o) => o.open);
      if (!now) return;
      now.open = false;
      await act(async () => {
        now.closed?.(reason);
        overlayRoot.render(null);
      });
      await flush();
    },
    async sendInput(event: InputEvent) {
      await act(async () => {
        for (const listener of [...inputHeard]) listener(event);
      });
    },
    async sendKey(key: string) {
      await act(async () => {
        for (const listener of [...keyHeard]) listener(key);
      });
    },
    async sendApp(event: AppEvent) {
      await act(async () => {
        for (const listener of [...appHeard]) listener(event);
      });
    },
    idleWrites,
    setMenusOpen(open: boolean) {
      menusOpen = open;
    },
    setClientSaver(shown: boolean) {
      clientSaver = shown;
    },
    async close() {
      await act(async () => {
        overlayRoot.unmount();
        root.unmount();
        topRoot.unmount();
        layerRoot.unmount();
      });
      overlayBox.remove();
      layerBox.remove();
      container.remove();
      topBox.remove();
      await start.teardown();
    },
  };
}
