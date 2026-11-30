// What an edition hands the start: the screens of one activation, registered through the ports it
// filled, and removed before the features stop.
import { ShMarkedIcon, ShProvider, type HostUiPort, type ShIconMark } from "@shelveshub/ui";
import { buttonBindings, DEFAULT_BUTTONS } from "../bindings/bindings";
import { listenBindings } from "../bindings/input";
import { takeIdleTimeouts } from "../home/screensaver";
import type { PanelMark, StoragePort } from "../ports";
import type { CoreBindings, Screens } from "../start";
import { type Presentation, presentation } from "./facade";
import { announce } from "./announcements";
import { Column, type ColumnControl, columnControl, GENERAL_TAB } from "./column/column";
import { TAB_ICON_MARKUP, TabIcon } from "./icons";
import { Panel, TitleRow } from "./panel/panel";
import { type KeptSections, PanelContext, type PanelPlaces, type PanelState } from "./panel/rows";
import {
  PLUGIN_ID,
  type Screen,
  type ScreenEdition,
  screenOf,
  Surface,
  useReading,
} from "./screen";
import { mountHome } from "./home/mount";
import { pageOpener } from "./pages/page";
import { registerPages } from "./pages/register";
import { toastNewSuggestions } from "./pages/suggestions";
import { type CatalogLoader, liveTexts, type Translate } from "./texts";

export interface ScreensOptions extends Omit<ScreenEdition, "pages"> {
  /** The edition's own rows in the panel's named places. */
  readonly places?: PanelPlaces;
  /** Reads a language's catalog from the package's `texts` folder; without it, English only. */
  readonly catalogs?: CatalogLoader;
}

const SECTIONS_KEY = "qam-sections-v1";

function keptSections(storage: StoragePort | undefined): KeptSections {
  let kept: Record<string, boolean> = {};
  void storage?.read(SECTIONS_KEY).then(
    (value) => {
      if (value && typeof value === "object")
        kept = { ...(value as Record<string, boolean>), ...kept };
    },
    () => {},
  );
  return {
    open: (id) => kept[id],
    keep(id, open) {
      kept = { ...kept, [id]: open };
      void storage?.write(SECTIONS_KEY, kept).catch(() => {});
    },
  };
}

/** The panel's notice as the icon's mark, worded by the notice's own title. */
export function markOf(facade: Presentation, t: Translate): PanelMark | undefined {
  switch (facade.notice.current()) {
    case "error":
      return {
        state: "danger",
        label: t(
          facade.mounts.failure("home") !== undefined
            ? "mount_crash_title"
            : "recents_replace_error_title",
        ),
      };
    case "warning":
      return { state: "warning", label: t("safe_mode_title") };
    case "update":
      return {
        state: "update",
        label: t("update_available", { version: facade.updates.last()?.latestVersion ?? "" }),
      };
    default:
      return undefined;
  }
}

function MarkedTabIcon({ screen }: { screen: Screen }) {
  const { facade, texts } = screen;
  useReading(facade.notice);
  const t = useReading(texts);
  const mark = markOf(facade, t);
  return (
    <ShProvider pluginId={PLUGIN_ID} ui={screen.ui} surface="strip">
      <ShMarkedIcon
        icon={<TabIcon />}
        size="strip"
        mark={mark as ShIconMark | undefined}
        labelInName
      />
    </ShProvider>
  );
}

/** Opens and closes the column by its combinations, while the panel shows; the column's own
 *  gestures stand for the controller's defaults, so only a remapped one acts. */
function columnBindings(screen: Screen, column: ColumnControl, bindings: CoreBindings): () => void {
  const { input, environment, quickAccess } = bindings;
  const { facade } = screen;
  if (!input || !environment || !quickAccess) return () => {};
  let shown = false;
  const unshown = quickAccess.subscribeShown((next) => {
    shown = next;
  });
  let wasOpen = column.open();
  const unopen = column.subscribe(() => {
    if (column.open() && !wasOpen) facade.usage.featureUsed("sidecar");
    wasOpen = column.open();
  });
  const unlisten = listenBindings({
    input,
    environment,
    document: () => facade.document.current() as Record<string, unknown> | undefined,
    act(action, device) {
      if (!shown || (action !== "navSidecarOpen" && action !== "navSidecarClose")) return false;
      const doc = (facade.document.current() ?? {}) as Record<string, unknown>;
      if (device === "controller" && buttonBindings(doc)[action] === DEFAULT_BUTTONS[action])
        return false;
      if ((action === "navSidecarOpen") === column.open()) return false;
      column.toggle();
      return true;
    },
  });
  return () => {
    unlisten();
    unopen();
    unshown();
  };
}

