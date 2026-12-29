// The Native integrations row right after Enabled, its section with one switch per area, and the
// dialog that asks before a section goes into one of the client's tabs.
import { ShButton, ShButtonSet, ShModal, ShToggleRow } from "@shelveslabs/ui";
import { useState } from "react";
import {
  acceptedPatch,
  areaPatch,
  areasOn,
  hiddenFromPanel,
  hiddenPatch,
  NATIVE_AREAS,
  type NativeArea,
  nativeOn,
  shownPatch,
  toAccept,
} from "../../native/areas";
import type { NativeStatus } from "../../native/sections";
import { PuzzleIcon } from "../icons";
import { onOff } from "../in-use";
import { FieldRow, Section, Toggle, usePanelView } from "../panel/rows";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { nativeOf, useNativeStatuses } from "./kept";

const AREA_LABELS: Readonly<Record<NativeArea, string>> = {
  "quick-settings": "native_area_quick_settings",
};

// The keys the column hides each area's rows by.
const AREA_KEYS: Readonly<Record<NativeArea, { row: string; hide: string }>> = {
  "quick-settings": { row: "nativeAreaQuickSettings", hide: "nativeHideQuickSettings" },
};

const NATIVE_SECTION = "nativeIntegrations";

const CONSENT_ITEMS: Readonly<Record<NativeArea, string>> = {
  "quick-settings": "native_consent_area_quick_settings",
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

function HideRow({ area }: { area: NativeArea }) {
  const { facade, doc, t } = usePanelView();
  const hide = (on: boolean) =>
    void facade.preferences.setFields(on ? hiddenPatch(doc, area) : shownPatch(doc, area));
  const meanwhile = nativeOf(facade)?.meanwhile(area) === true;
  const hidden = hiddenFromPanel(doc, area);
  return (
    <FieldRow
      field={AREA_KEYS[area].hide}
      label={t("native_hide_from_panel")}
      inUse={hidden && areasOn(doc).includes(area)}
      shown={onOff(t, true)}
      back={() => hide(false)}
      indent={1}
    >
      {(eye) => (
        <ShToggleRow
          label={t("native_hide_from_panel")}
          description={meanwhile ? t("native_hide_shown_meanwhile") : undefined}
          checked={hidden}
          after={eye}
          onChange={hide}
        />
      )}
    </FieldRow>
  );
}

const statusText = (t: Translate, status: NativeStatus) => {
  const text = STATUS_TEXTS[status];
  return text ? t(text) : undefined;
};

function AreaRow({ area }: { area: NativeArea }) {
  const screen = useScreen();
  const { facade, doc, t, shows } = usePanelView();
  useNativeStatuses(facade);
  const { row } = AREA_KEYS[area];
  const sections = nativeOf(facade);
  const status = sections?.status(area) ?? "off";
  const on = areasOn(doc).includes(area);
  const off = () => void facade.preferences.setFields(areaPatch(doc, area, false));
  return (
    <>
      <FieldRow
        field={row}
        label={t(AREA_LABELS[area])}
        inUse={on}
        shown={onOff(t, true)}
        back={off}
      >
        {(eye) => (
          <ShToggleRow
            label={t(AREA_LABELS[area])}
            description={statusText(t, status)}
            checked={on}
            after={eye}
            onChange={(next) => (next ? turnOn(screen, area) : off())}
          >
            <HideRow area={area} />
          </ShToggleRow>
        )}
      </FieldRow>
      {shows(row) ? null : <HideRow area={area} />}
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
  const on = areasOn(doc).length;
  return (
    <Section
      id={NATIVE_SECTION}
      icon={<PuzzleIcon />}
      title={t("native_integrations_manage")}
      count={on}
      initialOpen={false}
      inUse={on > 0}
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
