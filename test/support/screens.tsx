// The panel drawn in a DOM over the kit's fakes, with a Quick Access, a Notifications and a UI port
// that record what the screens hand them.
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { BackupEntry } from "../../src/backups/backups";
import type {
  DeviceReadings,
  InputEvent,
  PanelMark,
  QuickAccessPanel,
  SidecarColumn,
  SidecarTab,
  Toast,
} from "../../src/ports";
import { screens } from "../../src/presentation";
import { presentation } from "../../src/presentation/facade";
import { type Screen, screenOf, Surface } from "../../src/presentation/screen";
import { liveTexts } from "../../src/presentation/texts";
import type { ScreensOptions } from "../../src/presentation/screens";
import { parseSettings } from "../../src/settings/model";
import { startCore } from "../../src/start";
import { type BackendHandler, recordingLog, scriptedBackend } from "./fakes";
import { fakeHost } from "./host";
import { kit } from "./kit";
import { hostComponents } from "./rows";
import { settled } from "./settle";
import type { Doc, Stored } from "../../src/settings/values";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

export const BASE: Doc = {
  enabled: true,
  shelves: [
    {
      id: "installed",
      title: "Installed",
      enabled: true,
      source: { type: "filter", filter: { condition: { filter: "installed" } } },
    },
  ],
};

export interface PanelOptions {
  readonly ports?: Doc;
  readonly screens?: ScreensOptions;
  /** The settings file never answers. */
  readonly noDocument?: boolean;
  readonly markMember?: boolean;
  /** A column the panel's row can open; `"fixed"` for one it cannot. */
  readonly sidecar?: true | "fixed";
  /** A file picker answering these paths in turn. */
  readonly picks?: (string | undefined)[];
  /** The JSON files on disk, by path. */
  readonly files?: Record<string, string>;
  readonly snapshots?: BackupEntry[];
  /** The backend's export and the JSON writes fail. */
  readonly failWrites?: boolean;
  /** The client's language, which `setLocale` changes. */
  readonly locale?: string;
  /** The language the place says Steam is in, which `setSteamLanguage` changes. */
  readonly steamLanguage?: string;
  /** The device's readings, which `setReadings` changes. */
  readonly readings?: DeviceReadings;
  /** More backend methods, or others in place of the panel's. */
  readonly methods?: Record<string, BackendHandler>;
  /** A Pages port that records the pages and their openings. */
  readonly pages?: boolean;
  /** A Host page port, with the address opener unless `"no-address"`. */
  readonly hostPage?: true | "no-address";
  /** An Input port whose presses `sendInput` delivers. */
  readonly input?: boolean;
  /** The panel shows from the start. */
  readonly shown?: boolean;
  /** The place's focus targets, whose handlers `focusProps` reads. */
  readonly focus?: boolean;
}

/** A Home, a recents row and an app menu that do nothing: what the panel's rows act through. A
 *  test of a place without one leaves it out through `ports`. */
export const inertPlace = () => ({
  home: {
    mount: () => ({ ready() {}, remove() {} }),
    hideNative: () => () => {},
    overlay: () => undefined,
  },
  recents: {
    claim: () => true as const,
    holder: { current: () => "self" as const, subscribe: () => () => {}, release() {} },
    provide: () => () => {},
    statuses: () => () => {},
    requestRender: () => true,
  },
  appMenu: { entries: () => () => {} },
});

// The place's components: none, or focus targets whose handlers a test reads.
const uiOf = (focus?: boolean) => ({ components: focus ? hostComponents : {}, react: React });

// The Environment port's client language, a member only when a test names one.
function steamLanguageOf(first: string | undefined) {
  let language = first;
  const heard = new Set<() => void>();
  const clientLanguage = {
    current: () => language,
    subscribe(listener: () => void) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
  };
  return {
    member: first ? { clientLanguage } : {},
    set(next: string | undefined) {
      language = next;
      for (const listener of [...heard]) listener();
    },
  };
}

