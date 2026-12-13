// The Profiles tab: the list with the Default first and each profile's actions, saving the current
// settings as a profile, the profiles' file, and the active profile.
import {
  ShButton,
  ShButtonSet,
  ShFocusable,
  ShItemCard,
  ShSection,
  ShTag,
  ShTextField,
  ShToggleRow,
} from "@shelveslabs/ui";
import { type ReactNode, useId, useState } from "react";
import { FACTORY_PROFILE_ID, FACTORY_PROFILE_NAME } from "../../profiles/profiles";
import type { Profile } from "../../settings/model";
import { confirmAction } from "../dialogs";
import { FALLBACK_FOLDER } from "../files";
import { joinPath } from "../folders";
import { openTriggerDialog } from "../editor/rules";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  PencilIcon,
  PersonIcon,
  PlayIcon,
  SaveIcon,
  StackIcon,
  TargetIcon,
  TrashIcon,
  UploadIcon,
  XIcon,
} from "../icons";
import { profileFile } from "../panel/profiles";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { PageSection, PrefToggle, useDoc } from "./page";

const PROFILES_FILE = "deck-shelves-profiles.json";

const defaultFolder = async (screen: Screen) =>
  (await screen.facade.backups.defaultFolder()) || FALLBACK_FOLDER;

function askApply(screen: Screen, t: Translate, profile: Profile) {
  const factory = profile.id === FACTORY_PROFILE_ID;
  const { profiles } = screen.facade;
  confirmAction(screen, {
    title: t("settings_profiles_apply_confirm_title"),
    body: factory
      ? t("settings_profiles_factory_confirm_message")
      : profile.linkShelves
        ? t("settings_profiles_apply_confirm_message")
        : t("settings_profiles_apply_confirm_message_keep_shelves"),
    okText: t("settings_profiles_apply"),
    cancelText: t("settings_profiles_cancel"),
    ...(factory ? { toggleLabel: t("settings_profiles_factory_reset_shelves") } : {}),
    onConfirm: (resetShelves) =>
      void (factory ? profiles.applyFactory(resetShelves) : profiles.apply(profile.id)),
  });
}

function Square(p: { label: string; icon: ReactNode; on?: boolean; onActivate: () => void }) {
  return (
    <ShButton
      shape="square"
      ariaLabel={p.label}
      variant={p.on ? "primary" : undefined}
      icon={p.icon}
      onActivate={p.onActivate}
    />
  );
}

function ProfileCard(p: { profile: Profile; active: boolean; triggersOn: boolean }) {
  const screen = useScreen();
  const t = useTexts();
  const id = useId();
  const { profile } = p;
  const { profiles } = screen.facade;
  const factory = profile.id === FACTORY_PROFILE_ID;
  const [renaming, setRenaming] = useState<string>();
  if (renaming !== undefined) {
    const done = () => {
      const next = renaming.trim();
      setRenaming(undefined);
      if (next) void profiles.rename(profile.id, next);
    };
    return (
      <ShItemCard
        title={
          <ShTextField
            inline
            id={id}
            label={t("settings_profiles_rename")}
            value={renaming}
            onChange={setRenaming}
            onSubmit={done}
          />
        }
        actions={
          <ShFocusable className="ds-row-buttons" flow="horizontal">
            <Square
              label={t("settings_profiles_save_action")}
              icon={<CheckIcon size={14} />}
              onActivate={done}
            />
            <Square
              label={t("settings_profiles_cancel")}
              icon={<XIcon size={14} />}
              onActivate={() => setRenaming(undefined)}
            />
          </ShFocusable>
        }
      />
    );
  }
  const exportOne = () =>
    void defaultFolder(screen).then((folder) =>
      profiles.exportTo(profileFile(folder, profile.name), profile.id),
    );
  const remove = () =>
    confirmAction(screen, {
      title: t("settings_profiles_delete_confirm_title"),
      body: t("settings_profiles_delete_confirm_message"),
      okText: t("settings_profiles_delete"),
      cancelText: t("settings_profiles_cancel"),
      onConfirm: () => void profiles.remove(profile.id),
    });
  return (
    <ShItemCard
      selected={p.active}
      title={factory ? t("profile_factory_name") : profile.name}
      tag={
        <>
          {p.active ? <ShTag tone="info" label={t("settings_profiles_active")} /> : null}
          {profile.linkShelves ? <ShTag label={t("profile_includes_shelves")} /> : null}
        </>
      }
      subtitle={profile.createdAt ? profile.createdAt.slice(0, 10) : undefined}
      actions={
        <ShFocusable className="ds-row-buttons" flow="horizontal">
          <Square
            label={t("settings_profiles_apply")}
            icon={<PlayIcon size={14} />}
            onActivate={() => askApply(screen, t, profile)}
          />
          {p.triggersOn ? (
            <Square
              label={t("settings_profiles_set_trigger")}
              icon={<TargetIcon size={14} />}
              on={!!profile.trigger}
              onActivate={() => openTriggerDialog(screen, profile.id, profile.trigger)}
            />
          ) : null}
          {factory ? (
            <ShTag label={t("settings_profiles_factory_badge")} />
          ) : (
            <>
              <Square
                label={t(
                  profile.linkShelves
                    ? "profile_unlink_shelves_action"
                    : "profile_link_shelves_action",
                )}
                icon={<StackIcon size={14} />}
                on={profile.linkShelves === true}
                onActivate={() => void profiles.setLinkShelves(profile.id, !profile.linkShelves)}
              />
              <Square
                label={t("settings_profiles_update")}
                icon={<SaveIcon size={14} />}
                onActivate={() => void profiles.update(profile.id)}
              />
              <Square
                label={t("settings_profiles_duplicate")}
                icon={<CopyIcon size={14} />}
                onActivate={() => void profiles.duplicate(profile.id)}
              />
              <Square
                label={t("settings_profiles_rename")}
                icon={<PencilIcon size={14} />}
                onActivate={() => setRenaming(profile.name)}
              />
              <Square
                label={t("settings_profiles_export")}
                icon={<UploadIcon size={14} />}
                onActivate={exportOne}
              />
              <Square
                label={t("settings_profiles_delete")}
                icon={<TrashIcon size={14} />}
                onActivate={remove}
              />
            </>
          )}
        </ShFocusable>
      }
    />
  );
}

