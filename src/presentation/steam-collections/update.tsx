// The dialogs that change a linked collection: Update, with what goes in and what comes out before
// the press, Rename, Unlink and Delete from Steam.
import { ShConfirm, ShModal, ShStatusLine, ShTextBlock, ShToggleRow } from "@shelveslabs/ui";
import { useState } from "react";
import type { LibraryApp, LibraryList } from "../../ports";
import type { SteamCollections } from "../../steam-collections/collections";
import {
  copyPlan,
  nameTaken,
  nonSteamCount,
  takenOut,
  updateFor,
  type UpdatePlan,
} from "../../steam-collections/copy";
import type { CollectionLink, CopyScope } from "../../steam-collections/links";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import {
  counted,
  DialogActions,
  type Fact,
  Facts,
  NameField,
  Problem,
  ScopeRow,
  usePress,
} from "./parts";
import { appsOf, type EditedShelf, listsOf, useFound, useLibrary } from "./use";
import { gamesText } from "./words";

interface Linked {
  readonly shelf: EditedShelf;
  readonly feature: SteamCollections;
  readonly link: CollectionLink;
  readonly collection: LibraryList;
}

type Close = { close(): void };

const told = (screen: Screen, key: string, values?: Record<string, unknown>) =>
  toast(screen, "success", screen.texts.current()(key, values), "shelves");

interface Planned {
  readonly plan?: UpdatePlan;
  readonly apps: ReadonlyMap<number, LibraryApp>;
  /** The shelf finds more games than a collection takes. */
  readonly capped: boolean;
}

/** What an update of the shelf's collection changes now; unset while the shelf's games are read. */
export function useUpdatePlan(shelf: EditedShelf, link: CollectionLink, held: LibraryList) {
  const { library } = useScreen().facade.ports;
  const apps = useLibrary(library, appsOf);
  const found = useFound(shelf);
  const loaded = library?.loaded === true;
  return (scope: CopyScope): Planned => {
    if (!found) return { apps, capped: false };
    const copy = copyPlan(found, shelf.row, scope, apps);
    const collection = { appIds: held.appIds, written: link.written, loaded };
    const plan = updateFor(copy, found.mayMiss, collection);
    return { plan, apps, capped: copy.more || copy.pastLimit > 0 };
  };
}

const games = (
  label: string,
  ids: readonly number[],
  apps: ReadonlyMap<number, LibraryApp>,
  note?: string,
): Fact | undefined => (ids.length > 0 ? { label, value: gamesText(ids, apps), note } : undefined);

function backNote(t: Translate, plan: UpdatePlan) {
  return plan.back.length > 0 ? t("steam_collection_update_back", { n: plan.back.length }) : "";
}

function ChangeFacts(p: {
  plan: UpdatePlan;
  apps: ReadonlyMap<number, LibraryApp>;
  out: readonly number[];
  capped: boolean;
}) {
  const t = useTexts();
  const { plan, apps } = p;
  const kept = p.out.length === plan.stale.length ? plan.foreign : [];
  return (
    <Facts
      facts={[
        games(t("steam_collection_update_add"), plan.add, apps, backNote(t, plan) || undefined),
        counted(
          t("steam_collection_non_steam"),
          nonSteamCount(plan.add, apps),
          t("steam_collection_non_steam_note"),
        ),
        games(
          t("steam_collection_update_remove"),
          p.out,
          apps,
          p.capped ? t("steam_collection_update_limit") : undefined,
        ),
        games(t("steam_collection_update_foreign"), kept, apps),
      ]}
      footer={plan.certain ? undefined : t("steam_collection_update_adds_only")}
    />
  );
}

/** Opens Update on the collection as the library has it now. */
export function openUpdateDialog(screen: Screen, linked: Linked): void {
  screen.open((close) => <UpdateDialog {...linked} close={close} />);
}

function UpdateDialog(p: Linked & Close) {
  const screen = useScreen();
  const t = useTexts();
  const [scope, setScope] = useState(p.link.scope);
  const [withForeign, setWithForeign] = useState(false);
  const { plan, apps, capped } = useUpdatePlan(p.shelf, p.link, p.collection)(scope);
  const out = plan ? takenOut(plan, withForeign) : [];
  const press = usePress((outcome) => {
    p.close();
    const left = outcome.left > 0 ? "steam_collection_updated_left" : "steam_collection_updated";
    told(screen, left, { n: outcome.left });
  });
  const ready = plan !== undefined && plan.add.length + out.length > 0;
  const confirm = () =>
    ready &&
    press.ask(() =>
      p.feature.update(p.shelf.id, {
        add: plan.add,
        remove: out,
        held: p.collection.appIds,
        scope,
      }),
    );
  const cancel = () => press.busy || p.close();
  const label = t("steam_collection_update_confirm");
  return (
    <ShModal
      title={t("steam_collection_update_title")}
      description={p.collection.name}
      onCancel={cancel}
      onConfirm={confirm}
      confirmHint={label}
      closeModal={cancel}
      actions={
        <DialogActions
          confirm={label}
          ready={ready}
          press={press}
          onConfirm={confirm}
          onCancel={cancel}
        />
      }
    >
      <Problem text={press.problem} />
      <ScopeRow scope={scope} onChange={setScope} />
      <UpdateBody plan={plan} apps={apps} out={out} ready={ready} capped={capped} />
      {plan?.certain && plan.foreign.length > 0 ? (
        <ShToggleRow
          label={t("steam_collection_update_take_foreign")}
          checked={withForeign}
          onChange={setWithForeign}
        />
      ) : null}
      <ShTextBlock>{t("steam_collection_account_note")}</ShTextBlock>
    </ShModal>
  );
}

