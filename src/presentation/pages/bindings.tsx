// The Bindings tab: the card's and the navigation's combinations, each with its keyboard line, and
// the capture that reads the Input port in a dialog.
import {
  type ShComboKey,
  ShButton,
  ShComboRow,
  ShKeyCombo,
  ShModal,
  type ShMarkButton,
} from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import {
  type BindingAction,
  type BindingError,
  buttonBindings,
  buttonError,
  buttonParts,
  CARD_ACTIONS,
  collisions,
  DEFAULT_BUTTONS,
  DEFAULT_KEYS,
  keyBindings,
  keyError,
  keyParts,
  NAV_ACTIONS,
} from "../../bindings/bindings";
import { type CaptureEnd, capture } from "../../bindings/input";
import { confirmAction } from "../dialogs";
import { BanIcon, CheckIcon, GamepadIcon, RefreshIcon, TargetIcon, TrashIcon } from "../icons";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { PageSection, PrefToggle, useDoc } from "./page";

type Doc = Record<string, unknown>;

export const ACTION_TEXTS: Readonly<Record<BindingAction, string>> = {
  cardHideRemove: "binding_card_hide_remove",
  cardHighlightToggle: "binding_card_highlight",
  cardQuickLaunch: "binding_card_quick_launch",
  navSearch: "binding_nav_search",
  navSideNav: "binding_nav_sidenav",
  navSidecarOpen: "binding_nav_sidecar_open",
  navSidecarClose: "binding_nav_sidecar_close",
};

const CARD = new Set<string>(CARD_ACTIONS);

const MARKS: Readonly<Record<string, ShMarkButton>> = {
  A: "OK",
  B: "CANCEL",
  X: "SECONDARY",
  Y: "OPTIONS",
  L1: "BUMPER_LEFT",
  R1: "BUMPER_RIGHT",
  L2: "TRIGGER_LEFT",
  R2: "TRIGGER_RIGHT",
  VIEW: "SELECT",
  MENU: "START",
  DPAD_UP: "DIR_UP",
  DPAD_DOWN: "DIR_DOWN",
  DPAD_LEFT: "DIR_LEFT",
  DPAD_RIGHT: "DIR_RIGHT",
};

const keyName = (code: string) =>
  code.startsWith("Key")
    ? code.slice(3)
    : code.startsWith("Digit")
      ? code.slice(5)
      : code.startsWith("Control")
        ? "CTRL"
        : code.startsWith("Alt")
          ? "ALT"
          : code.startsWith("Shift")
            ? "SHIFT"
            : code.toUpperCase();

/** A combination's parts as marks and keys; a double press as one part. */
export function comboKeys(combo: string | null, keyboard: boolean): ShComboKey[] {
  if (!combo) return [];
  const parts = keyboard ? keyParts(combo) : buttonParts(combo);
  const shown = parts.length === 2 && parts[0] === parts[1] ? [parts[0] as string] : parts;
  return shown.map((part) => {
    if (keyboard) return { key: keyName(part) };
    const mark = MARKS[part];
    return mark ? { button: mark } : { key: part };
  });
}

const isDouble = (combo: string | null, keyboard: boolean) => {
  if (!combo) return false;
  const parts = keyboard ? keyParts(combo) : buttonParts(combo);
  return parts.length === 2 && parts[0] === parts[1];
};

function CaptureDialog(p: {
  title: string;
  keyboard: boolean;
  close: () => void;
  done: (end: CaptureEnd) => void;
}) {
  const { facade } = useScreen();
  const t = useTexts();
  const [parts, setParts] = useState<readonly string[]>([]);
  const [heard, setHeard] = useState<{ number?: number; name?: string }>();
  useEffect(() => {
    const { input, environment } = facade.ports;
    if (!input || !environment) return;
    return capture({
      input,
      environment,
      keyboard: p.keyboard,
      parts: setParts,
      heard: setHeard,
      end: (end) => {
        p.close();
        p.done(end);
      },
    });
  }, [facade, p]);
  return (
    <ShModal
      title={p.title}
      description={t("binding_capture_hint")}
      onCancel={p.close}
      closeModal={p.close}
      actions={
        <ShButton shape="wide" onActivate={p.close}>
          {t("binding_cancel")}
        </ShButton>
      }
    >
      <div className="ds-capture">
        {parts.length ? (
          <ShKeyCombo keys={comboKeys(parts.join("+"), p.keyboard)} />
        ) : (
          <span>{t("binding_waiting")}</span>
        )}
      </div>
      {!p.keyboard && heard ? (
        <div className="ds-capture__raw">
          raw id {heard.number} {heard.name ? `→ ${heard.name}` : "→ (unmapped)"}
        </div>
      ) : null}
    </ShModal>
  );
}

