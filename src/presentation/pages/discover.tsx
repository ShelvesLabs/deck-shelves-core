// The discoveries at the top of the Suggestions tab: one tile per discovery with games, and the
// dialog a tile opens with its games and the reason each one is there.
import {
  ShButton,
  ShButtonSet,
  ShCount,
  ShModal,
  ShResultRow,
  ShSection,
  ShTile,
  ShTileGrid,
} from "@shelveslabs/ui";
import { cloneElement, type ReactElement, useEffect, useState } from "react";
import type { ItemId } from "@santojon/resolver";
import { type Discovery, labelOf, smartFieldsOf } from "../../discovery/catalog";
import type { Found, Reason } from "../../discovery/discovery";
import { smartFromFilter } from "../../editor/saved-filter";
import { agoOf, LONG_SPANS } from "../dates";
import { openEditor } from "../editor/editor";
import { RECIPE_ICONS } from "../editor/template-icons";
import type { Presentation } from "../facade";
import { TargetIcon } from "../icons";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { PageSection } from "./page";

type Reasons = ReadonlyMap<ItemId, readonly Reason[]>;

// The discoveries on a field of their own draw the icon of the recipe nearest in spirit.
const ICON_OF: Readonly<Record<string, string>> = {
  short: "quick_play",
  offline: "travel_mode",
  battery: "short_battery",
};

function iconOf(d: Discovery) {
  const art = RECIPE_ICONS[ICON_OF[d.id] ?? d.mode];
  return art
    ? cloneElement(art as ReactElement<{ width?: number; height?: number }>, {
        width: 26,
        height: 26,
      })
    : undefined;
}

const countOf = (found: Found) => (found.more ? `${found.ids.length}+` : String(found.ids.length));

/** A game's reason in the screens' language, its parts joined. */
function reasonText(t: Translate, ago: (ms: number) => string, reasons: readonly Reason[]) {
  return reasons
    .map((r) => t(r.key, r.ago === undefined ? r.values : { ...r.values, when: ago(r.ago) }))
    .join(" · ");
}

type Run = (signal: AbortSignal) => Promise<void>;

// Off the first draw, as the statistics are read, and again at each new key; what runs is
// dropped when the screen goes.
function useLater(facade: Presentation, run: Run, key: unknown) {
  useEffect(() => {
    const controller = new AbortController();
    const go = () => void run(controller.signal).catch(() => {});
    const timers = facade.ports.environment?.timers;
    const cancel = timers?.set(60, go);
    if (!timers) go();
    return () => {
      cancel?.();
      controller.abort();
    };
  }, [facade, run, key]);
}

interface Shown {
  readonly found: readonly Found[];
  /** The reason of each discovery's first game. */
  readonly first: ReadonlyMap<string, readonly Reason[]>;
}

async function firstReasons(facade: Presentation, found: readonly Found[], signal: AbortSignal) {
  const { discoveries } = facade;
  const read = await Promise.all(
    found.map(async (f) => {
      const id = f.ids[0] as ItemId;
      const reasons = await discoveries.reasons(f, [id], signal);
      return [f.discovery.id, reasons.get(id) ?? []] as const;
    }),
  );
  return new Map(read);
}

function useShown(): Shown | undefined {
  const { facade } = useScreen();
  const [shown, setShown] = useState<Shown>();
  const [run] = useState(
    (): Run => async (signal) => {
      const found = await facade.discoveries.resolve(signal);
      const first = await firstReasons(facade, found, signal);
      if (!signal.aborted) setShown({ found, first });
    },
  );
  useLater(facade, run, run);
  return shown;
}

/** The section the Suggestions tab draws first. */
export function DiscoverSection() {
  const screen = useScreen();
  const t = useTexts();
  const shown = useShown();
  const ago = agoOf(screen.facade, LONG_SPANS);
  const found = shown?.found ?? [];
  return (
    <PageSection
      id="sg-discover"
      title={t("settings_discover_title")}
      count={found.length}
      icon={<TargetIcon size={14} />}
      initialOpen
    >
      <div className="ds-page-hint">{t("settings_discover_desc")}</div>
      {found.length > 0 ? (
        <ShTileGrid className="ds-tiles" minWidth={120}>
          {found.map((f) => (
            <ShTile
              key={f.discovery.id}
              title={t(labelOf(f.discovery))}
              description={reasonText(t, ago, shown?.first.get(f.discovery.id) ?? [])}
              icon={iconOf(f.discovery)}
              tag={<ShCount value={countOf(f)} />}
              onActivate={() => openDiscovery(screen, f)}
            />
          ))}
        </ShTileGrid>
      ) : null}
    </PageSection>
  );
}

