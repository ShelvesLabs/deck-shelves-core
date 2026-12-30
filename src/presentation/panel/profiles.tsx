// The Profiles section: the active profile, the triggers switch and the reorderable list.
import {
  type ShChoiceOption,
  ShDropdownRow,
  type ShMenuAction,
  ShReorderList,
} from "@shelveslabs/ui";
import { FACTORY_PROFILE_ID, FACTORY_PROFILE_NAME } from "../../profiles/profiles";
import type { Profile } from "../../settings/model";
import { confirmAction, openRename, openSaveProfile } from "../dialogs";
import { openTriggerDialog } from "../editor/rules";
import { CheckIcon, PersonIcon, StackIcon } from "../icons";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { ColumnFirst, Nameplate, RowMenu, reorderTexts } from "./lists";
import { Target } from "../search-field";
import { Hideable, Note, type PanelView, Section, Toggle, usePanelView } from "./rows";
import { entityTarget } from "./targets";

const SAVE = "__SAVE__";
const NONE = "__NONE__";

/** Where a profile's export goes: the default folder, named after it in lower case. */
export function profileFile(folder: string, name: string): string {
  const file = `profile-${name}.json`.replace(/\s+/g, "-").toLowerCase();
  const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.endsWith(sep) ? `${folder}${file}` : `${folder}${sep}${file}`;
}

function profileMenu(screen: Screen, t: Translate, profile: Profile, trigger: boolean) {
  const { facade } = screen;
  const { profiles } = facade;
  const actions: ShMenuAction[] = [
    {
      id: "apply",
      label: t("settings_profiles_apply"),
      onSelect: () => void profiles.apply(profile.id),
    },
    {
      id: "update",
      label: t("settings_profiles_update"),
      onSelect: () => void profiles.update(profile.id),
    },
    {
      id: "link",
      label: t(
        profile.linkShelves ? "profile_unlink_shelves_action" : "profile_link_shelves_action",
      ),
      onSelect: () => void profiles.setLinkShelves(profile.id, !profile.linkShelves),
    },
  ];
  if (trigger)
    actions.push({
      id: "trigger",
      label: t("settings_profiles_set_trigger"),
      onSelect: () => openTriggerDialog(screen, profile.id, profile.trigger),
    });
  actions.push(
    {
      id: "rename",
      label: t("settings_profiles_rename"),
      onSelect: () =>
        openRename(screen, t("settings_profiles_rename"), profile.name, (name) =>
          profiles.rename(profile.id, name),
        ),
    },
    {
      id: "duplicate",
      label: t("settings_profiles_duplicate"),
      onSelect: () => void profiles.duplicate(profile.id),
    },
    {
      id: "hide",
      label: t(profile.hidden ? "card_show" : "card_hide"),
      onSelect: () => void profiles.toggleHidden(profile.id),
    },
    {
      id: "export",
      label: t("settings_profiles_export"),
      onSelect: () =>
        void facade.backups
          .defaultFolder()
          .then((folder) =>
            profiles.exportTo(profileFile(folder || "~/Downloads", profile.name), profile.id),
          ),
    },
    {
      id: "delete",
      label: t("settings_profiles_delete"),
      onSelect: () =>
        confirmAction(screen, {
          title: t("settings_profiles_delete_confirm_title"),
          body: t("settings_profiles_delete_confirm_message"),
          okText: t("settings_profiles_delete"),
          cancelText: t("settings_profiles_cancel"),
          onConfirm: () => void profiles.remove(profile.id),
        }),
    },
  );
  return actions;
}

function profileOptions(t: Translate, visible: readonly Profile[], withSave?: boolean) {
  const save = { value: SAVE, label: `+ ${t("profile_add_action") || "Save current"}` };
  const options: ShChoiceOption<string>[] = [
    ...(withSave ? [save] : []),
    { value: FACTORY_PROFILE_ID, label: t("profile_factory_name") || FACTORY_PROFILE_NAME },
    { value: NONE, label: t("profile_none_option") || "None" },
    ...visible.map((p) => ({
      value: p.id,
      label: p.linkShelves ? `${p.name} · ${t("profile_includes_shelves")}` : p.name,
    })),
  ];
  return options;
}

