// The short dialogs the panel opens: a question with an optional switch, delete, rename, reset,
// the online privacy notice, saving a profile and the list of import choices.
import { ShButton, ShButtonSet, ShModal, ShTextField, ShToggleRow } from "@shelveslabs/ui";
import { type ReactNode, useId, useState } from "react";
import { CATEGORIES } from "../settings/categories";
import { Lines } from "./dialog-parts";
import type { Screen } from "./screen";
import { useScreen, useTexts } from "./screen";
import { toast } from "./toast";

export interface ConfirmOptions {
  readonly title: string;
  readonly body: string;
  readonly okText: string;
  readonly cancelText: string;
  readonly onConfirm: (toggled: boolean) => void;
  readonly onCancel?: () => void;
  /** A switch under the text, whose value the confirm hands back. */
  readonly toggleLabel?: string;
  readonly toggleDesc?: string;
  readonly toggleDefault?: boolean;
  readonly destructive?: boolean;
}

function ToggleChoice(p: {
  label: string;
  desc?: string;
  initial: boolean;
  onChange: (value: boolean) => void;
}) {
  const [on, setOn] = useState(p.initial);
  return (
    <ShToggleRow
      label={p.label}
      description={p.desc}
      checked={on}
      onChange={(value) => {
        setOn(value);
        p.onChange(value);
      }}
    />
  );
}

/** A question; ≡ confirms from anywhere in it. */
export function confirmAction(screen: Screen, o: ConfirmOptions): void {
  let toggled = o.toggleDefault ?? false;
  screen.confirm({
    title: o.title,
    description: o.body,
    confirmLabel: o.okText,
    cancelLabel: o.cancelText,
    confirmHint: o.okText,
    destructive: o.destructive,
    onConfirm: () => o.onConfirm(toggled),
    onCancel: o.onCancel,
    children: o.toggleLabel ? (
      <ToggleChoice
        label={o.toggleLabel}
        desc={o.toggleDesc}
        initial={toggled}
        onChange={(value) => {
          toggled = value;
        }}
      />
    ) : undefined,
  });
}

/** Asks before deleting a shelf or smart shelf, named by its title. */
/** Asks before deleting a shelf; `note` says what goes with it. */
export function confirmDelete(
  screen: Screen,
  title: string,
  remove: () => Promise<unknown>,
  note?: string,
): void {
  const t = screen.texts.current();
  screen.confirm({
    title: t("delete_shelf"),
    description: note ? <Lines lines={[title, note]} /> : title,
    confirmLabel: t("delete_shelf"),
    cancelLabel: t("cancel"),
    confirmHint: t("delete_shelf"),
    destructive: true,
    onConfirm: () =>
      void remove().then((removed) => {
        if (removed) toast(screen, "delete", t("toast_shelf_deleted"), "shelves");
      }),
  });
}

export type ResetScope = "all" | "shelves" | "smart";

const RESET_TEXTS: Readonly<Record<ResetScope, readonly [string, string, string, string]>> = {
  all: [
    "reset_all_confirm_title",
    "reset_all_confirm_desc",
    "reset_all_confirm_ok",
    "toast_settings_reset",
  ],
  shelves: [
    "reset_shelves_confirm_title",
    "reset_shelves_confirm_desc",
    "reset_shelves_confirm_ok",
    "toast_shelves_reset",
  ],
  smart: [
    "reset_smart_shelves_confirm_title",
    "reset_smart_shelves_confirm_desc",
    "reset_smart_shelves_confirm_ok",
    "toast_smart_shelves_reset",
  ],
};

// Everything resets every category; the shelves and the smart shelves have a command each.
const RESETS: Readonly<Record<ResetScope, (screen: Screen) => Promise<boolean>>> = {
  all: (screen) => screen.facade.resetCategories(CATEGORIES),
  shelves: (screen) => screen.facade.commands.reset("shelves"),
  smart: (screen) => screen.facade.commands.reset("smart"),
};

/** Everything, or only the shelves or the smart shelves. */
export function confirmReset(screen: Screen, scope: ResetScope) {
  const t = screen.texts.current();
  const [title, desc, ok, done] = RESET_TEXTS[scope];
  screen.confirm({
    title: t(title),
    description: t(desc),
    confirmLabel: t(ok),
    cancelLabel: t("cancel"),
    destructive: true,
    onConfirm: () =>
      void RESETS[scope](screen).then((reset) => {
        if (reset) toast(screen, "reset", t(done));
      }),
  });
}

