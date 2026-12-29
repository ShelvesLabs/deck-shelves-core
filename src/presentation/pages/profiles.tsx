// The Profiles tab: the list with the Default first and each profile's actions, saving the current
// settings as a profile, the profiles' file, and the active profile.
import {
  ShActionGroup,
  ShButton,
  ShButtonSet,
  ShItemCard,
  ShSection,
  ShTag,
  ShTextField,
  ShToggleRow,
} from "@shelveslabs/ui";
import { useId, useState } from "react";
import { FACTORY_PROFILE_ID, FACTORY_PROFILE_NAME } from "../../profiles/profiles";
import type { Profile } from "../../settings/model";
import { confirmAction } from "../dialogs";
import { FALLBACK_FOLDER } from "../files";
import { joinPath } from "../folders";
import { iconAction } from "../icon-action";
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
import { PageSection, PrefToggle, useDoc, usePageDraws } from "./page";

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

interface CardProps {
  profile: Profile;
  active: boolean;
  triggersOn: boolean;
  /** Whether the interface level draws a profile's link to the shelves, and its trigger. */
  linkShown: boolean;
  triggerShown: boolean;
}

// A saved profile's own actions; the Default one has only Apply and its trigger.
function savedActions(screen: Screen, t: Translate, p: CardProps, rename: () => void) {
  const { profile } = p;
  const { profiles } = screen.facade;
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
  const linked = profile.linkShelves === true;
  const link = iconAction(
    "link",
    <StackIcon size={14} />,
    t(linked ? "profile_unlink_shelves_action" : "profile_link_shelves_action"),
    () => void profiles.setLinkShelves(profile.id, !linked),
    { highlight: linked },
  );
  return [
    ...(p.linkShown ? [link] : []),
    iconAction(
      "update",
      <SaveIcon size={14} />,
      t("settings_profiles_update"),
      () => void profiles.update(profile.id),
    ),
    iconAction(
      "duplicate",
      <CopyIcon size={14} />,
      t("settings_profiles_duplicate"),
      () => void profiles.duplicate(profile.id),
    ),
    iconAction("rename", <PencilIcon size={14} />, t("settings_profiles_rename"), rename),
    iconAction("export", <UploadIcon size={14} />, t("settings_profiles_export"), exportOne),
    iconAction("delete", <TrashIcon size={14} />, t("settings_profiles_delete"), remove),
  ];
}

function cardActions(screen: Screen, t: Translate, p: CardProps, rename: () => void) {
  const { profile } = p;
  const trigger = iconAction(
    "trigger",
    <TargetIcon size={14} />,
    t("settings_profiles_set_trigger"),
    () => openTriggerDialog(screen, profile.id, profile.trigger),
    { highlight: !!profile.trigger },
  );
  // A trigger the profile has can be taken off at every level.
  const offersTrigger = p.triggersOn && (p.triggerShown || !!profile.trigger);
  return [
    iconAction("apply", <PlayIcon size={14} />, t("settings_profiles_apply"), () =>
      askApply(screen, t, profile),
    ),
    ...(offersTrigger ? [trigger] : []),
    ...(profile.id === FACTORY_PROFILE_ID ? [] : savedActions(screen, t, p, rename)),
  ];
}

function RenamingCard(p: { profile: Profile; done(): void }) {
  const { profiles } = useScreen().facade;
  const t = useTexts();
  const id = useId();
  const [name, setName] = useState(p.profile.name);
  const save = () => {
    const next = name.trim();
    p.done();
    if (next) void profiles.rename(p.profile.id, next);
  };
  return (
    <ShItemCard
      title={
        <ShTextField
          inline
          id={id}
          label={t("settings_profiles_rename")}
          value={name}
          onChange={setName}
          onSubmit={save}
        />
      }
      actions={
        <ShActionGroup
          compact
          actions={[
            iconAction("save", <CheckIcon size={14} />, t("settings_profiles_save_action"), save),
            iconAction("cancel", <XIcon size={14} />, t("settings_profiles_cancel"), p.done),
          ]}
        />
      }
    />
  );
}

function ProfileTags(p: CardProps) {
  const t = useTexts();
  return (
    <>
      {p.active ? <ShTag tone="info" label={t("settings_profiles_active")} /> : null}
      {p.profile.linkShelves ? <ShTag label={t("profile_includes_shelves")} /> : null}
    </>
  );
}

function ProfileCard(p: CardProps) {
  const screen = useScreen();
  const t = useTexts();
  const { profile } = p;
  const factory = profile.id === FACTORY_PROFILE_ID;
  const [renaming, setRenaming] = useState(false);
  if (renaming) return <RenamingCard profile={profile} done={() => setRenaming(false)} />;
  return (
    <ShItemCard
      selected={p.active}
      title={factory ? t("profile_factory_name") : profile.name}
      tag={<ProfileTags {...p} />}
      subtitle={profile.createdAt ? profile.createdAt.slice(0, 10) : undefined}
      actions={
        <>
          <ShActionGroup compact actions={cardActions(screen, t, p, () => setRenaming(true))} />
          {factory ? <ShTag label={t("settings_profiles_factory_badge")} /> : null}
        </>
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
  const linkShown = usePageDraws("profileLink");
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
      {linkShown ? (
        <ShToggleRow
          label={t("profile_link_shelves_label")}
          description={t("profile_link_shelves_desc")}
          checked={link}
          onChange={setLink}
        />
      ) : null}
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
  const linkShown = usePageDraws("profileLink");
  const triggerShown = usePageDraws("profileTriggersEnabled");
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
        <PrefToggle
          field="profileTriggersEnabled"
          label={t("settings_profile_triggers_label")}
          own
        />
        {[factory, ...saved].map((profile) => (
          <ProfileCard
            key={profile.id}
            profile={profile}
            active={active === profile.name}
            triggersOn={triggersOn}
            linkShown={linkShown}
            triggerShown={triggerShown}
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
