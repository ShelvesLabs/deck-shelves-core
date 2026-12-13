// The preview sources a saved filter offers: the library, the collections and the library tabs the
// Library port lists, and the wishlist and the Store while the online features are on.
import type { ShChoiceOption } from "@shelveslabs/ui";
import { useCallback, useSyncExternalStore } from "react";
import { isOnlineValue, sourceValue } from "../../editor/saved-filter";
import { isUnsupportedTab, nativeTabText, offeredTabs } from "../../editor/tabs";
import type { LibraryList } from "../../ports";
import { OnlineIcon } from "../icons";
import { useReading, useScreen } from "../screen";
import type { Translate } from "../texts";

type Doc = Record<string, unknown>;

const NO_LISTS: readonly LibraryList[] = [];

export interface FilterSources {
  readonly options: ShChoiceOption<string>[];
  /** What the preview cannot read for this value: nothing, the online features or the
   *  collection. */
  blocked(value: string): "online" | "collection" | undefined;
  /** The value's name, as the preview dialog writes the source. */
  nameOf(value: string): string;
}

function useLibraryLists() {
  const { facade } = useScreen();
  const library = facade.ports.library;
  const subscribe = useCallback(
    (listener: () => void) => library?.subscribe(() => listener()) ?? (() => {}),
    [library],
  );
  const collections = useSyncExternalStore(subscribe, () => library?.collections() ?? NO_LISTS);
  const tabs = useSyncExternalStore(subscribe, () => library?.tabs() ?? NO_LISTS);
  return { collections, tabs };
}

const online = () => <OnlineIcon size={14} />;

function tabName(t: Translate, tab: { id: string; name: string }): string {
  const key = nativeTabText(tab);
  return key ? t(key) : tab.name;
}

function listedOptions(t: Translate, lists: ReturnType<typeof useLibraryLists>, onlineOn: boolean) {
  const tabs = offeredTabs(lists.tabs).filter((tab) => !isUnsupportedTab(tab));
  const options: ShChoiceOption<string>[] = [
    { value: "library", label: t("filter_source_library") },
    ...lists.collections.map((c) => ({ value: `collection:${c.id}`, label: c.name })),
    ...tabs.map((tab) => ({ value: `tab:${tab.id}`, label: tabName(t, tab) })),
  ];
  if (onlineOn)
    options.push(
      { value: "wishlist", label: t("source_wishlist"), icon: online() },
      { value: "store", label: t("source_store"), icon: online() },
    );
  return options;
}

// A stored value the list does not hold stays on offer, named for what it is.
function keptOption(t: Translate, value: string): ShChoiceOption<string> {
  if (isOnlineValue(value)) return { value, label: t(`source_${value}`), icon: online() };
  if (value.startsWith("collection:")) return { value, label: t("filter_collection_not_found") };
  return { value, label: t("filter_type_unavailable", { type: value.slice(4) }) };
}

/** The list for a filter whose stored source is `stored`. */
export function useFilterSources(t: Translate, stored: Doc | undefined): FilterSources {
  const { facade } = useScreen();
  const doc = (useReading(facade.document) ?? {}) as Doc;
  const lists = useLibraryLists();
  const onlineOn = doc.onlineFeaturesEnabled === true;
  const options = listedOptions(t, lists, onlineOn);
  const kept = sourceValue(stored);
  if (!options.some((o) => o.value === kept)) options.push(keptOption(t, kept));
  const missing = (value: string) =>
    value.startsWith("collection:") &&
    !lists.collections.some((c) => `collection:${c.id}` === value);
  const offline = (value: string) => isOnlineValue(value) && !onlineOn;
  return {
    options,
    blocked: (value) => (offline(value) ? "online" : missing(value) ? "collection" : undefined),
    nameOf: (value) => options.find((o) => o.value === value)?.label ?? value,
  };
}
