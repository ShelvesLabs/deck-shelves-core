// The Suggestions tab, the suggested templates of the creation dialog and the toast at the start
// that tells of a suggestion not seen yet.
import { ShTag, ShTile, ShTileGrid } from "@shelveslabs/ui";
import {
  cloneElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { shelfDraftOf, smartDraftOf, templateById } from "../../editor/templates";
import { localNow } from "../../local-time";
import { removals, type Suggestion, suggestionsOf } from "../../usage/statistics";
import { confirmAction } from "../dialogs";
import { DiscoverSection } from "./discover";
import { RECIPE_ICONS, TEMPLATE_ICONS } from "../editor/template-icons";
import type { StatisticsGroup } from "../facade";
import {
  CheckIcon,
  PlusCircleIcon,
  RefreshIcon,
  SparkleIcon,
  StackIcon,
  TrashIcon,
} from "../icons";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import { openSettings, PageSection, PrefToggle, useDoc } from "./page";

type Doc = Record<string, unknown>;

/** When the start looks for suggestions the user has not seen. */
export const SUGGESTIONS_TOAST_MS = 18_000;
const REDRAW_MS = 1_500;

const FALLBACK: Readonly<Record<string, ReactNode>> = {
  first_shelf: <PlusCircleIcon size={26} />,
  backlog: <StackIcon size={26} />,
  deck_verified: <CheckIcon size={26} color="currentColor" />,
  updates: <RefreshIcon size={26} />,
};

function iconOf(s: Suggestion): ReactNode {
  if (s.removeShelfId) return <TrashIcon size={24} />;
  const art = s.templateId
    ? TEMPLATE_ICONS[s.templateId]
    : s.smartMode
      ? RECIPE_ICONS[s.smartMode]
      : undefined;
  if (art)
    return cloneElement(art as ReactElement<{ width?: number; height?: number }>, {
      width: 26,
      height: 26,
    });
  return FALLBACK[s.id] ?? (s.smartMode ? <SparkleIcon size={26} /> : <PlusCircleIcon size={26} />);
}

// The shelf a suggestion adds or removes, or `otherwise` when it names none.
function nameOf(t: Translate, s: Suggestion, otherwise: string): string {
  const tpl = s.templateId ? templateById(s.templateId) : undefined;
  if (tpl) return t(tpl.title);
  if (s.smartMode) return t(`smart_template_${s.smartMode}`);
  return String(s.params.name ?? "") || otherwise;
}

const random = (screen: Screen) => screen.facade.ports.environment?.random ?? Math.random;

/** Adds what a suggestion names: the template's shelf, or the recipe's smart shelf. */
export function applySuggestion(screen: Screen, s: Suggestion): Promise<unknown> {
  const { facade } = screen;
  const t = screen.texts.current();
  if (s.smartMode)
    return facade.commands.addSmart(
      smartDraftOf(s.smartMode, t(`smart_template_${s.smartMode}`), random(screen)),
    );
  const tpl = s.templateId ? templateById(s.templateId) : undefined;
  if (!tpl) return Promise.resolve(undefined);
  const draft = shelfDraftOf(t(tpl.title), tpl.source, random(screen));
  return facade.commands.add(draft);
}

/** The statistics, read off the first draw and again a moment after the shelves change. */
export function useStatisticsGroups(): readonly StatisticsGroup[] | undefined {
  const { facade } = useScreen();
  const [groups, setGroups] = useState<readonly StatisticsGroup[]>();
  useEffect(() => {
    const timers = facade.ports.environment?.timers;
    let alive = true;
    let cancel: (() => void) | undefined;
    const read = () => void facade.statistics().then((found) => alive && setGroups(found));
    const later = (ms: number) => {
      cancel?.();
      if (timers) cancel = timers.set(ms, read);
      else read();
    };
    later(60);
    const stop = facade.commands.subscribe(() => later(REDRAW_MS));
    return () => {
      alive = false;
      cancel?.();
      stop();
    };
  }, [facade]);
  return groups;
}

function Tiles(p: {
  items: readonly Suggestion[];
  done: ReadonlySet<string>;
  fresh: ReadonlySet<string>;
  apply: (s: Suggestion) => void;
}) {
  const t = useTexts();
  if (p.items.length === 0) return null;
  return (
    <ShTileGrid className="ds-tiles" minWidth={120}>
      {p.items.map((s) => {
        const applied = p.done.has(s.id);
        const removing = !!s.removeShelfId;
        const action = removing
          ? "settings_statistics_suggestion_remove"
          : "settings_statistics_suggestion_apply";
        const doneText = removing
          ? "settings_statistics_suggestion_removed"
          : "settings_statistics_suggestion_added";
        const verb = t(applied ? doneText : action);
        return (
          <ShTile
            key={s.id}
            title={nameOf(t, s, verb)}
            description={
              <>
                <span className="ds-suggestion__action">{verb}</span>
                <span className="ds-suggestion__why">{t(s.messageKey, s.params)}</span>
              </>
            }
            icon={iconOf(s)}
            tag={
              p.fresh.has(s.id) && !applied ? (
                <ShTag tone="accent" label={t("settings_suggestions_new")} />
              ) : undefined
            }
            disabled={applied}
            onActivate={() => p.apply(s)}
          />
        );
      })}
    </ShTileGrid>
  );
}

export function SuggestionsTab() {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const doc = useDoc() ?? {};
  const groups = useStatisticsGroups();
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  // Frozen for the visit, so a mark does not vanish while it is shown.
  const fresh = useRef(new Set<string>()).current;
  const now = localNow(facade.ports.environment);
  const items = groups ? suggestionsOf(groups, doc, now) : [];
  const summary = facade.usage.summary();
  const shelves = [
    ...((Array.isArray(doc.shelves) ? doc.shelves : []) as Doc[]),
    ...((Array.isArray(doc.smartShelves) ? doc.smartShelves : []) as Doc[]),
  ]
    .filter((s) => s?.id)
    .map((s) => ({ id: String(s.id), title: s.title as string | undefined }));
  const cleanup =
    groups && doc.removalSuggestionsEnabled === true
      ? removals(shelves, summary.shelfViews, summary.totalDays)
      : [];
  for (const s of items) if (facade.suggestionsSeen.isNew(s.id)) fresh.add(s.id);
  useEffect(() => () => facade.suggestionsSeen.mark([...fresh]), [facade, fresh]);
  const mark = (id: string) => setDone((was) => new Set(was).add(id));
  const apply = (s: Suggestion) => {
    if (done.has(s.id)) return;
    const shelfId = s.removeShelfId;
    if (!shelfId) return void applySuggestion(screen, s).then(() => mark(s.id));
    const name = String(s.params.name ?? "");
    const body = t("settings_statistics_remove_confirm_body");
    confirmAction(screen, {
      title: t("settings_statistics_remove_confirm_title"),
      body: name ? `${name}\n\n${body}` : body,
      okText: t("settings_statistics_suggestion_remove"),
      cancelText: t("cancel"),
      onConfirm: () => void facade.commands.remove(shelfId).then(() => mark(s.id)),
    });
  };
  return (
    <>
      <DiscoverSection />
      <div className="ds-page-hint">{t("settings_suggestions_desc")}</div>
      <PageSection
        id="sg-create"
        title={t("settings_suggestions_creation")}
        count={items.length}
        icon={<SparkleIcon size={14} />}
        initialOpen
      >
        <PrefToggle
          field="templateSuggestionsEnabled"
          label={t("settings_statistics_suggest_on_create")}
        />
        <Tiles items={items} done={done} fresh={fresh} apply={apply} />
      </PageSection>
      <PageSection
        id="sg-removal"
        title={t("settings_suggestions_cleanup")}
        count={cleanup.length}
        icon={<TrashIcon size={14} />}
        initialOpen
      >
        <PrefToggle
          field="removalSuggestionsEnabled"
          label={t("settings_statistics_suggest_removal")}
        />
        <Tiles items={cleanup} done={done} fresh={fresh} apply={apply} />
      </PageSection>
    </>
  );
}

/** The suggested templates or recipes the creation dialog shows first, up to five suggestions. */
export function useCreationSuggestions(smart: boolean): readonly Suggestion[] {
  const { facade } = useScreen();
  const doc = useDoc() ?? {};
  const on = doc.templateSuggestionsEnabled === true;
  const [items, setItems] = useState<readonly Suggestion[]>([]);
  useEffect(() => {
    if (!on) return setItems([]);
    let alive = true;
    void facade.statistics().then((groups) => {
      if (!alive) return;
      const now = localNow(facade.ports.environment);
      const doc = (facade.document.current() ?? {}) as Doc;
      setItems(
        suggestionsOf(groups, doc, now, { max: 5, ...(smart ? { smartEnabled: true } : {}) }),
      );
    });
    return () => {
      alive = false;
    };
  }, [facade, on, smart]);
  return items;
}

/** After the start, toasts once when a suggestion is new, and marks them all seen. */
export function toastNewSuggestions(screen: Screen): () => void {
  const { facade } = screen;
  return (
    facade.ports.environment?.timers.set(SUGGESTIONS_TOAST_MS, () => {
      const doc = (facade.document.current() ?? {}) as Doc;
      if (doc.templateSuggestionsEnabled !== true || doc.lightModeEnabled === true) return;
      void Promise.all([facade.statistics(), facade.suggestionsSeen.loaded]).then(([groups]) => {
        const now = localNow(facade.ports.environment);
        const all = suggestionsOf(groups, (facade.document.current() ?? {}) as Doc, now);
        const fresh = all.filter((s) => facade.suggestionsSeen.isNew(s.id));
        facade.suggestionsSeen.mark(all.map((s) => s.id));
        if (!fresh.length) return;
        toast(screen, "suggestion", screen.texts.current()("suggestion_toast_body"), undefined, {
          onActivate: () => openSettings(screen, "suggestions"),
        });
      });
    }) ?? (() => {})
  );
}
