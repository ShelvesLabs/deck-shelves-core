// What an edition hands the start: the screens of one activation, registered through the ports it
// filled, and removed before the features stop.
import { ShMarkedIcon, ShProvider, type HostUiPort, type ShIconMark } from "@shelveslabs/ui";
import { keepsDefaultButton } from "../bindings/bindings";
import { listenBindings } from "../bindings/input";
import { whileHeld } from "../coexistence/copies";
import { takeIdleTimeouts } from "../home/screensaver";
import { SECTIONS_KEY } from "../panel/sections";
import type { PanelMark, StoragePort } from "../ports";
import type { CoreBindings, Screens } from "../start";
import { type Presentation, presentation } from "./facade";
import { announce } from "./announcements";
import { answerRestorePoint } from "./dialogs";
import { askSharedText } from "./sharing/import-shared";
import { Column, type ColumnControl, columnControl, GENERAL_TAB } from "./column/column";
import { TAB_ICON_MARKUP, TabIcon } from "./icons";
import { Panel, TitleRow } from "./panel/panel";
import { type KeptSections, PanelContext, type PanelPlaces, type PanelState } from "./panel/rows";
import {
  FailWhen,
  PLUGIN_ID,
  SCREEN_CSS,
  type Screen,
  type ScreenEdition,
  screenOf,
  Surface,
  useReading,
} from "./screen";
import { mountHome } from "./home/mount";
import { placeNative } from "./native/place";
import { pageOpener } from "./pages/page";
import { registerPages } from "./pages/register";
import { toastNewSuggestions } from "./pages/suggestions";
import { toastNewEditions } from "./rewind/entries";
import { followHighlight, rewindMark, useHighlight } from "./rewind/highlight";
import { type CatalogLoader, liveTexts, type Translate } from "./texts";

/**
 * What an edition adds to the screens: its own rows, its pages and links, and how its catalogs
 * load.
 */
export interface ScreensOptions extends Omit<ScreenEdition, "pages"> {
  /** The edition's own rows in the panel's named places. */
  readonly places?: PanelPlaces;
  /** Reads a language's catalog from the package's `texts` folder; without it, English only. */
  readonly catalogs?: CatalogLoader;
}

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

// The place may draw the icon in a document where no other screen of the plugin holds the rules.
function MarkedTabIcon({ screen }: { screen: Screen }) {
  const { facade, texts } = screen;
  useReading(facade.notice);
  useHighlight(screen);
  const t = useReading(texts);
  const mark = (markOf(facade, t) as ShIconMark | undefined) ?? rewindMark(screen, t);
  return (
    <ShProvider pluginId={PLUGIN_ID} ui={screen.ui} surface="strip" css={SCREEN_CSS}>
      <ShMarkedIcon icon={<TabIcon />} size="strip" mark={mark} labelInName />
    </ShProvider>
  );
}

/** The client's idle timeouts stay its own in Safe Mode and while another copy holds the Home. */
function heldBack(facade: Presentation) {
  return {
    current: () => facade.safeMode.current() || !facade.copies.holds("home"),
    subscribe(listener: () => void) {
      const stops = [facade.safeMode.subscribe(listener), facade.copies.subscribe(listener)];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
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
      if (device === "controller" && keepsDefaultButton(doc, action)) return false;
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

/**
 * The screens as the start's `screens` option takes them: the Home's area, the panel, the pages and
 * the toasts, drawn over the edition's ports. It draws nothing without the UI port; the function it
 * returns tears the screens down.
 *
 * @example
 * ```ts
 * import { screens } from "@deck-shelves/core/presentation";
 *
 * const options = { screens: screens({ catalogs: (language) => loadCatalog(language) }) };
 * ```
 */
export function screens(options: ScreensOptions = {}): Screens {
  return (start, bindings) => {
    const facade = presentation(start, bindings);
    const { ui, quickAccess } = bindings;
    if (!facade || !ui) return () => {};
    const texts = liveTexts(bindings.environment?.locale, options.catalogs, facade.texts);
    facade.search.subtitleRows(() => texts.current()("search_row_subtitle"));
    facade.filterSearch.subtitles((list) =>
      texts.current()(
        list === "savedFilters" ? "saved_filters_section" : "saved_smart_filters_section",
      ),
    );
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
      answerRestorePoint(screen),
      facade.sharing.answerWith(() => askSharedText(screen)),
      facade.sharing.speakWith((key, values) => screen.texts.current()(key, values)),
      toastNewSuggestions(screen),
      facade.document.subscribe(verbose),
    ];
    if (bindings.pages)
      stops.push(
        registerPages(bindings.pages, screen),
        toastNewEditions(screen),
        followHighlight(screen),
      );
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
        sidecar.tabs(
          [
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
          ],
          { backLabel: texts.current()("sidecar_back") },
        );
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
              <FailWhen place="panel">
                <PanelContext.Provider value={panel}>
                  <Panel />
                </PanelContext.Provider>
              </FailWhen>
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
    stops.push(placeNative(screen, bindings.tabSections, () => start.features?.triggers.held()));
    const { home, clientSettings, environment } = bindings;
    // The Home and the entries of the app menu belong to the copy that holds them.
    if (home) stops.push(whileHeld(facade.copies, "home", () => mountHome(home, screen, facade)));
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
          held: heldBack(facade),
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
