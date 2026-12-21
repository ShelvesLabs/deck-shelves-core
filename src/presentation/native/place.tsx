// What the section in the client's Quick Settings tab holds, put in again in each language.
import { ShNavRow, ShToggleRow } from "@shelveslabs/ui";
import type { NativeArea } from "../../native/areas";
import { nativeSections } from "../../native/sections";
import { FACTORY_PROFILE_NAME } from "../../profiles/profiles";
import type { TabSectionsPort } from "../../ports";
import { PersonIcon } from "../icons";
import { openSettings } from "../pages/page";
import { ProfileChoice } from "../panel/profiles";
import { Note } from "../panel/rows";
import { type Screen, Surface, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { keepNative } from "./kept";

const LABELS: Readonly<Record<NativeArea, string>> = {
  "quick-settings": "native_section_quick_settings",
};

// The profile a trigger holds, in the user's words, while the triggers are on.
function heldName(t: Translate, triggersOn: boolean, held: () => string | undefined) {
  const name = triggersOn ? held() : undefined;
  return name === FACTORY_PROFILE_NAME ? t("profile_factory_name") : name;
}

const activeName = (value: unknown) => (typeof value === "string" ? value : undefined);

// The active profile and the triggers' switch, then a short row that opens the settings on
// Profiles. The switch is the library's own row here, as in the panel and on the page. The
// last row keeps a small gap from whatever the client draws below the section.
function QuickSettings({ held }: { held: () => string | undefined }) {
  const screen = useScreen();
  const t = useTexts();
  const doc = useReading(screen.facade.document);
  if (!doc) return null;
  const triggersOn = doc.profileTriggersEnabled === true;
  const name = heldName(t, triggersOn, held);
  return (
    <>
      <ProfileChoice profiles={doc.profiles ?? []} active={activeName(doc.activeProfileName)} />
      <ShToggleRow
        own
        label={t("settings_profile_triggers_label")}
        checked={triggersOn}
        onChange={(on) => void screen.facade.preferences.set("profileTriggersEnabled", on)}
      />
      {name ? <Note>{t("native_qs_trigger_holds", { profile: name })}</Note> : null}
      <ShNavRow
        className="ds-short-row ds-native-end"
        icon={<PersonIcon size={16} />}
        label={t("native_qs_manage_profiles")}
        okLabel={t("native_qs_manage_profiles")}
        onActivate={() => openSettings(screen, "profiles")}
      />
    </>
  );
}

function contentOf(screen: Screen, held: () => string | undefined) {
  return () => (
    <Surface screen={screen} surface="qam">
      <QuickSettings held={held} />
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
    content: () => contentOf(screen, held),
    log: facade.log.logger(),
  });
  const stops = [keepNative(facade, sections), texts.subscribe(sections.relabel)];
  return () => {
    for (const stop of stops.reverse()) stop();
    sections.stop();
  };
}
