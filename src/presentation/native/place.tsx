// What the sections in the client's tabs hold, and the sections of one activation, put in again
// in each language.
import { ShNavRow, ShNoticeList, ShNoticeRow, ShToggleRow } from "@shelveslabs/ui";
import { useEffect } from "react";
import type { NativeArea } from "../../native/areas";
import { nativeSections } from "../../native/sections";
import { FACTORY_PROFILE_NAME } from "../../profiles/profiles";
import type { TabSectionsPort } from "../../ports";
import { NOTIFICATION_AREAS } from "../../settings/preferences";
import { noticeTimeOf } from "../dates";
import { PersonIcon, TabIcon } from "../icons";
import { openSettings } from "../pages/page";
import { Note } from "../panel/rows";
import { type Screen, Surface, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { ToastIcon } from "../toast";
import { historyOf, type ShownToast } from "./history";
import { keepNative } from "./kept";

const NEWEST = 5;

// The Notifications section goes under the plugin's own name, so it needs no title of its own.
const LABELS: Readonly<Record<NativeArea, string>> = {
  "quick-settings": "native_section_quick_settings",
  notifications: "plugin_name",
};

const profileName = (t: Translate, name: string | undefined) =>
  name === FACTORY_PROFILE_NAME ? t("profile_factory_name") : name;

// The profile a trigger holds, in the user's words, while the triggers are on.
const heldName = (t: Translate, triggersOn: boolean, held: () => string | undefined) =>
  triggersOn ? profileName(t, held()) : undefined;

const activeName = (value: unknown) => (typeof value === "string" ? value : undefined);

// One row that opens the settings on Profiles, with the active profile at its end.
function QuickSettings({ held }: { held: () => string | undefined }) {
  const screen = useScreen();
  const t = useTexts();
  const doc = useReading(screen.facade.document);
  if (!doc) return null;
  const holds = heldName(t, doc.profileTriggersEnabled === true, held);
  return (
    <ShNavRow
      icon={<PersonIcon size={16} />}
      label={t("native_qs_manage_profiles")}
      description={holds ? t("native_qs_trigger_holds", { profile: holds }) : undefined}
      meta={profileName(t, activeName(doc.activeProfileName))}
      line="none"
      onActivate={() => openSettings(screen, "profiles")}
    />
  );
}

// The areas the silence switch leaves out, under it while it is on, as the panel draws them.
function SilencedAreas({ doc }: { doc: Record<string, unknown> }) {
  const { facade } = useScreen();
  const t = useTexts();
  if (doc.notificationsDisabled !== true) return null;
  const silenced = (doc.notificationsDisabledAreas as string[] | undefined) ?? [];
  return NOTIFICATION_AREAS.map((area) => (
    <ShToggleRow
      key={area}
      label={t(`notifications_area_${area}`)}
      checked={silenced.includes(area)}
      indent={1}
      onChange={(on) => void facade.preferences.silence(area, on)}
    />
  ));
}

function Notice({ entry, unread }: { entry: ShownToast; unread: boolean }) {
  const { facade } = useScreen();
  const t = useTexts();
  const open = entry.onActivate;
  return (
    <ShNoticeRow
      media={<TabIcon />}
      title={
        <>
          <ToastIcon kind={entry.kind} size={12} /> {entry.title}
        </>
      }
      body={entry.body}
      time={noticeTimeOf(facade)(entry.at)}
      unread={unread && !entry.seen}
      unreadLabel={t("native_notice_unread")}
      actions={open ? [{ label: t("native_notice_open"), onActivate: open }] : undefined}
      onActivate={open}
      onDelete={() => historyOf(facade).remove(entry.id)}
      deleteLabel={t("native_notice_delete")}
    />
  );
}

function Notices() {
  const { facade } = useScreen();
  const t = useTexts();
  const history = historyOf(facade);
  const entries = useReading(history).slice(0, NEWEST);
  const doc = useReading(facade.document);
  // What was shown while the section was open counts as seen once it closes.
  useEffect(() => () => history.markSeen(), [history]);
  if (entries.length === 0) return <Note>{t("native_history_empty")}</Note>;
  return (
    <ShNoticeList
      label={t("native_notices_label")}
      onDeleteAll={() => history.clear()}
      deleteAllLabel={t("native_notices_delete_all")}
    >
      {entries.map((entry) => (
        <Notice key={entry.id} entry={entry} unread={doc?.notificationsUnreadDotHidden !== true} />
      ))}
    </ShNoticeList>
  );
}

function Notifications() {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = useReading(facade.document);
  return (
    <>
      <Notices />
      <ShToggleRow
        label={t("notifications_disabled_label")}
        checked={doc?.notificationsDisabled === true}
        onChange={(on) => void facade.preferences.set("notificationsDisabled", on)}
      />
      {doc ? <SilencedAreas doc={doc} /> : null}
      <div className="ds-native-divider" />
    </>
  );
}

function contentOf(screen: Screen, area: NativeArea, held: () => string | undefined) {
  return () => (
    <Surface screen={screen} surface="qam">
      <div className="ds-native-section">
        {area === "quick-settings" ? <QuickSettings held={held} /> : <Notifications />}
      </div>
    </Surface>
  );
}

/** The activation's sections in the client's tabs, while their switches and the copies want
 *  them; `held` names the profile a trigger holds. Nothing without the Tab sections port. */
export function placeNative(
  screen: Screen,
  port: TabSectionsPort | undefined,
  held: () => string | undefined,
): () => void {
  if (!port) return () => {};
  const { facade, texts } = screen;
  const sections = nativeSections({
    port,
    conditions: {
      document: () => facade.document.current() as Record<string, unknown> | undefined,
      safeMode: () => facade.safeMode.current(),
      holds: () => facade.copies.holds("nativeSections"),
      subscribe(listener) {
        const stops = [
          facade.document.subscribe(listener),
          facade.safeMode.subscribe(listener),
          facade.copies.subscribe(listener),
        ];
        return () => {
          for (const stop of stops) stop();
        };
      },
    },
    label: (area) => texts.current()(LABELS[area]),
    content: (area) => contentOf(screen, area, held),
    log: facade.log.logger(),
  });
  const stops = [keepNative(facade, sections), texts.subscribe(sections.relabel)];
  return () => {
    for (const stop of stops.reverse()) stop();
    sections.stop();
  };
}