function openCapture(
  screen: Screen,
  title: string,
  keyboard: boolean,
  done: (end: CaptureEnd) => void,
) {
  screen.open((close) => (
    <CaptureDialog title={title} keyboard={keyboard} close={close} done={done} />
  ));
}

// Switching a combination off or back on, drawn as the mark of what it will do.
function offAction(t: Translate, off: boolean, onActivate: () => void, disabled?: boolean) {
  return {
    id: "off",
    label: t(off ? "binding_enable" : "binding_disable"),
    icon: off ? <CheckIcon size={16} /> : <BanIcon size={16} />,
    disabled,
    onActivate,
  };
}

function BindingRow(p: { action: BindingAction; doc: Doc; off: boolean; collides: boolean }) {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const [error, setError] = useState<BindingError>();
  const [keyErrorShown, setKeyError] = useState<BindingError>();
  const { action, doc } = p;
  const saved = (doc.buttonBindings ?? {}) as Doc;
  const buttonsOff =
    (doc.buttonBindingsDisabled as string[] | undefined)?.includes(action) ?? false;
  const keysOff = (doc.keyboardBindingsDisabled as string[] | undefined)?.includes(action) ?? false;
  const combo = buttonBindings({
    ...doc,
    buttonBindingsDisabled: [],
    cardActionShortcutsEnabled: true,
  })[action];
  const keyCombo = keyBindings({
    ...doc,
    keyboardBindingsDisabled: [],
    cardActionShortcutsEnabled: true,
  })[action];
  const off = p.off || buttonsOff;
  const keyOff = p.off || keysOff;
  const canCapture = !!facade.ports.input;
  const label = t(ACTION_TEXTS[action]);
  const prefs = facade.preferences;
  const captureButtons = () =>
    openCapture(screen, label, false, (end) => {
      if (end.kind === "reserved") return setError("reserved");
      if (end.kind !== "kept") return;
      const why = buttonError(end.combo);
      setError(why);
      if (!why) void prefs.setBinding(action, end.combo);
    });
  const captureKeys = () =>
    openCapture(screen, `${label} · ${t("binding_keyboard_label")}`, true, (end) => {
      if (end.kind === "reserved") return setKeyError("reserved");
      if (end.kind !== "kept") return;
      const why = keyError(end.combo);
      setKeyError(why);
      if (!why) void prefs.setBinding(action, end.combo, true);
    });
  const unset = (offNow: boolean, text: string | null) =>
    offNow ? t("binding_disabled") : text ? "" : t("binding_unset");
  return (
    <div className={p.collides ? "ds-binding ds-binding--collides" : "ds-binding"}>
      <ShComboRow
        label={label}
        combo={off ? [] : comboKeys(combo, false)}
        comboLabel={combo ?? undefined}
        unsetLabel={unset(off, null)}
        actions={[
          ...(canCapture
            ? [
                {
                  id: "capture",
                  label: t("binding_capture"),
                  icon: <TargetIcon size={16} />,
                  onActivate: captureButtons,
                },
              ]
            : []),
          offAction(t, buttonsOff, () => void prefs.setBindingOff(action, !buttonsOff)),
          ...(CARD.has(action)
            ? [
                {
                  id: "delete",
                  label: t("binding_delete"),
                  icon: <TrashIcon size={16} />,
                  disabled: !saved[action],
                  onActivate: () => void prefs.setBinding(action, null),
                },
              ]
            : []),
          {
            id: "reset",
            label: t("binding_reset"),
            icon: <RefreshIcon size={16} />,
            onActivate: () => {
              void prefs.setBinding(action, DEFAULT_BUTTONS[action]);
              if (buttonsOff) void prefs.setBindingOff(action, false);
            },
          },
        ]}
      />
      {!off && isDouble(combo, false) ? <span className="ds-binding__double">×2</span> : null}
      {error ? <div className="ds-binding__error">{t(`binding_error_${error}`)}</div> : null}
      <ShComboRow
        label={t("binding_keyboard_label")}
        combo={keyOff ? [] : comboKeys(keyCombo, true)}
        unsetLabel={unset(keyOff, keyCombo)}
        actions={[
          ...(canCapture
            ? [
                {
                  id: "capture",
                  label: t("binding_capture"),
                  icon: <TargetIcon size={16} />,
                  onActivate: captureKeys,
                },
              ]
            : []),
          offAction(t, keysOff, () => void prefs.setBindingOff(action, !keysOff, true), !keyCombo),
          {
            id: "delete",
            label: t("binding_delete"),
            icon: <TrashIcon size={16} />,
            disabled: !keyCombo,
            onActivate: () => void prefs.setBinding(action, null, true),
          },
        ]}
      />
      {keyErrorShown ? (
        <div className="ds-binding__error">{t(`binding_error_${keyErrorShown}`)}</div>
      ) : null}
      {p.collides ? <div className="ds-binding__collision">{t("binding_collision")}</div> : null}
    </div>
  );
}