export function screens(options: ScreensOptions = {}): Screens {
  return (start, bindings) => {
    const facade = presentation(start, bindings);
    const { ui, quickAccess } = bindings;
    if (!facade || !ui) return () => {};
    const texts = liveTexts(bindings.environment?.locale, options.catalogs);
    const sections = keptSections(bindings.storage);
    const { places, catalogs: _catalogs, ...given } = options;
    const pages = bindings.pages && pageOpener(bindings.pages);
    const screen = screenOf(facade, texts, ui.components as HostUiPort, places, sections, {
      ...given,
      pages,
    });
    const verbose = () =>
      facade.log.setVerbose(facade.document.current()?.verboseLoggingEnabled === true);
    verbose();
    const stops: (() => void)[] = [
      () => texts.stop(),
      announce(screen),
      toastNewSuggestions(screen),
      facade.document.subscribe(verbose),
    ];
    if (bindings.pages) stops.push(registerPages(bindings.pages, screen));
    const column = columnControl(bindings.sidecar);
    if (column) stops.push(column.stop, columnBindings(screen, column, bindings));
    const panel: PanelState = {
      sections,
      places: options.places ?? {},
      column,
    };
    const { sidecar } = bindings;
    if (sidecar) {
      // Put again in each language, so the tab's title follows the client's.
      const putTabs = () =>
        sidecar.tabs([
          {
            id: GENERAL_TAB,
            title: texts.current()("settings_title"),
            content: () => (
              <Surface screen={screen} surface="sidecar" dialogs>
                <PanelContext.Provider value={panel}>
                  <Column />
                </PanelContext.Provider>
              </Surface>
            ),
          },
        ]);
      let removeTabs = putTabs();
      stops.push(
        texts.subscribe(() => {
          removeTabs = putTabs();
        }),
        () => removeTabs(),
      );
    }
    if (quickAccess) {
      stops.push(
        quickAccess.panel({
          title: texts.current()("menu_deck_shelves"),
          iconMarkup: TAB_ICON_MARKUP,
          icon: () => <MarkedTabIcon screen={screen} />,
          titleRow: () => (
            <Surface screen={screen} surface="qam">
              <TitleRow />
            </Surface>
          ),
          content: () => (
            <Surface screen={screen} surface="qam" dialogs>
              <PanelContext.Provider value={panel}>
                <Panel />
              </PanelContext.Provider>
            </Surface>
          ),
        }),
      );
      const { mark } = quickAccess;
      if (mark) {
        const show = () => mark(markOf(facade, texts.current()));
        show();
        stops.push(facade.notice.subscribe(show), texts.subscribe(show), () => mark(undefined));
      }
    }
    const { home, clientSettings, environment } = bindings;
    if (home) stops.push(mountHome(home, screen, facade));
    if (clientSettings && environment) {
      // Safe Mode keeps the client's own timeouts, so it waits to know whether it is on.
      let stopIdle: (() => void) | undefined;
      let ended = false;
      void facade.safeMode.ready.then(() => {
        if (ended) return;
        stopIdle = takeIdleTimeouts({
          port: clientSettings,
          document: {
            current: () => facade.document.current() as Record<string, unknown> | undefined,
            subscribe: facade.document.subscribe,
          },
          save: (fields) => facade.preferences.setValues(fields),
          wait: (ms) => new Promise((done) => environment.timers.set(ms, done)),
          held: { current: facade.safeMode.current, subscribe: facade.safeMode.subscribe },
        });
      });
      stops.push(() => {
        ended = true;
        stopIdle?.();
      });
    }
    return () => {
      for (const stop of stops.reverse()) stop();
    };
  };
}