export async function drawPanel(fields: Doc = BASE, options: PanelOptions = {}) {
  const k = kit();
  const written: Stored[] = [];
  const files: Record<string, string> = { ...options.files };
  const exported: string[] = [];
  const file = parseSettings(fields).document;
  const backend = scriptedBackend({
    get_settings: () =>
      options.noDocument
        ? new Promise(() => {})
        : { ok: true, state: written.at(-1) ?? file, rev: written.length + 1 },
    set_settings: ({ settings }) => {
      written.push(settings as Stored);
      return true;
    },
    keep_account_salt: ({ salt }) => ({ salt }),
    create_safety_snapshot: () => ({ ok: true, backups: [] }),
    create_backup: () => ({ ok: true, backups: options.snapshots ?? [] }),
    list_backups: () => ({ ok: true, backups: options.snapshots ?? [] }),
    restore_backup: () => ({ ok: true, state: file }),
    default_folder: () => "/home/user/Downloads",
    export_settings: ({ dest_path }) => {
      if (options.failWrites) return false;
      exported.push(String(dest_path));
      return true;
    },
    write_json_file: ({ path, content }) => {
      if (options.failWrites) return false;
      files[String(path)] = String(content);
      return true;
    },
    read_json_file: ({ path }) =>
      String(path) in files ? { ok: true, content: files[String(path)] } : { ok: false },
    earlier_import_marker: () => undefined,
    was_settings_recovered: () => false,
    ...options.methods,
  });
  const tabs: (readonly SidecarTab[])[] = [];
  const backLabels: (string | undefined)[] = [];
  const columnCalls: string[] = [];
  const columnHeard = new Set<(open: boolean) => void>();
  const sidecar = options.sidecar && {
    tabs(next: readonly SidecarTab[], column?: SidecarColumn) {
      tabs.push(next);
      backLabels.push(column?.backLabel);
      return () => columnCalls.push("removed");
    },
    ...(options.sidecar === true
      ? {
          open: (tab?: string) => {
            columnCalls.push(`open ${tab}`);
            for (const l of [...columnHeard]) l(true);
          },
          close: () => {
            columnCalls.push("close");
            for (const l of [...columnHeard]) l(false);
          },
        }
      : {}),
    subscribeOpen(listener: (open: boolean) => void) {
      columnHeard.add(listener);
      return () => columnHeard.delete(listener);
    },
  };
  const picks = [...(options.picks ?? [])];
  const pickedFrom: Doc[] = [];
  const filePicker = options.picks && {
    pickFile: async (asked: Doc = {}) => {
      pickedFrom.push({ file: asked });
      return picks.shift();
    },
    pickFolder: async (asked: Doc = {}) => {
      pickedFrom.push({ folder: asked });
      return picks.shift();
    },
  };
  const panels: QuickAccessPanel[] = [];
  const removed: QuickAccessPanel[] = [];
  const marks: (PanelMark | undefined)[] = [];
  const toasts: Toast[] = [];
  const log = recordingLog();
  const shownHeard = new Set<(shown: boolean) => void>();
  const quickAccess = {
    panel(panel: QuickAccessPanel) {
      panels.push(panel);
      return () => removed.push(panel);
    },
    subscribeShown(listener: (shown: boolean) => void) {
      shownHeard.add(listener);
      if (options.shown) listener(true);
      return () => shownHeard.delete(listener);
    },
    ...(options.markMember ? { mark: (mark: PanelMark | undefined) => marks.push(mark) } : {}),
  };
  let language = options.locale;
  const languageHeard = new Set<() => void>();
  const steam = steamLanguageOf(options.steamLanguage);
  let readings = options.readings ?? {};
  const readingsHeard = new Set<() => void>();
  const environment = {
    ...k.bindings.environment,
    ...(options.locale
      ? {
          locale: {
            current: () => language,
            subscribe(listener: () => void) {
              languageHeard.add(listener);
              return () => languageHeard.delete(listener);
            },
          },
        }
      : {}),
    ...steam.member,
    ...(options.readings
      ? {
          device: {
            read: () => readings,
            subscribe(listener: () => void) {
              readingsHeard.add(listener);
              return () => readingsHeard.delete(listener);
            },
          },
        }
      : {}),
  };
  const pages = new Map<string, () => unknown>();
  const opened: string[] = [];
  const pagesPort = options.pages && {
    register(path: string, page: () => unknown) {
      pages.set(path, page);
      return () => pages.delete(path);
    },
    open: (path: string) => opened.push(path),
    back: () => opened.push("back"),
  };
  const addresses: string[] = [];
  const hostPages: string[] = [];
  const hostPage = options.hostPage && {
    open: (page: string) => hostPages.push(page),
    ...(options.hostPage === true ? { openAddress: (a: string) => addresses.push(a) } : {}),
  };
  const inputHeard = new Set<(event: InputEvent) => void>();
  const input = options.input && {
    subscribe(listener: (event: InputEvent) => void) {
      inputHeard.add(listener);
      return () => inputHeard.delete(listener);
    },
  };
  const bindings = {
    ...k.bindings,
    ...inertPlace(),
    environment,
    backend,
    ui: uiOf(options.focus),
    quickAccess,
    notifications: { toast: (toast: Toast) => toasts.push(toast), log },
    ...(sidecar ? { sidecar } : {}),
    ...(filePicker ? { filePicker } : {}),
    ...(pagesPort ? { pages: pagesPort } : {}),
    ...(hostPage ? { hostPage } : {}),
    ...(input ? { input } : {}),
    ...options.ports,
  };
  const start = startCore(bindings, {
    host: fakeHost(),
    pluginVersion: "3.5.0",
    screens: screens(options.screens),
    log,
  });
  if (!options.noDocument && start.features) await settled(k.env, start.features.started, 1_000);

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const panel = panels[0];
  const content = panel && (
    <>
      {panel.titleRow() as React.ReactNode}
      {panel.content() as React.ReactNode}
    </>
  );
  await act(async () => root.render(content));

  written.length = 0;
  const flush = async () => {
    await act(async () => {
      await k.env.advance(0);
    });
  };
  const column = document.body.appendChild(document.createElement("div"));
  const columnRoot = createRoot(column);
  const page = document.body.appendChild(document.createElement("div"));
  const pageRoot = createRoot(page);
  let pageScreen: Screen | undefined;
  /** A screen of its own, drawn as a page, for the dialogs the pages open. */
  const screen = (): Screen => {
    if (pageScreen) return pageScreen;
    const facade = presentation(start, bindings);
    if (!facade) throw new Error("no facade");
    pageScreen = screenOf(
      facade,
      liveTexts(undefined),
      {},
      options.screens?.places,
      undefined,
      options.screens,
    );
    const made = pageScreen;
    act(() => {
      pageRoot.render(
        <Surface screen={made} surface="page" dialogs>
          <span />
        </Surface>,
      );
    });
    return made;
  };
  /** Draws a registered page in place of the page surface. */
  const drawPage = async (path: string) => {
    const made = pages.get(path);
    if (!made) throw new Error(`no page at ${path}`);
    await act(async () => {
      pageRoot.render(made() as React.ReactNode);
    });
    await flush();
  };
  /** Delivers a controller press and its release, or a key, through the Input port. */
  const sendInput = async (event: InputEvent) => {
    await act(async () => {
      for (const listener of [...inputHeard]) listener(event);
    });
  };
  /** Closes the panel and the column, and draws the panel again. */
  const reopen = async () => {
    await act(async () => {
      root.render(null);
      columnRoot.render(null);
    });
    await act(async () => root.render(content));
    await flush();
  };
  /** The panel or the column goes away and comes back, still drawn. */
  const hideAndShow = async (surface: "container" | "column") => {
    const heard = [...(surface === "column" ? columnHeard : shownHeard)];
    await act(async () => {
      for (const shown of [false, true]) heard.forEach((listener) => void listener(shown));
    });
    await flush();
  };
  /** Draws the column's last tab beside the panel. */
  const drawColumn = async () => {
    const tab = tabs.at(-1)?.[0];
    if (!tab) throw new Error("no tab in the column");
    await act(async () => {
      columnRoot.render(tab.content() as React.ReactNode);
    });
  };
  const rows = () => Array.from(container.querySelectorAll<HTMLElement>('[role="switch"]'));
  const labelOf = (row: Element) => row.querySelector(".sh-row__label")?.textContent ?? "";
  const row = (label: string) => {
    const found = rows().find((r) => labelOf(r) === label);
    if (!found) throw new Error(`no row "${label}" in: ${rows().map(labelOf).join(" | ")}`);
    return found;
  };
  const button = (text: string, within: ParentNode = document.body) => {
    const found = Array.from(
      within.querySelectorAll<HTMLElement>(
        "button, [role='button'], [role='menuitem'], [role='option']",
      ),
    ).find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === text);
    if (!found) throw new Error(`no button "${text}"`);
    return found;
  };
  /** The dialog opened last in the panel's or the column's layer. */
  const dialog = () => {
    const found = Array.from(document.querySelectorAll<HTMLElement>(".ds-dialog-layer")).at(-1);
    if (!found) throw new Error("no dialog open");
    return found;
  };
  /** Types into the last dialog's text field, the n-th one. */
  const type = async (text: string, n = 0) => {
    const input = dialog().querySelectorAll("input")[n] as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
  };
  /** Opens every closed section. */
  const openAll = async () => {
    for (const header of Array.from(
      container.querySelectorAll<HTMLElement>('.sh-collapsible__header[aria-expanded="false"]'),
    ))
      await click(header);
  };
  const click = async (element: HTMLElement) => {
    await act(async () => {
      element.click();
    });
    await flush();
  };
  return {
    env: k.env,
    start,
    container,
    panel,
    panels,
    removed,
    marks,
    toasts,
    log,
    written,
    backend,
    files,
    exported,
    tabs,
    backLabels,
    columnCalls,
    column,
    drawColumn,
    reopen,
    hideAndShow,
    screen,
    async setLocale(next: string) {
      language = next;
      for (const listener of [...languageHeard]) listener();
      await flush();
    },
    async setSteamLanguage(next: string | undefined) {
      steam.set(next);
      await flush();
    },
    async setReadings(next: DeviceReadings) {
      readings = next;
      for (const listener of [...readingsHeard]) listener();
      await flush();
    },
    pickedFrom,
    pages,
    opened,
    drawPage,
    page,
    addresses,
    hostPages,
    sendInput,
    type,
    flush,
    rows,
    labelOf,
    row,
    button,
    click,
    dialog,
    openAll,
    /** The last document saved, as the backend got it. */
    saved: (): Stored => written.at(-1) ?? {},
    text: () => container.textContent ?? "",
    async close() {
      await act(async () => {
        root.unmount();
        columnRoot.unmount();
        pageRoot.unmount();
      });
      container.remove();
      column.remove();
      page.remove();
      await start.teardown();
    },
  };
}