/** Opens a discovery's dialog in the place's dialog stack. */
export function openDiscovery(screen: Screen, found: Found): void {
  screen.open((close) => <DiscoveryDialog found={found} close={close} />);
}

const random = (screen: Screen) => screen.facade.ports.environment?.random ?? Math.random;

// The smart editor on a new draft of the discovery, for a shelf or a saved smart filter.
function draftOf(screen: Screen, d: Discovery, asFilter: boolean) {
  const fields = { name: screen.texts.current()(labelOf(d)), ...smartFieldsOf(d) };
  const opening = asFilter ? { savedFilter: "" } : {};
  openEditor(screen, smartFromFilter(fields, random(screen)), {
    kind: "smart",
    mode: "create",
    apply: fields,
    ...opening,
  });
}

async function followedOnce(
  facade: Presentation,
  d: Discovery,
  signal: AbortSignal,
): Promise<[Found | undefined, Reasons]> {
  const again = (await facade.discoveries.resolve(signal)).find((f) => f.discovery === d);
  if (!again) return [undefined, new Map()];
  return [again, await facade.discoveries.reasons(again, again.ids, signal)];
}

// The discovery again, and its games' reasons: at the opening and when what it reads changes.
function useFollowed(found: Found): [Found | undefined, Reasons] {
  const { facade } = useScreen();
  const [now, setNow] = useState<[Found | undefined, Reasons]>([found, new Map()]);
  const [turn, setTurn] = useState(0);
  const d = found.discovery;
  useEffect(
    () =>
      facade.previewing.follow(facade.discoveries.shelfOf(d), true, () => setTurn((n) => n + 1)),
    [facade, d],
  );
  const [run] = useState(
    (): Run => async (signal) => {
      const read = await followedOnce(facade, d, signal);
      if (!signal.aborted) setNow(read);
    },
  );
  useLater(facade, run, turn);
  return now;
}

function GameRows(p: { found: Found; reasons: Reasons; close: () => void }) {
  const { facade } = useScreen();
  const t = useTexts();
  const ago = agoOf(facade, LONG_SPANS);
  const library = facade.ports.library;
  const names = new Map((library?.apps() ?? []).map((a) => [a.appId, a.name] as const));
  const open = library?.openApp?.bind(library);
  return (
    <>
      {p.found.ids.map((id) => (
        <ShResultRow
          key={id}
          title={names.get(id) ?? String(id)}
          detail={reasonText(t, ago, p.reasons.get(id) ?? []) || undefined}
          onActivate={
            open
              ? () => {
                  p.close();
                  open(id);
                }
              : undefined
          }
        />
      ))}
    </>
  );
}

function DialogButtons(p: { d: Discovery; close: () => void }) {
  const screen = useScreen();
  const t = useTexts();
  const then = (asFilter: boolean) => () => {
    p.close();
    draftOf(screen, p.d, asFilter);
  };
  return (
    <ShButtonSet fill>
      <ShButton shape="wide" variant="primary" onActivate={then(false)}>
        {t("filter_create_shelf")}
      </ShButton>
      <ShButton shape="wide" onActivate={then(true)}>
        {t("discovery_save_filter")}
      </ShButton>
      <ShButton shape="wide" onActivate={p.close}>
        {t("close")}
      </ShButton>
    </ShButtonSet>
  );
}

function DiscoveryDialog(p: { found: Found; close: () => void }) {
  const t = useTexts();
  const d = p.found.discovery;
  const [found, reasons] = useFollowed(p.found);
  const count = found ? countOf(found) : "0";
  return (
    <ShModal
      title={t(labelOf(d))}
      description={t(`${labelOf(d)}_desc`)}
      size="full"
      onCancel={p.close}
      closeModal={p.close}
      actions={<DialogButtons d={d} close={p.close} />}
    >
      <ShSection variant="list" title={t("preview_count", { count })}>
        {found ? <GameRows found={found} reasons={reasons} close={p.close} /> : null}
      </ShSection>
    </ShModal>
  );
}