/** The active profile's choice; with `withSave`, a first option that saves the current settings
 *  as a new profile. */
export function ProfileChoice(p: {
  profiles: readonly Profile[];
  active?: string;
  withSave?: boolean;
}) {
  const { profiles, active } = p;
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const visible = profiles.filter((p) => !p.hidden);
  const options = profileOptions(t, visible, p.withSave);
  const picked = active ? (visible.find((p) => p.name === active)?.id ?? NONE) : NONE;
  const pick = (value: string) => {
    if (value === SAVE) return openSaveProfile(screen);
    if (value === NONE) return void facade.profiles.detach();
    if (value === FACTORY_PROFILE_ID)
      return confirmAction(screen, {
        title: t("settings_profiles_apply_confirm_title"),
        body: t("settings_profiles_factory_confirm_message"),
        okText: t("settings_profiles_apply"),
        cancelText: t("cancel"),
        toggleLabel: t("settings_profiles_factory_reset_shelves"),
        onConfirm: (resetShelves) => void facade.profiles.applyFactory(resetShelves),
      });
    void facade.profiles.apply(value);
  };
  const label = t("profile_active_label") || "Active profile";
  return (
    <ShDropdownRow
      className="ds-profile-pick"
      label={label}
      menuTitle={label}
      options={options}
      value={picked}
      onChange={pick}
    />
  );
}

function ProfileLabel(p: { profile: Profile; active: boolean }) {
  const { profile } = p;
  return (
    <Target id={entityTarget("profile", profile.id)}>
      <Nameplate
        name={profile.name}
        hidden={profile.hidden === true}
        before={
          p.active ? (
            <span className="ds-nameplate__mark">
              <CheckIcon size={14} color="currentColor" />
            </span>
          ) : null
        }
        after={
          profile.linkShelves ? (
            <span className="ds-nameplate__mark">
              <StackIcon size={12} />
            </span>
          ) : null
        }
      />
    </Target>
  );
}

// A profile's trigger is offered from its level up, and wherever the profile has one to take off.
const triggersOf =
  ({ doc, shows }: PanelView) =>
  (profile: Profile) =>
    doc.profileTriggersEnabled === true && (shows("profileTriggersEnabled") || !!profile.trigger);

export function Profiles() {
  const screen = useScreen();
  const view = usePanelView();
  const { facade, t, doc, draws, column } = view;
  const profiles = (doc.profiles as Profile[] | undefined) ?? [];
  const active = typeof doc.activeProfileName === "string" ? doc.activeProfileName : undefined;
  const triggers = triggersOf(view);
  return (
    <Section
      id="profiles"
      icon={<PersonIcon />}
      title={t("profile_section_title") || "Profiles"}
      count={profiles.length}
      initialOpen={false}
    >
      <Hideable hideKey="profileDropdown">
        <ProfileChoice profiles={profiles} active={active} withSave />
      </Hideable>
      <Toggle
        field="profileTriggersEnabled"
        hideKey="profileTriggers"
        label={t("settings_profile_triggers_label")}
        own
      />
      {column ? null : (
        <Note of="profileTriggersEnabled" hideKey="profileTriggers">
          {t("settings_profile_triggers_qam_hint")}
        </Note>
      )}
      {column ? (
        <Hideable hideKey="profileList">
          <div className="ds-list-label">{t("profile_list_label") || "Profiles list"}</div>
        </Hideable>
      ) : !draws("profileList") ? null : profiles.length === 0 ? (
        <Note>{t("settings_profiles_empty")}</Note>
      ) : (
        <ColumnFirst>
          <ShReorderList<Profile>
            items={profiles}
            getId={(p) => p.id}
            renderLabel={(p) => <ProfileLabel profile={p} active={active === p.name} />}
            renderActions={(p) => (
              <RowMenu title={p.name} actions={profileMenu(screen, t, p, triggers(p))} />
            )}
            grabButton="x"
            rowMenu={(p) => profileMenu(screen, t, p, triggers(p))}
            rowMenuTitle={(p) => p.name}
            rowActionText={t("actions")}
            rowMenuText={t("actions")}
            onReorder={(ids) => void facade.profiles.setOrder(ids)}
            texts={reorderTexts(t)}
            pointer
          />
        </ColumnFirst>
      )}
    </Section>
  );
}
