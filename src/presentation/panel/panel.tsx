// The plugin's panel in the Quick Access menu, in the order the column's General tab repeats, and
// its title row.
import { ShButton, ShFocusable, ShNavRow } from "@shelveslabs/ui";
import { useContext, useEffect, useState } from "react";
import { placeLine } from "../../panel/place";
import { isVisibleShelf } from "../../settings/preferences";
import { GearIcon, WandIcon } from "../icons";
import { NativeIntegrations } from "../native/block";
import { useMeanwhile } from "../native/kept";
import { openAssistant, useFirstRunTour } from "../pages/assistant";
import { useReading, useScreen, useTexts } from "../screen";
import { SavedFilters } from "./filters";
import { LevelRow, LevelTag } from "./level";
import { BottomToolbar, Shelves, SmartShelves } from "./lists";
import {
  FirstRunNotice,
  HistoryNotice,
  MountFailureNotice,
  RecentsFailureNotice,
  SafeModeNotice,
  StandingByNotice,
  UpdateNotice,
} from "./notices";
import { Profiles } from "./profiles";
import { RewindPanelRow } from "../rewind/entries";
import { type Landing, type Seek, seekTo, useSeekEnd } from "../search-field";
import { Note, PanelContext, Toggle, usePanelDocument, ViewProvider } from "./rows";
import { PanelSearch } from "./search";
import { Additional, Behavior, Experimental, Navigation, Online } from "./sections";
import { GlobalVisual } from "./visual";

type Doc = Record<string, unknown>;

// Hide recents needs a shelf the Home draws with at least one app in it.
function useRecentsBlocked(shelves: unknown): boolean {
  const { facade } = useScreen();
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let alive = true;
    const visible = (Array.isArray(shelves) ? shelves : []).filter(isVisibleShelf) as Doc[];
    if (visible.length === 0) {
      setBlocked(true);
      return;
    }
    void Promise.all(
      visible.map((shelf) =>
        facade.preview(shelf).then(
          (result) => result.ids.length > 0,
          () => false,
        ),
      ),
    ).then((found) => {
      if (alive) setBlocked(!found.some(Boolean));
    });
    return () => {
      alive = false;
    };
  }, [facade, shelves]);
  return blocked;
}

/** The row that opens the column beside the panel, or closes it. */
function ColumnRow() {
  const t = useTexts();
  const { column } = useContext(PanelContext);
  if (!column) return null;
  return (
    <ShNavRow
      className="ds-short-row"
      icon={<GearIcon size={16} />}
      label={t("qam_sidecar_toggle")}
      okLabel={t("qam_sidecar_toggle")}
      onActivate={column.toggle}
    />
  );
}

/** The one line the panel says of a place that does not give all its controls act through. */
function PlaceLine() {
  const { facade } = useScreen();
  const t = useTexts();
  const line = placeLine(facade.ports);
  return line ? <Note>{t(line)}</Note> : null;
}

// Left out by the user's eye in the column; the section itself knows its interface level.
const hiddenByUser = (doc: Doc, id: string, meanwhile: ReadonlySet<string>) =>
  !meanwhile.has(id) &&
  Array.isArray(doc.qamHiddenSections) &&
  (doc.qamHiddenSections as string[]).includes(id);

export function Panel() {
  const { facade } = useScreen();
  const t = useTexts();
  const view = usePanelDocument();
  const [seek, setSeek] = useState<Seek>();
  useSeekEnd(seek);
  useFirstRunTour();
  const doc = view?.doc;
  const recentsBlocked = useRecentsBlocked(doc?.shelves);
  const replaceError = useReading({
    current: () => facade.mounts.failure("recents"),
    subscribe: facade.mounts.subscribe,
  });
  const version = useReading(facade.version);
  const meanwhile = useMeanwhile(facade);
  useEffect(() => {
    facade.logger.debug("panel: shown");
    return () => facade.logger.debug("panel: left");
  }, [facade]);
  if (!view || !doc) return <div className="ds-loading">{t("loading")}</div>;
  const failure = facade.mounts.failure("home");
  const on = doc.enabled === true;
  const shelves = Array.isArray(doc.shelves) ? doc.shelves : [];
  const smartShelves = Array.isArray(doc.smartShelves) ? doc.smartShelves : [];
  const hidden = (id: string) => hiddenByUser(doc, id, meanwhile);
  const land = (landing: Landing) => setSeek(seekTo(landing, () => setSeek(undefined)));
  return (
    <ViewProvider value={view} seek={seek} land={land}>
      <StandingByNotice />
      <PanelSearch onSeek={setSeek} />
      <UpdateNotice />
      {shelves.length === 0 && !on ? <FirstRunNotice /> : <HistoryNotice />}
      <Toggle
        field="enabled"
        label={t("enabled")}
        checked={on && failure === undefined}
        disabled={failure !== undefined}
      />
      <PlaceLine />
      <ColumnRow />
      {failure !== undefined ? <MountFailureNotice error={failure} /> : null}
      <SafeModeNotice />
      <NativeIntegrations />
      <LevelRow />
      <RewindPanelRow />
      {!hidden("profiles") && shelves.length + smartShelves.length > 0 ? <Profiles /> : null}
      {hidden("behavior") ? null : (
        <Behavior recentsBlocked={recentsBlocked} replaceFailed={replaceError !== undefined} />
      )}
      {hidden("additional") ? null : <Additional />}
      {hidden("navigation") ? null : <Navigation />}
      {hidden("online") ? null : <Online />}
      {hidden("experimental") ? null : <Experimental />}
      {replaceError !== undefined ? <RecentsFailureNotice error={replaceError} /> : null}
      <Shelves />
      {on && !hidden("smart") && doc.unifiedListEnabled !== true ? <SmartShelves /> : null}
      {on && !hidden("visual_global") ? <GlobalVisual /> : null}
      {on && !hidden("saved_filters") ? <SavedFilters list="savedFilters" /> : null}
      {on && !hidden("saved_smart_filters") ? <SavedFilters list="savedSmartFilters" /> : null}
      <BottomToolbar />
      <div className="ds-footer">
        Deck Shelves · {t("about_version")} {version}
      </div>
    </ViewProvider>
  );
}

/** The row above the panel: the plugin's name on one line, the assistant and the settings (the
 *  documentation opens from the settings' header). Left and right move between its buttons, down
 *  goes to the panel. */
export function TitleRow() {
  const screen = useScreen();
  const t = useTexts();
  const pages = screen.edition.pages;
  return (
    <ShFocusable className="ds-title-row" flow="horizontal">
      <span className="ds-title-row__name">Deck Shelves</span>
      <LevelTag />
      <ShButton
        shape="square"
        ariaLabel={t("setup_wizard_open")}
        okLabel={t("setup_wizard_open")}
        icon={<WandIcon size={16} />}
        onActivate={() => openAssistant(screen)}
      />
      {pages ? (
        <ShButton
          shape="square"
          ariaLabel={t("settings_page_title")}
          icon={<GearIcon size={16} />}
          onActivate={() => pages.open("settings")}
        />
      ) : null}
    </ShFocusable>
  );
}