function resetScope(screen: Screen, actions: readonly BindingAction[]) {
  const t = screen.texts.current();
  const pick = <T,>(from: Readonly<Record<BindingAction, T>>) =>
    Object.fromEntries(actions.map((a) => [a, from[a]])) as Record<string, T>;
  confirmAction(screen, {
    title: t("binding_reset_scope"),
    body: t("settings_confirm_irreversible"),
    okText: t("binding_reset_scope"),
    cancelText: t("cancel"),
    onConfirm: () =>
      void screen.facade.preferences.resetBindings(pick(DEFAULT_BUTTONS), pick(DEFAULT_KEYS)),
  });
}

const WAITS_FOR: Partial<Record<BindingAction, string>> = {
  navSearch: "contextSearchEnabled",
  navSideNav: "sideNavEnabled",
};

/** The navigation's actions whose own feature is on. */
export const navActions = (doc: Doc) =>
  NAV_ACTIONS.filter((action) => {
    const field = WAITS_FOR[action];
    return !field || doc[field] === true;
  });

export function BindingsTab() {
  const screen = useScreen();
  const t = useTexts();
  const doc = useDoc();
  if (!doc) return null;
  const cardsOn = doc.cardActionShortcutsEnabled !== false;
  const colliding = new Set(collisions(buttonBindings(doc)).flat());
  const nav = navActions(doc);
  const reset = (actions: readonly BindingAction[]) => (
    <ShButton
      shape="square"
      ariaLabel={t("binding_reset_scope")}
      icon={<RefreshIcon size={12} />}
      onActivate={() => resetScope(screen, actions)}
    />
  );
  const rows = (actions: readonly BindingAction[], off: boolean) =>
    actions.map((action) => (
      <BindingRow
        key={action}
        action={action}
        doc={doc}
        off={off}
        collides={colliding.has(action)}
      />
    ));
  return (
    <>
      <PageSection
        id="bindings-card"
        title={t("settings_card_bindings_group")}
        count={CARD_ACTIONS.length}
        icon={<GamepadIcon size={14} />}
        initialOpen
        after={reset(CARD_ACTIONS)}
      >
        <PrefToggle
          field="cardActionShortcutsEnabled"
          label={t("card_action_shortcuts_enabled")}
          absent
        />
        <div className="ds-page-hint">{t("binding_help")}</div>
        {rows(CARD_ACTIONS, !cardsOn)}
      </PageSection>
      <PageSection
        id="bindings-nav"
        title={t("settings_nav_bindings_title")}
        count={nav.length}
        icon={<TargetIcon size={14} />}
        initialOpen
        after={reset(nav)}
      >
        {rows(nav, false)}
      </PageSection>
    </>
  );
}
