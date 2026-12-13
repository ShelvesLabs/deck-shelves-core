// What the sections in the client's tabs hold, and the sections of one activation, put in again
// in each language.
import { ShToggleRow, ShValueRow } from "@shelveslabs/ui";
import type { NativeArea } from "../../native/areas";
import { nativeSections } from "../../native/sections";
import { FACTORY_PROFILE_NAME } from "../../profiles/profiles";
import type { TabSectionsPort } from "../../ports";
import { agoOf } from "../dates";
import { ProfileChoice } from "../panel/profiles";
import { Note } from "../panel/rows";
import { type Screen, Surface, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { historyOf } from "./history";
import { keepNative } from "./kept";

const NEWEST = 5;

const LABELS: Readonly<Record<NativeArea, string>> = {
  "quick-settings": "native_section_quick_settings",
  notifications: "native_section_notifications",
};

// The profile a trigger holds, in the user's words, while the triggers are on.
function heldName(t: Translate, triggersOn: boolean, held: () => string | undefined) {
  const name = triggersOn ? held() : undefined;
  return name === FACTORY_PROFILE_NAME ? t("profile_factory_name") : name;
}

const activeName = (value: unknown) => (typeof value === "string" ? value : undefined);

function QuickSettings({ held }: { held: () => string | undefined }) {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = useReading(facade.document);
  if (!doc) return null;
  const triggersOn = doc.profileTriggersEnabled === true;
  const name = heldName(t, triggersOn, held);
  return (
    <>
      <ProfileChoice profiles={doc.profiles ?? []} active={activeName(doc.activeProfileName)} />
      <ShToggleRow
        label={t("settings_profile_triggers_label")}
        checked={triggersOn}
        onChange={(on) => void facade.preferences.set("profileTriggersEnabled", on)}
      />
      {name ? <Note>{t("native_qs_trigger_holds", { profile: name })}</Note> : null}
    </>
  );
}

function Notifications() {
  const { facade } = useScreen();
  const t = useTexts();
  const entries = useReading(historyOf(facade)).slice(0, NEWEST);
  const doc = useReading(facade.document);
  const ago = agoOf(facade);
  return (
    <>
      {entries.length === 0 ? <Note>{t("native_history_empty")}</Note> : null}
      {entries.map((entry, i) => (
        <ShValueRow
          key={`${entry.at}-${i}`}
          label={entry.title}
          description={entry.body}
          value={ago(entry.at)}
          focusable
          onActivate={entry.onActivate}
        />
      ))}
      <ShToggleRow
        label={t("notifications_disabled_label")}
        checked={doc?.notificationsDisabled === true}
        onChange={(on) => void facade.preferences.set("notificationsDisabled", on)}
      />
    </>
  );
}

function contentOf(screen: Screen, area: NativeArea, held: () => string | undefined) {
  return () => (
    <Surface screen={screen} surface="qam">
      {area === "quick-settings" ? <QuickSettings held={held} /> : <Notifications />}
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