function goOnWithoutRestorePoint(screen: Screen): Promise<boolean> {
  const t = screen.texts.current();
  return new Promise((resolve) => {
    screen.confirm({
      title: t("snapshot_title"),
      description: t("snapshot_safety_failed"),
      confirmLabel: t("snapshot_safety_continue"),
      cancelLabel: t("cancel"),
      destructive: true,
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });
}

/** Lets an import or a restore whose restore point could not be saved ask this screen whether to
 *  go on. */
export function answerRestorePoint(screen: Screen): () => void {
  return screen.facade.restorePoint.answerWith(() => goOnWithoutRestorePoint(screen));
}

function RenameDialog(p: {
  title: string;
  current: string;
  rename: (name: string) => Promise<unknown>;
  close: () => void;
}) {
  const t = useTexts();
  const id = useId();
  const [name, setName] = useState(p.current);
  const save = () => {
    const trimmed = name.trim();
    p.close();
    if (trimmed && trimmed !== p.current) void p.rename(trimmed);
  };
  return (
    <ShModal
      title={p.title}
      onCancel={p.close}
      onConfirm={save}
      confirmHint={t("save")}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={p.close}>
            {t("cancel")}
          </ShButton>
          <ShButton shape="wide" variant="primary" onActivate={save}>
            {t("save")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <ShTextField id={id} label={t("title")} value={name} onChange={setName} onSubmit={save} />
    </ShModal>
  );
}

/** A name in a field; only a changed, non-empty name is saved. */
export function openRename(
  screen: Screen,
  title: string,
  current: string,
  rename: (name: string) => Promise<unknown>,
): void {
  screen.open((close) => (
    <RenameDialog title={title} current={current} rename={rename} close={close} />
  ));
}

function PrivacyDialog(p: { accept: () => void; close: () => void }) {
  const t = useTexts();
  const accept = () => {
    p.close();
    p.accept();
  };
  return (
    <ShModal
      title={t("online_privacy_title")}
      onCancel={p.close}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={p.close}>
            {t("close")}
          </ShButton>
          <ShButton shape="wide" variant="primary" onActivate={accept}>
            {t("online_privacy_accept")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <div className="sh-text-body">{t("online_privacy_body")}</div>
      <div className="sh-text-desc">
        <div>📋 {t("online_privacy_item_wishlist")}</div>
        <div>💰 {t("online_privacy_item_price")}</div>
        <div>🌐 {t("online_privacy_item_store")}</div>
        <div>💬 {t("online_privacy_item_languages")}</div>
      </div>
    </ShModal>
  );
}

/** What the online features fetch; accepting runs `accept`, Close runs nothing. */
export function openOnlinePrivacy(screen: Screen, accept: () => void): void {
  screen.open((close) => <PrivacyDialog accept={accept} close={close} />);
}

function SaveProfileDialog({ close }: { close: () => void }) {
  const { facade } = useScreen();
  const t = useTexts();
  const id = useId();
  const [name, setName] = useState("");
  const [linkShelves, setLinkShelves] = useState(true);
  const [error, setError] = useState<string>();

  const problem = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return t("profile_save_name_required");
    const taken = (facade.document.current()?.profiles ?? []).some(
      (p) => p.name?.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    return taken ? t("profile_save_name_taken") : undefined;
  };
  const save = async () => {
    const wrong = problem(name);
    if (wrong) return setError(wrong);
    const made = await facade.profiles.create(name.trim(), linkShelves);
    if (!made) return setError(t("profile_save_failed"));
    close();
  };
  return (
    <ShModal
      title={t("profile_save_as")}
      description={t("profile_save_description")}
      onCancel={close}
      onConfirm={() => void save()}
      confirmHint={t("profile_save_action")}
      closeModal={close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={close}>
            {t("profile_cancel")}
          </ShButton>
          <ShButton shape="wide" variant="primary" onActivate={() => void save()}>
            {t("profile_save_action")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <ShTextField
        id={id}
        inline
        label={t("profile_save_as")}
        value={name}
        autoFocus
        onChange={(value) => {
          setName(value);
          setError(undefined);
        }}
      />
      {error ? <div className="ds-note">{error}</div> : null}
      <ShToggleRow
        label={t("profile_link_shelves_label")}
        description={t("profile_link_shelves_desc")}
        checked={linkShelves}
        onChange={setLinkShelves}
      />
    </ShModal>
  );
}

export function openSaveProfile(screen: Screen): void {
  screen.open((close) => <SaveProfileDialog close={close} />);
}

export interface ImportChoice {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly run: () => void;
}

function ImportChoicesDialog(p: {
  title: string;
  choices: readonly ImportChoice[];
  close: () => void;
}) {
  return (
    <ShModal title={p.title} onCancel={p.close} closeModal={p.close}>
      {p.choices.map((choice) => (
        <ShButton
          key={choice.id}
          align="start"
          icon={choice.icon}
          okLabel={choice.label}
          onActivate={() => {
            p.close();
            choice.run();
          }}
        >
          {choice.label}
        </ShButton>
      ))}
    </ShModal>
  );
}

export function openImportChoices(
  screen: Screen,
  title: string,
  choices: readonly ImportChoice[],
): void {
  screen.open((close) => <ImportChoicesDialog title={title} choices={choices} close={close} />);
}
