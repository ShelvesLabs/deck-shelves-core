// The Native integrations row right after Enabled, its section with one switch per area, and the
// dialog that asks before a section goes into one of the client's tabs.
import { ShButton, ShButtonSet, ShModal, ShToggleRow } from "@shelveslabs/ui";
import { useState } from "react";
import {
  acceptedPatch,
  areaPatch,
  areasOn,
  type HideState,
  hiddenPatch,
  hideState,
  NATIVE_AREAS,
  type NativeArea,
  nativeOn,
  shownPatch,
  toAccept,
} from "../../native/areas";
import type { NativeStatus } from "../../native/sections";
import { PuzzleIcon } from "../icons";
import { Section, Toggle, useEye, usePanelView } from "../panel/rows";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { nativeOf, useNativeStatuses } from "./kept";

const AREA_LABELS: Readonly<Record<NativeArea, string>> = {
  "quick-settings": "native_area_quick_settings",
  notifications: "native_area_notifications",
};

// The keys the column hides each area's rows by.
const AREA_KEYS: Readonly<Record<NativeArea, { row: string; hide: string }>> = {
  "quick-settings": { row: "nativeAreaQuickSettings", hide: "nativeHideQuickSettings" },
  notifications: { row: "nativeAreaNotifications", hide: "nativeHideNotifications" },
};

const NATIVE_SECTION = "nativeIntegrations";

const CONSENT_ITEMS: Readonly<Record<NativeArea, string>> = {
  "quick-settings": "native_consent_area_quick_settings",
  notifications: "native_consent_area_notifications",
};

const STATUS_TEXTS: Partial<Record<NativeStatus, string>> = {
  paused: "native_status_paused",
  "standing-by": "native_status_other_copy",
  waiting: "native_status_waiting",
  unsupported: "native_status_unsupported",
  unavailable: "native_status_unavailable",
  failed: "native_status_failed",
  live: "native_status_live",
};

function ConsentDialog(p: { areas: readonly NativeArea[]; close: () => void }) {
  const { facade } = useScreen();
  const t = useTexts();
  const [off, setOff] = useState<readonly NativeArea[]>([]);
  const flip = (area: NativeArea, on: boolean) =>
    setOff((now) => (on ? now.filter((a) => a !== area) : [...now, area]));
  const accept = () => {
    p.close();
    const kept = p.areas.filter((area) => !off.includes(area));
    void facade.preferences.setFields(acceptedPatch(facade.document.current(), p.areas, kept));
  };
  return (
    <ShModal
      title={t("native_consent_title")}
      onCancel={p.close}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={p.close}>
            {t("cancel")}
          </ShButton>
          <ShButton shape="wide" variant="primary" onActivate={accept}>
            {t("native_consent_accept")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <div className="sh-text-body">{t("native_consent_body")}</div>
      {p.areas.map((area) => (
        <ShToggleRow
          key={area}
          label={t(CONSENT_ITEMS[area])}
          checked={!off.includes(area)}
          onChange={(on) => flip(area, on)}
        />
      ))}
      <div className="sh-text-desc">
        <div>{t("native_consent_keep")}</div>
        <div>{t("native_consent_restore")}</div>
        <div>{t("native_consent_network")}</div>
      </div>
    </ShModal>
  );
}

function askFirst(screen: Screen, areas: readonly NativeArea[]) {
  screen.open((close) => <ConsentDialog areas={areas} close={close} />);
}

function turnOn(screen: Screen, area?: NativeArea) {
  const { facade } = screen;
  const doc = facade.document.current();
  const listed = toAccept(doc, area);
  if (listed.length > 0) return askFirst(screen, listed);
  const patch = area ? areaPatch(doc, area, true) : { nativeIntegrationsEnabled: true };
  void facade.preferences.setFields(patch);
}

function hideNote(t: Translate, state: HideState, meanwhile: boolean): string | undefined {
  if (meanwhile) return t("native_hide_shown_meanwhile");
  return state === "partial" ? t("native_hide_partial") : undefined;
}

function HideRow({ area }: { area: NativeArea }) {
  const view = usePanelView();
  const { facade, doc, t } = view;
  const key = AREA_KEYS[area].hide;
  const eye = useEye(key);
  if (!view.column && view.isHidden(key)) return null;
  const state = hideState(doc, area);
  const hide = (on: boolean) =>
    void facade.preferences.setFields(on ? hiddenPatch(doc, area) : shownPatch(doc, area));
  return (
    <ShToggleRow
      label={t("native_hide_from_panel")}
      description={hideNote(t, state, nativeOf(facade)?.meanwhile(area) === true)}
      checked={state === "on"}
      after={eye}
      onChange={hide}
    />
  );
}

function UnreadDotRow() {
  const { facade, doc, t } = usePanelView();
  return (
    <Toggle
      field="notificationsUnreadDotHidden"
      label={t("native_unread_dot")}
      checked={doc.notificationsUnreadDotHidden !== true}
      onChange={(on) => void facade.preferences.set("notificationsUnreadDotHidden", !on)}
    />
  );
}

function AreaOptions({ area }: { area: NativeArea }) {
  return (
    <>
      <HideRow area={area} />
      {area === "notifications" ? <UnreadDotRow /> : null}
    </>
  );
}

function AreaRow({ area }: { area: NativeArea }) {
  const screen = useScreen();
  const view = usePanelView();
  const { facade, doc, t } = view;
  useNativeStatuses(facade);
  const eye = useEye(AREA_KEYS[area].row);
  if (!view.column && view.isHidden(AREA_KEYS[area].row)) return null;
  const sections = nativeOf(facade);
  const status = sections?.status(area) ?? "off";
  const text = STATUS_TEXTS[status];
  const turn = (on: boolean) =>
    on ? turnOn(screen, area) : void facade.preferences.setFields(areaPatch(doc, area, false));
  return (
    <>
      <ShToggleRow
        label={t(AREA_LABELS[area])}
        description={text ? t(text) : undefined}
        checked={areasOn(doc).includes(area)}
        after={eye}
        onChange={turn}
      >
        <AreaOptions area={area} />
      </ShToggleRow>
      {status === "failed" ? (
        <ShButtonSet align="start">
          <ShButton onActivate={() => sections?.retry(area)}>{t("native_retry")}</ShButton>
        </ShButtonSet>
      ) : null}
    </>
  );
}

// The panel leaves the section out while the user hid it; the column always draws it, with its eye.
function AreasSection() {
  const { doc, t, column } = usePanelView();
  const hidden =
    Array.isArray(doc.qamHiddenSections) && doc.qamHiddenSections.includes(NATIVE_SECTION);
  if (hidden && !column) return null;
  return (
    <Section
      id={NATIVE_SECTION}
      icon={<PuzzleIcon />}
      title={t("native_integrations_manage")}
      count={areasOn(doc).length}
      initialOpen={false}
    >
      {NATIVE_AREAS.map((area) => (
        <AreaRow key={area} area={area} />
      ))}
    </Section>
  );
}

/** The row and, while it is on, the section with the areas; nothing without the Tab sections
 *  port. */
export function NativeIntegrations() {
  const screen = useScreen();
  const { facade, doc, t } = usePanelView();
  if (!facade.ports.tabSections) return null;
  const on = nativeOn(doc);
  const turn = (next: boolean) =>
    next ? turnOn(screen) : void facade.preferences.set("nativeIntegrationsEnabled", false);
  return (
    <>
      <Toggle
        field="nativeIntegrationsEnabled"
        label={t("native_integrations_enabled")}
        checked={on}
        onChange={turn}
      />
      {on ? <AreasSection /> : null}
    </>
  );
}