function UpdateBody(p: {
  plan: UpdatePlan | undefined;
  apps: ReadonlyMap<number, LibraryApp>;
  out: readonly number[];
  ready: boolean;
  capped: boolean;
}) {
  const t = useTexts();
  if (!p.plan) return <ShStatusLine state="off" label={t("loading")} />;
  return (
    <>
      {p.ready ? null : <ShStatusLine state="ok" label={t("steam_collection_update_nothing")} />}
      <ChangeFacts plan={p.plan} apps={p.apps} out={p.out} capped={p.capped} />
    </>
  );
}

/** Opens Rename with the name as Steam has it. */
export function openRenameDialog(screen: Screen, linked: Omit<Linked, "link">): void {
  screen.open((close) => <RenameDialog {...linked} close={close} />);
}

function RenameDialog(p: Omit<Linked, "link"> & Close) {
  const screen = useScreen();
  const t = useTexts();
  const lists = useLibrary(screen.facade.ports.library, listsOf);
  const others = lists.collections.filter((c) => c.id !== p.collection.id).map((c) => c.name);
  const [name, setName] = useState(p.collection.name);
  const taken = nameTaken(name, others);
  const sent = name.trim();
  const press = usePress(() => {
    p.close();
    told(screen, "steam_collection_renamed");
  });
  const ready = sent !== "" && !taken && sent !== p.collection.name;
  const confirm = () => ready && press.ask(() => p.feature.rename(p.shelf.id, sent), sent);
  const cancel = () => press.busy || p.close();
  const label = t("steam_collection_rename_confirm");
  return (
    <ShModal
      title={t("steam_collection_rename_title")}
      description={t("steam_collection_account_note")}
      size="narrow"
      onCancel={cancel}
      onConfirm={confirm}
      confirmHint={label}
      closeModal={cancel}
      actions={
        <DialogActions
          confirm={label}
          ready={ready}
          press={press}
          onConfirm={confirm}
          onCancel={cancel}
        />
      }
    >
      <Problem text={press.problem} />
      <NameField
        name={name}
        note={taken ? t("steam_collection_name_taken", { name: sent }) : undefined}
        onChange={setName}
      />
    </ShModal>
  );
}

/** Asks before the link goes; Steam is asked nothing. */
export function confirmUnlink(
  screen: Screen,
  asked: { shelf: string; name: string; feature: SteamCollections; onDone(): void },
): void {
  const t = screen.texts.current();
  screen.confirm({
    title: t("steam_collection_unlink_title", { name: asked.name }),
    description: t("steam_collection_unlink_detail"),
    confirmLabel: t("steam_collection_unlink"),
    cancelLabel: t("cancel"),
    onConfirm: () =>
      void asked.feature.unlink(asked.shelf).then(() => {
        told(screen, "steam_collection_unlinked");
        asked.onDone();
      }),
  });
}

interface Deleting extends Omit<Linked, "shelf"> {
  readonly shelf: string;
  onDone(): void;
}

/** Asks before the collection is deleted from the account. */
export function openDeleteDialog(screen: Screen, deleting: Deleting): void {
  screen.open((close) => <DeleteDialog {...deleting} close={close} />);
}

function DeleteDialog(p: Deleting & Close) {
  const screen = useScreen();
  const t = useTexts();
  const ours = new Set(p.link.written);
  const added = p.collection.appIds.filter((id) => !ours.has(id)).length;
  const press = usePress(() => {
    p.close();
    told(screen, "steam_collection_deleted");
    p.onDone();
  });
  const label = t("steam_collection_delete_confirm");
  return (
    <ShConfirm
      title={t("steam_collection_delete_title", { name: p.collection.name })}
      description={t("steam_collection_delete_detail")}
      confirmLabel={label}
      cancelLabel={t("cancel")}
      destructive
      busy={press.busy ? label : undefined}
      onConfirm={() => press.ask(() => p.feature.delete(p.shelf))}
      onCancel={p.close}
    >
      <Problem text={press.problem} />
      {added > 0 ? (
        <Facts facts={[{ label: t("steam_collection_delete_foreign"), value: added }]} />
      ) : null}
    </ShConfirm>
  );
}