function SaveProfile() {
  const { facade } = useScreen();
  const t = useTexts();
  const id = useId();
  const [name, setName] = useState("");
  const [link, setLink] = useState(true);
  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    void facade.profiles.create(trimmed, link).then((made) => {
      if (made) setName("");
    });
  };
  return (
    <ShSection
      variant="page"
      title={t("settings_profiles_save_title")}
      note={t("settings_profiles_save_desc")}
    >
      <ShToggleRow
        label={t("profile_link_shelves_label")}
        description={t("profile_link_shelves_desc")}
        checked={link}
        onChange={setLink}
      />
      <div className="ds-page-row">
        <ShTextField
          inline
          id={id}
          label={t("settings_profiles_save_title")}
          value={name}
          onChange={setName}
          onSubmit={save}
        />
        <ShButton
          shape="square"
          ariaLabel={t("settings_profiles_save_action")}
          icon={<SaveIcon size={14} />}
          disabled={!name.trim()}
          onActivate={save}
        />
      </div>
    </ShSection>
  );
}

export function ProfilesTab() {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const doc = useDoc();
  if (!doc) return null;
  const saved = (doc.profiles as Profile[] | undefined) ?? [];
  const factory: Profile = {
    id: FACTORY_PROFILE_ID,
    name: FACTORY_PROFILE_NAME,
    createdAt: "",
    snapshot: {},
    trigger: doc.factoryProfileTrigger as Profile["trigger"],
  };
  const active = typeof doc.activeProfileName === "string" ? doc.activeProfileName : undefined;
  const triggersOn = doc.profileTriggersEnabled === true;
  const exportAll = () =>
    void defaultFolder(screen).then((folder) =>
      facade.profiles.exportTo(joinPath(folder, PROFILES_FILE)),
    );
  const importAll = () =>
    void defaultFolder(screen).then((folder) =>
      facade.profiles.importFrom(joinPath(folder, PROFILES_FILE), "merge"),
    );
  return (
    <>
      <PageSection
        id="profiles-list"
        title={t("settings_profiles_list_title")}
        count={saved.length}
        icon={<PersonIcon size={14} />}
        initialOpen
      >
        <div className="ds-page-hint">{t("settings_profiles_list_desc")}</div>
        <PrefToggle field="profileTriggersEnabled" label={t("settings_profile_triggers_label")} />
        {[factory, ...saved].map((profile) => (
          <ProfileCard
            key={profile.id}
            profile={profile}
            active={active === profile.name}
            triggersOn={triggersOn}
          />
        ))}
      </PageSection>
      <SaveProfile />
      <ShSection
        variant="page"
        title={t("settings_profiles_io_title")}
        note={t("settings_profiles_io_desc")}
      >
        <ShButtonSet align="start">
          <ShButton icon={<UploadIcon size={14} />} onActivate={exportAll}>
            {t("settings_profiles_export_all")}
          </ShButton>
          <ShButton icon={<DownloadIcon size={14} />} onActivate={importAll}>
            {t("settings_profiles_import")}
          </ShButton>
        </ShButtonSet>
      </ShSection>
      {active ? (
        <ShSection
          variant="page"
          title={t("settings_profiles_active_title")}
          note={t("settings_profiles_active_desc", {
            name: active === FACTORY_PROFILE_NAME ? t("profile_factory_name") : active,
          })}
        >
          <ShButtonSet align="start">
            <ShButton onActivate={() => void facade.profiles.detach()}>
              {t("settings_profiles_clear_active")}
            </ShButton>
          </ShButtonSet>
        </ShSection>
      ) : null}
    </>
  );
}
