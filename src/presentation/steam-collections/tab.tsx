// The Steam collection tab of a shelf's editor: the shelf's collection as Steam has it now and the
// presses that change it. Both kinds of shelf draw it, after their own tabs, and nothing in it
// reaches Steam before a press in one of its dialogs.
import { ShBanner, ShButton, ShButtonSet, ShStatusLine, ShTextBlock } from "@shelveslabs/ui";
import { type ReactNode, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { previewLimit } from "../../editor/preview";
import { primarySortKey } from "../../editor/shelf-draft";
import type { LibraryList } from "../../ports";
import { levelAbove } from "../../settings/controls";
import { type AreaState, areaState, drawsTab } from "../../steam-collections/area";
import type { SteamCollections } from "../../steam-collections/collections";
import {
  type CopyState,
  copyState,
  nonSteamCount,
  type UpdatePlan,
} from "../../steam-collections/copy";
import { sameFilter, translate } from "../../steam-collections/dynamic";
import type { CollectionLink } from "../../steam-collections/links";
import { dateTimeOf } from "../dates";
import type { Base, EditedDraft, Editing, Kind, KindTab } from "../editor/kind";
import type { Presentation } from "../facade";
import { switchLevel } from "../in-use";
import { useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { openCreateDialog } from "./create";
import { counted, type Fact, Facts } from "./parts";
import {
  confirmUnlink,
  openDeleteDialog,
  openRenameDialog,
  openUpdateDialog,
  useUpdatePlan,
} from "./update";
import { appsOf, type EditedShelf, listsOf, useLibrary } from "./use";

type Doc = Record<string, unknown>;

const TAB = "steamCollection";
// The area's controls on the list that gives each its interface level.
const CONTROLS = "shelf:steamCollection";

/** What the tab reads beside the draft. */
export interface CollectionArea {
  readonly feature: SteamCollections;
  readonly state: AreaState;
  /** Reads again what the place offers, as a dialog is about to open; false when it changes
   *  nothing on this client now. */
  offered(): boolean;
  /** The tab is the open one and drew something since the editor opened, so it stays. */
  readonly kept: boolean;
  /** How many times the area changed under the focus; the first control takes it each time. */
  readonly landings: number;
  land(): void;
}

export interface WithCollection {
  readonly steamCollection?: CollectionArea;
}

const NO_LINKS = () => () => {};

function useLinks(feature: SteamCollections | undefined, account: string | undefined) {
  const subscribe = useCallback(
    (listener: () => void) => feature?.subscribe(listener) ?? NO_LINKS(),
    [feature],
  );
  const links = useSyncExternalStore(subscribe, () => feature?.links());
  useEffect(() => {
    if (account) void feature?.load();
  }, [feature, account]);
  return links;
}

function useAccount(facade: Presentation): string | undefined {
  const subscribe = useCallback(
    (listener: () => void) => facade.accounts.subscribe(() => listener()),
    [facade],
  );
  return useSyncExternalStore(subscribe, facade.accountKey);
}

// The open editor as the area reads it, whatever its kind's draft.
type Opened = Pick<Base<EditedDraft>, "screen" | "opening" | "shelf" | "levels" | "tab">;

// A shelf being created has no id a link could keep, and a saved smart filter is no shelf.
const linkable = (base: Opened) =>
  base.opening.mode === "edit" && base.opening.savedFilter === undefined;

// The open tab stays once it drew something, so the focus has where to land when the link goes.
function useKept(draws: boolean, open: boolean): boolean {
  const [drew, setDrew] = useState(draws);
  useEffect(() => {
    if (draws) setDrew(true);
  }, [draws]);
  return drew && open;
}

function useCollectionArea(base: Opened): CollectionArea | undefined {
  const { facade } = base.screen;
  const feature = linkable(base) ? facade.steamCollections : undefined;
  const account = useAccount(facade);
  const links = useLinks(feature, account);
  const lists = useLibrary(feature && facade.ports.library, listsOf);
  const [confirmed, setConfirmed] = useState(() => feature?.report()?.confirmed === true);
  const [landings, setLandings] = useState(0);
  const open = base.tab === TAB;
  // The port gives no notice when what it offers changes, and a shelf without a link has no tab
  // until it does: it is read again after each draw of the editor.
  useEffect(() => {
    setConfirmed(feature?.report()?.confirmed === true);
  });
  const state = areaState({
    account,
    links,
    shelf: String(base.shelf.id ?? ""),
    confirmed,
    advanced: base.levels.shows(CONTROLS),
    loaded: lists.loaded,
    collections: lists.collections,
  });
  const kept = useKept(drawsTab(state), open);
  if (!feature) return undefined;
  const offered = () => {
    const now = feature.report()?.confirmed === true;
    setConfirmed(now);
    return now;
  };
  return { feature, state, kept, offered, landings, land: () => setLandings((n) => n + 1) };
}

const shown = (area: CollectionArea | undefined) =>
  area !== undefined && (drawsTab(area.state) || area.kept);

// Adding a game from its menu makes a filter shelf manual by its own sort alone, which its editor
// does not draw: the shelf shows the game all the same.
function placedFromMenu({ sort, source }: Doc): boolean {
  const { type, filter } = (source ?? {}) as Doc;
  const own = primarySortKey((filter as Doc | undefined)?.sort);
  return type === "filter" && primarySortKey(sort) === "manual" && own !== "manual";
}

function editedOf<D extends EditedDraft, X>(
  e: Editing<D, X>,
  kind: Kind<D, X>,
  untitled: string,
): EditedShelf {
  return {
    id: String(e.shelf.id ?? ""),
    title: e.draft.title.trim() || untitled,
    saved: { ...e.shelf, ...e.patch },
    smart: kind.smart,
    row: {
      limit: previewLimit(e.draft),
      manual: kind.manual(e.draft) || placedFromMenu(e.shelf),
      manualOrder: e.draft.manualOrder,
    },
  };
}

/** The kind with the Steam collection tab after its own tabs. */
export function withSteamCollection<D extends EditedDraft, X>(
  kind: Kind<D, X>,
): Kind<D, X & WithCollection> {
  const tab: KindTab<D, X & WithCollection> = {
    id: TAB,
    label: () => "steam_collection_tab",
    shows: (e) => shown(e.own.steamCollection),
    content: (e) => {
      const area = e.own.steamCollection;
      return area ? <Area area={area} shelf={editedOf(e, kind, e.t("new_shelf"))} /> : null;
    },
  };
  return {
    ...kind,
    tabs: [...kind.tabs, tab],
    useOwn: (base) => ({ ...kind.useOwn(base), steamCollection: useCollectionArea(base) }),
  };
}

interface Drawn {
  readonly area: CollectionArea;
  readonly shelf: EditedShelf;
}

interface Linked extends Drawn {
  readonly link: CollectionLink;
  readonly collection: LibraryList;
}

// The first control of the area as it is now: it takes the focus when the area changed under it.
function First(p: {
  area: CollectionArea;
  primary?: boolean;
  onActivate(): void;
  children: string;
}) {
  const { landings } = p.area;
  return (
    <ShButton
      key={landings}
      autoFocus={landings > 0}
      variant={p.primary ? "primary" : undefined}
      onActivate={p.onActivate}
    >
      {p.children}
    </ShButton>
  );
}

function useCreate({ area, shelf }: Drawn) {
  const screen = useScreen();
  return () => {
    if (area.offered())
      openCreateDialog(screen, { shelf, feature: area.feature, onDone: area.land });
  };
}

function useUnlink({ area, shelf }: Drawn, name: string | undefined) {
  const screen = useScreen();
  const t = useTexts();
  return () =>
    confirmUnlink(screen, {
      shelf: shelf.id,
      name: name ?? t("steam_collection_tab"),
      feature: area.feature,
      onDone: area.land,
    });
}

function Offer(p: Drawn) {
  const t = useTexts();
  const create = useCreate(p);
  return (
    <>
      <ShTextBlock>{t("steam_collection_intro")}</ShTextBlock>
      <ShButtonSet align="start">
        <First area={p.area} primary onActivate={create}>
          {t("steam_collection_create")}
        </First>
      </ShButtonSet>
    </>
  );
}

// Below the level of the controls a linked shelf keeps its line, the way to them and Unlink.
function Summary(p: Drawn & { name: string | undefined }) {
  const { facade } = useScreen();
  const t = useTexts();
  const unlink = useUnlink(p, p.name);
  const doc = (useReading(facade.document) ?? {}) as Record<string, unknown>;
  const above = levelAbove(doc, "editor", CONTROLS);
  if (!above) return null;
  const level = t(`interface_level_${above}`);
  const toControls = () => {
    switchLevel(facade, above);
    p.area.land();
  };
  return (
    <>
      <ShStatusLine state="ok" label={t("steam_collection_tab")} detail={p.name} />
      <ShButtonSet align="start">
        <First area={p.area} onActivate={toControls}>
          {t("search_switch_level", { level })}
        </First>
        <ShButton onActivate={unlink}>{t("steam_collection_unlink")}</ShButton>
      </ShButtonSet>
    </>
  );
}

// On a client the changes were not checked on nothing is offered. A linked shelf keeps its
// collection's name and Unlink; one without a link has the sentence only where the tab was open.
function Unconfirmed(p: Drawn & { linked: boolean; name: string | undefined }) {
  const t = useTexts();
  const said = t("steam_collection_unconfirmed");
  if (!p.linked) return <ShBanner state="info" title={said} />;
  return <UnconfirmedLink {...p} said={said} />;
}

function UnconfirmedLink(p: Drawn & { said: string; name: string | undefined }) {
  const t = useTexts();
  const unlink = useUnlink(p, p.name);
  return (
    <>
      <ShBanner state="warning" title={p.said}>
        {t("steam_collection_unconfirmed_detail")}
      </ShBanner>
      {p.name ? <Facts facts={[{ label: t("title"), value: p.name }]} /> : null}
      <ShButtonSet align="start">
        <First area={p.area} onActivate={unlink}>
          {t("steam_collection_unlink")}
        </First>
      </ShButtonSet>
    </>
  );
}

function Missing(p: Drawn) {
  const t = useTexts();
  const create = useCreate(p);
  const unlink = useUnlink(p, undefined);
  return (
    <>
      <ShBanner state="warning" title={t("steam_collection_missing")}>
        {t("steam_collection_missing_detail")}
      </ShBanner>
      <ShButtonSet align="start">
        <First area={p.area} onActivate={create}>
          {t("steam_collection_create_again")}
        </First>
        <ShButton onActivate={unlink}>{t("steam_collection_unlink")}</ShButton>
      </ShButtonSet>
    </>
  );
}

function useLinkFacts(p: Linked): (Fact | undefined)[] {
  const { facade } = useScreen();
  const t = useTexts();
  const apps = useLibrary(facade.ports.library, appsOf);
  const { link, collection } = p;
  return [
    { label: t("title"), value: collection.name },
    { label: t("steam_collection_kind"), value: t(`steam_collection_kind_${link.kind}`) },
    { label: t("steam_collection_games_in_steam"), value: collection.appIds.length },
    counted(
      t("steam_collection_non_steam"),
      nonSteamCount(collection.appIds, apps),
      t("steam_collection_non_steam_note"),
    ),
    { label: t("steam_collection_written_at"), value: dateTimeOf(facade)(link.at) },
  ];
}

const STATES: Readonly<Record<CopyState, "ok" | "update" | "warning">> = {
  current: "ok",
  behind: "update",
  changed: "warning",
};

function stateWords(t: Translate, plan: UpdatePlan) {
  const state = copyState(plan);
  const counts = { add: plan.add.length, remove: plan.stale.length };
  const label =
    state === "behind"
      ? t("steam_collection_state_behind", counts)
      : t(`steam_collection_state_${state}`);
  return { state: STATES[state], label };
}

// How the collection stands against the shelf, from the editor's own games, with the press that
// brings it up to date on the same line. Steam is not asked.
function CopyStanding({ plan, action }: { plan: UpdatePlan | undefined; action: ReactNode }) {
  const t = useTexts();
  if (!plan) return <ShStatusLine state="off" label={t("loading")} action={action} />;
  const detail = plan.certain ? undefined : t("steam_collection_may_miss");
  return <ShStatusLine {...stateWords(t, plan)} detail={detail} action={action} />;
}

function StaticCollection(p: Linked) {
  const screen = useScreen();
  const t = useTexts();
  const { area, shelf, link, collection } = p;
  const { plan } = useUpdatePlan(shelf, link, collection)(link.scope);
  const facts = useLinkFacts(p);
  const unlink = useUnlink(p, collection.name);
  const linked = { shelf, feature: area.feature, link, collection };
  const open = (dialog: () => void) => () => {
    if (area.offered()) dialog();
  };
  const pending = plan !== undefined && copyState(plan) !== "current";
  const update = (
    <First area={area} primary={pending} onActivate={open(() => openUpdateDialog(screen, linked))}>
      {t("steam_collection_update")}
    </First>
  );
  return (
    <>
      <CopyStanding plan={plan} action={update} />
      <Facts facts={facts} />
      <ShButtonSet align="start">
        <ShButton onActivate={open(() => openRenameDialog(screen, linked))}>
          {t("steam_collection_rename")}
        </ShButton>
        <ShButton onActivate={unlink}>{t("steam_collection_unlink")}</ShButton>
        <ShButton
          variant="danger"
          onActivate={open(() =>
            openDeleteDialog(screen, { ...linked, shelf: shelf.id, onDone: area.land }),
          )}
        >
          {t("steam_collection_delete")}
        </ShButton>
      </ShButtonSet>
      <ShTextBlock>{t("steam_collection_account_note")}</ShTextBlock>
    </>
  );
}

// Whether the draft still asks of Steam what the collection was made with.
function useSameFilters(shelf: EditedShelf, link: CollectionLink): boolean {
  const { facade } = useScreen();
  const doc = useReading(facade.document) as Record<string, unknown> | undefined;
  const dedupeAll = doc?.globalDedupeByName === true;
  const now = translate(shelf.saved, { smart: shelf.smart, dedupeAll });
  return now.ok && link.filter !== undefined && sameFilter(now.filter, link.filter);
}

// Steam fills, renames and deletes a dynamic collection: here it is shown and unlinked.
function DynamicCollection(p: Linked) {
  const t = useTexts();
  const same = useSameFilters(p.shelf, p.link);
  const facts = useLinkFacts(p);
  const unlink = useUnlink(p, p.collection.name);
  return (
    <>
      <ShStatusLine
        state={same ? "ok" : "warning"}
        label={t(same ? "steam_collection_dynamic_state" : "steam_collection_dynamic_drift")}
        action={
          <First area={p.area} onActivate={unlink}>
            {t("steam_collection_unlink")}
          </First>
        }
      />
      <Facts facts={facts} />
      <ShTextBlock>{t("steam_collection_dynamic_in_steam")}</ShTextBlock>
    </>
  );
}

function view(p: Drawn): ReactNode {
  const { state } = p.area;
  switch (state.kind) {
    case "account":
      return <AccountUnknown />;
    case "offer":
      return <Offer {...p} />;
    case "summary":
      return <Summary {...p} name={state.name} />;
    case "unconfirmed":
      return <Unconfirmed {...p} linked={state.link !== undefined} name={state.name} />;
    case "loading":
      return <Loading />;
    case "missing":
      return <Missing {...p} />;
    case "static":
      return <StaticCollection {...p} link={state.link} collection={state.collection} />;
    case "dynamic":
      return <DynamicCollection {...p} link={state.link} collection={state.collection} />;
    default:
      return <Unlinked />;
  }
}

// The tab stays open after the link went where nothing else of it draws.
function Unlinked() {
  const t = useTexts();
  return <ShTextBlock>{t("steam_collection_unlinked")}</ShTextBlock>;
}

function AccountUnknown() {
  const t = useTexts();
  return <ShStatusLine state="off" label={t("steam_collection_account_unknown")} />;
}

function Loading() {
  const t = useTexts();
  return <ShStatusLine state="off" label={t("loading")} />;
}

function Area(p: Drawn) {
  return <>{view(p)}</>;
}
