// The Statistics tab: the last two weeks of use against the week before, the library's counts, the
// usage blocks, and each statistics provider's entries by category; at Light, the recap alone.
import {
  ShBlock,
  ShBlockGrid,
  ShButton,
  ShFocusable,
  ShKeyValue,
  ShSection,
} from "@shelveslabs/ui";
import {
  ShBarList,
  ShColumnChart,
  ShMeter,
  ShMetric,
  type ShTone,
  ShTrendChart,
} from "@shelveslabs/ui/charts";
import { type ReactNode, useEffect, useState } from "react";
import {
  LIBRARY_STATISTICS,
  type StatisticsEntry,
  cardKinds,
  composition,
  shelfSources,
  shelfTypes,
} from "../../usage/statistics";
import type { DailyTotal, UsageSummary } from "../../usage/usage";
import type { StatisticsGroup } from "../facade";
import { FEATURE_TEXTS, featureLabel } from "../feature-names";
import { confirmAction } from "../dialogs";
import { GamepadIcon, PlayIcon, RewindIcon, SlidersIcon, StackIcon, TrashIcon } from "../icons";
import { useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { RewindRows } from "../rewind/entries";
import { EarlierHistoryHint } from "./history";
import { PageSection, PrefToggle, useDoc, usePageDraws } from "./page";

type Doc = Record<string, unknown>;

const CATEGORY_ORDER = [
  "library",
  "status",
  "time",
  "compat",
  "shelves",
  "shelf_types",
  "card_types",
  "over_time",
  "other",
];
const PROVIDER_TEXTS: Readonly<Record<string, string>> = {
  "deck-shelves.library": "settings_statistics_provider_library",
  "deck-shelves.shelf-stats": "settings_statistics_provider_shelf",
};
const SHELF_TYPE_TEXTS: Readonly<Record<string, string>> = {
  normal: "settings_statistics_shelftype_normal",
  smart: "settings_statistics_shelftype_smart",
};
const SOURCE_TEXTS: Readonly<Record<string, string>> = {
  collection: "source_collection",
  tab: "source_tab",
  filter: "source_filter",
  external: "source_external",
  wishlist: "source_wishlist",
  store: "source_store",
  composite: "source_composite",
  smart: "source_smart",
};
const SOURCE_ORDER = [
  "collection",
  "tab",
  "filter",
  "wishlist",
  "store",
  "composite",
  "smart",
  "external",
];
const CARD_TEXTS: Readonly<Record<string, string>> = {
  game: "settings_statistics_cardtype_game",
  nonsteam: "settings_statistics_cardtype_nonsteam",
  store: "settings_statistics_cardtype_store",
  wishlist: "settings_statistics_cardtype_wishlist",
  featured: "settings_statistics_cardtype_featured",
  decorative: "settings_statistics_cardtype_decorative",
  hidden: "settings_statistics_cardtype_hidden",
  normal: "settings_statistics_cardtype_normal",
};
const LIBRARY_FIGURES = [
  "total_games",
  "installed_games",
  "played_games",
  "total_playtime",
  "avg_playtime",
  "most_played",
];
const HOURS = new Set(["total_playtime", "avg_playtime", "most_played"]);
const TONES: readonly ShTone[] = ["accent", "info", "ok", "warning", "danger", "neutral"];
const SHARES_KEY = "stats-shares-v1";

const labelOf = (t: Translate, e: StatisticsEntry) => {
  const key = `stat_${e.id}`;
  const text = t(key);
  return text === key ? e.label : text;
};
const entryText = (e: StatisticsEntry) => (e.unit ? `${e.value} ${e.unit}` : String(e.value));

function useStatistics(): readonly StatisticsGroup[] | undefined {
  const { facade } = useScreen();
  const [groups, setGroups] = useState<readonly StatisticsGroup[]>();
  useEffect(() => {
    let alive = true;
    let stop: (() => void) | undefined;
    // Off the first draw: reading the library is the heavy part. A burst of changes reads once.
    const read = () => {
      stop?.();
      stop = facade.ports.environment?.timers.set(60, () => {
        stop = undefined;
        void facade.statistics().then((found) => alive && setGroups(found));
      });
    };
    read();
    const stopChanges = facade.statisticsChanges(read);
    return () => {
      alive = false;
      stop?.();
      stopChanges();
    };
  }, [facade]);
  return groups;
}

function useShares(): [boolean, () => void] {
  const { facade } = useScreen();
  const [shares, setShares] = useState(false);
  useEffect(() => {
    void facade.ports.storage?.read(SHARES_KEY).then(
      (v) => setShares(v === true),
      () => {},
    );
  }, [facade]);
  return [
    shares,
    () =>
      setShares((was) => {
        void facade.ports.storage?.write(SHARES_KEY, !was).catch(() => {});
        return !was;
      }),
  ];
}

type Slice = { readonly key: string; readonly label: string; readonly value: number };

const textOf = (value: number, total: number, shares: boolean) =>
  shares ? `${total > 0 ? Math.round((value / total) * 100) : 0}%` : String(value);

type Span = "third" | "half";

// A chart under its title in a block of the grid, with its period under it; the charts name
// themselves only to a reader.
function Titled(p: { title: string; span: Span; note?: string; children: ReactNode }) {
  return (
    <ShBlock span={p.span}>
      <ShSection variant="list" title={p.title} note={p.note}>
        {p.children}
      </ShSection>
    </ShBlock>
  );
}

function Meter(p: { title: string; slices: readonly Slice[]; shares: boolean }) {
  const total = p.slices.reduce((sum, s) => sum + s.value, 0);
  if (total <= 0) return null;
  return (
    <Titled title={p.title} span="third">
      {/* A stop of its own, so the D-pad reaches the legend's figures. */}
      <ShFocusable className="ds-stat-meter" focusable>
        <ShMeter
          label={p.title}
          segments={p.slices.map((s, i) => ({
            id: s.key,
            label: s.label,
            value: s.value,
            valueText: textOf(s.value, total, p.shares),
            tone: TONES[i % TONES.length] as ShTone,
          }))}
        />
      </ShFocusable>
    </Titled>
  );
}

function Bars(p: { title: string; rows: readonly Slice[]; shares: boolean; span?: Span }) {
  const total = p.rows.reduce((sum, r) => sum + r.value, 0);
  if (p.rows.length === 0) return null;
  return (
    <Titled title={p.title} span={p.span ?? "half"}>
      <ShBarList
        label={p.title}
        items={p.rows.map((r) => ({
          id: r.key,
          label: r.label,
          value: r.value,
          valueText: textOf(r.value, total, p.shares),
        }))}
      />
    </Titled>
  );
}

const sum = (points: readonly DailyTotal[], key: "launches" | "views" | "features") =>
  points.reduce((total, p) => total + p[key], 0);
const totalOf = (points: readonly DailyTotal[]) =>
  points.reduce((total, p) => total + p.launches + p.views + p.features, 0);

const DIRECTION_TEXT = { up: "▲", down: "▼", flat: "—" } as const;

const directionOf = (value: number, before: number) => {
  if (value === before) return "flat";
  return value > before ? "up" : "down";
};

const changeText = (value: number, before: number) =>
  before > 0 ? `${Math.abs(Math.round(((value - before) / before) * 100))}%` : "";

function Kpi(p: { title: string; value: number; before: number; detail: string }) {
  const direction = directionOf(p.value, p.before);
  return (
    <ShMetric
      label={p.title}
      value={p.value}
      detail={`${p.detail} · ${p.before}`}
      change={{
        direction,
        text: changeText(p.value, p.before),
        good: direction === "up",
        directionText: DIRECTION_TEXT[direction],
      }}
    />
  );
}

// The last week against the week before it, the four figures in one row; the D-pad goes across
// them as they sit.
function Kpis({ series }: { series: readonly DailyTotal[] }) {
  const t = useTexts();
  const half = Math.floor(series.length / 2) || 1;
  const recent = series.slice(half);
  const before = series.slice(0, half);
  const detail = t("settings_statistics_trends_kpi_window");
  const kinds = [
    ["settings_statistics_usage_launches", "launches"],
    ["settings_statistics_trends_views", "views"],
    ["settings_statistics_usage_features", "features"],
  ] as const;
  return (
    <ShBlock>
      <ShFocusable className="ds-stat-kpis" flow="grid">
        {kinds.map(([title, key]) => (
          <Kpi
            key={key}
            title={t(title)}
            value={sum(recent, key)}
            before={sum(before, key)}
            detail={detail}
          />
        ))}
        <Kpi
          title={t("settings_statistics_trends_total")}
          value={totalOf(recent)}
          before={totalOf(before)}
          detail={detail}
        />
      </ShFocusable>
    </ShBlock>
  );
}

const smooth = (values: readonly number[]) =>
  values.map((v, i) => ((values[i - 1] ?? v) + v + (values[i + 1] ?? v)) / 3);

function breakdowns(
  t: Translate,
  doc: Doc,
  summary: UsageSummary,
  resultOf: (id: string) => readonly number[] | undefined,
  isShortcut: (id: number) => boolean,
) {
  const shelves = [
    ...((Array.isArray(doc.shelves) ? doc.shelves : []) as Doc[]),
    ...((Array.isArray(doc.smartShelves) ? doc.smartShelves : []) as Doc[]),
  ].filter((s) => s?.id);
  const byUse = (
    rec: Readonly<Record<string, number>>,
    name: (key: string) => string | undefined,
  ) =>
    Object.entries(rec)
      .sort((a, b) => b[1] - a[1])
      .flatMap(([key, value]) => {
        const label = name(key);
        return label === undefined ? [] : [{ key, label, value }];
      });
  const topShelves = shelves
    .map((s) => ({
      key: String(s.id),
      label: String(s.title || s.id),
      value: summary.shelfViews[String(s.id)] ?? 0,
    }))
    .sort((a, b) => b.value - a.value);
  const features = [...new Set([...Object.keys(FEATURE_TEXTS), ...Object.keys(summary.featureUse)])]
    .map((key) => ({
      key,
      label: featureLabel(t, key),
      value: summary.featureUse[key] ?? 0,
    }))
    .sort((a, b) => b.value - a.value);
  const kinds = cardKinds(doc, resultOf, isShortcut);
  const cardTypes = ["game", "nonsteam", "store", "wishlist"].map((key) => ({
    key,
    label: t(CARD_TEXTS[key] as string),
    value: kinds[key] ?? 0,
  }));
  const counts = (id: string) => resultOf(id)?.length;
  const parts = composition(doc, counts).map((r) => ({
    key: r.key,
    label: t(CARD_TEXTS[r.key] as string),
    value: r.value,
  }));
  const types = Object.entries(shelfTypes(doc))
    .map(([key, value]) => ({ key, label: t(SHELF_TYPE_TEXTS[key] as string), value }))
    .filter((d) => d.value > 0);
  const sources = shelfSources(doc);
  const sourceRows = SOURCE_ORDER.filter((k) => (sources[k] ?? 0) > 0).map((key) => ({
    key,
    label: t(SOURCE_TEXTS[key] as string),
    value: sources[key] as number,
  }));
  return { shelves, byUse, topShelves, features, cardTypes, parts, types, sourceRows };
}

const dayOf = (d: DailyTotal) => d.date.slice(8);
const totalsOf = (series: readonly DailyTotal[]) =>
  series.map((d) => d.launches + d.views + d.features);

function activityColumns(series: readonly DailyTotal[], totals: readonly number[]) {
  const trend = smooth(totals);
  return series.map((d, i) => ({
    id: d.date,
    label: dayOf(d),
    value: totals[i] ?? 0,
    valueText: String(totals[i] ?? 0),
    trend: trend[i],
    parts: [
      { tone: "accent" as const, value: d.launches },
      { tone: "ok" as const, value: d.views },
      { tone: "warning" as const, value: d.features },
    ],
  }));
}

function shareColumns(series: readonly DailyTotal[], totals: readonly number[]) {
  return series.map((d, i) => {
    const total = totals[i] ?? 0;
    const all = Math.max(1, total);
    return {
      id: d.date,
      label: dayOf(d),
      value: total ? 100 : 0,
      valueText: String(total),
      parts: [
        { tone: "accent" as const, value: (d.launches / all) * 100 },
        { tone: "ok" as const, value: (d.views / all) * 100 },
        { tone: "warning" as const, value: (d.features / all) * 100 },
      ],
    };
  });
}

function cumulativePoints(series: readonly DailyTotal[], totals: readonly number[]) {
  let running = 0;
  return series.map((d, i) => {
    running += totals[i] ?? 0;
    return { id: d.date, label: dayOf(d), value: running, valueText: String(running) };
  });
}

type Breakdowns = ReturnType<typeof breakdowns>;

function TrendGrid(p: { series: readonly DailyTotal[]; b: Breakdowns; shares: boolean }) {
  const t = useTexts();
  const period = t("settings_statistics_trends_window");
  const activity = t("settings_statistics_chart_activity");
  const breakdown = t("settings_statistics_chart_breakdown");
  const cumulative = t("settings_statistics_chart_cumulative");
  const legend = [
    { tone: "accent" as const, label: t("settings_statistics_usage_launches") },
    { tone: "ok" as const, label: t("settings_statistics_trends_views") },
    { tone: "warning" as const, label: t("settings_statistics_usage_features") },
  ];
  const totals = totalsOf(p.series);
  const { b, shares } = p;
  return (
    <ShBlockGrid>
      <Kpis series={p.series} />
      <Titled title={activity} span="half" note={period}>
        <ShColumnChart
          label={activity}
          legend={legend}
          columns={activityColumns(p.series, totals)}
        />
      </Titled>
      <Titled title={breakdown} span="half" note={t("settings_statistics_chart_breakdown_sub")}>
        <ShColumnChart
          label={breakdown}
          legend={legend}
          max={100}
          columns={shareColumns(p.series, totals)}
        />
      </Titled>
      <Titled title={cumulative} span="third" note={period}>
        <ShTrendChart label={cumulative} points={cumulativePoints(p.series, totals)} area />
      </Titled>
      <Meter
        title={t("settings_statistics_usage_card_types")}
        slices={b.cardTypes}
        shares={shares}
      />
      <Meter title={t("settings_statistics_card_composition")} slices={b.parts} shares={shares} />
      <Meter title={t("settings_statistics_shelf_types")} slices={b.types} shares={shares} />
      <Meter title={t("settings_statistics_shelf_sources")} slices={b.sourceRows} shares={shares} />
      <Bars
        title={t("settings_statistics_usage_features")}
        rows={b.features}
        shares={shares}
        span="third"
      />
      <Bars
        title={t("settings_statistics_usage_top_shelves")}
        rows={b.topShelves}
        shares={shares}
      />
    </ShBlockGrid>
  );
}

const usedAtAll = (summary: UsageSummary) =>
  summary.totalCardLaunches > 0 || summary.totalShelfViews > 0 || summary.totalFeatureUse > 0;

function Trends(p: { shares: boolean; toggle: () => void }) {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = useDoc() ?? {};
  useReading({ current: facade.usage.record, subscribe: facade.usage.subscribe });
  const summary = facade.usage.summary();
  const library = facade.ports.library;
  const b = breakdowns(
    t,
    doc,
    summary,
    (id) => facade.shelf(id).current()?.ids,
    (id) => library?.apps().find((a) => a.appId === id)?.kind === "shortcut",
  );
  const hasData = usedAtAll(summary);
  const mark = p.shares ? "%" : "#";
  return (
    <PageSection
      id="stat-trends"
      title={t("settings_statistics_trends")}
      icon={<SlidersIcon size={14} />}
      initialOpen
      after={
        hasData ? (
          <span className="ds-stat-mark">
            <ShButton shape="square" ariaLabel={mark} onActivate={p.toggle}>
              {mark}
            </ShButton>
          </span>
        ) : undefined
      }
    >
      {hasData ? (
        <TrendGrid series={facade.usage.daily(14)} b={b} shares={p.shares} />
      ) : (
        <div className="ds-page-hint">{t("settings_statistics_usage_empty")}</div>
      )}
    </PageSection>
  );
}

function LibraryTrends({ groups }: { groups: readonly StatisticsGroup[] | undefined }) {
  const t = useTexts();
  const lib = groups?.find((g) => g.id === LIBRARY_STATISTICS);
  const byId = new Map((lib?.entries ?? []).map((e) => [e.id, e] as const));
  const num = (id: string) => {
    const n = Number(byId.get(id)?.value ?? 0);
    return Number.isFinite(n) ? n : 0;
  };
  const label = (id: string) => {
    const e = byId.get(id);
    return e ? labelOf(t, e) : id;
  };
  const total = num("total_games");
  if (total <= 0) return null;
  const slice = (id: string) => ({ key: id, label: label(id), value: num(id) });
  // An entry the provider left out has no row.
  const rows = (ids: readonly [string, number?][]) =>
    ids
      .filter(([id]) => byId.has(id))
      .map(([id, value]) => ({ key: id, label: label(id), value: value ?? num(id) }));
  return (
    <PageSection
      id="stat-library"
      title={t("settings_statistics_library_trends")}
      icon={<GamepadIcon size={14} />}
      initialOpen
    >
      <ShBlockGrid>
        {LIBRARY_FIGURES.map((id) => (
          <ShBlock key={id} span="third">
            <ShMetric label={label(id)} value={HOURS.has(id) ? `${num(id)} h` : num(id)} />
          </ShBlock>
        ))}
        <Meter
          title={t("settings_statistics_lib_source")}
          slices={[slice("steam_games"), slice("non_steam_games")].filter((s) => s.value > 0)}
          shares={false}
        />
        <Meter
          title={t("settings_statistics_lib_compat")}
          slices={["deck_verified", "deck_playable", "deck_unsupported", "deck_unknown"]
            .map(slice)
            .filter((s) => s.value > 0)}
          shares={false}
        />
        <Bars
          title={t("settings_statistics_lib_install")}
          span="third"
          shares={false}
          rows={[
            { key: "installed", label: label("installed_games"), value: num("installed_games") },
            {
              key: "not_installed",
              label: t("settings_statistics_lib_not_installed"),
              value: Math.max(0, total - num("installed_games")),
            },
          ]}
        />
        <Bars
          title={t("settings_statistics_lib_activity")}
          span="half"
          shares={false}
          rows={rows([["recently_played_7d"], ["recently_played_30d"], ["never_played_games"]])}
        />
        <Bars
          title={t("settings_statistics_lib_composition")}
          span="half"
          shares={false}
          rows={rows([["favorite_games"], ["hidden_games"], ["updates_pending"]])}
        />
      </ShBlockGrid>
    </PageSection>
  );
}

function UsageBlock(p: { title: string; rows: readonly Slice[] }) {
  if (p.rows.length === 0) return null;
  return (
    <ShBlock span="third">
      <ShSection variant="list" title={p.title}>
        <ShKeyValue
          items={p.rows.map((r) => ({
            key: r.key,
            label: r.label,
            value: String(r.value),
            mono: false,
          }))}
        />
      </ShSection>
    </ShBlock>
  );
}

function Usage() {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const doc = useDoc() ?? {};
  useReading({ current: facade.usage.record, subscribe: facade.usage.subscribe });
  const summary = facade.usage.summary();
  const library = facade.ports.library;
  const b = breakdowns(
    t,
    doc,
    summary,
    (id) => facade.shelf(id).current()?.ids,
    (id) => library?.apps().find((a) => a.appId === id)?.kind === "shortcut",
  );
  const hasUsage =
    summary.totalCardLaunches > 0 || summary.totalShelfViews > 0 || summary.totalFeatureUse > 0;
  const names = new Map(b.shelves.map((s) => [String(s.id), String(s.title ?? "")]));
  const clear = () =>
    confirmAction(screen, {
      title: t("settings_statistics_usage_clear"),
      body: t("settings_confirm_irreversible"),
      okText: t("settings_statistics_usage_clear"),
      cancelText: t("cancel"),
      onConfirm: () => void facade.usage.clear(),
    });
  let content: ReactNode;
  if (!hasUsage && b.shelves.length === 0)
    content = <div className="ds-page-hint">{t("settings_statistics_usage_empty")}</div>;
  else
    content = (
      <>
        {hasUsage ? (
          <div className="ds-page-hint">
            {`${t("settings_statistics_usage_days")}: ${summary.totalDays} · ${t("settings_statistics_usage_launches")}: ${summary.totalCardLaunches} · ${t("settings_statistics_trends_views")}: ${summary.totalShelfViews} · ${t("settings_statistics_usage_features")}: ${summary.totalFeatureUse}`}
          </div>
        ) : null}
        <ShBlockGrid>
          <UsageBlock
            title={t("settings_statistics_usage_top_shelves")}
            rows={b.byUse(summary.shelfViews, (k) => names.get(k))}
          />
          <UsageBlock
            title={t("settings_statistics_usage_card_types")}
            rows={b.byUse(summary.cardLaunches, (k) =>
              CARD_TEXTS[k] ? t(CARD_TEXTS[k] as string) : k,
            )}
          />
          <UsageBlock
            title={t("settings_statistics_usage_features")}
            rows={b.byUse(summary.featureUse, (k) => featureLabel(t, k))}
          />
          <UsageBlock title={t("settings_statistics_shelf_types")} rows={b.types} />
          <UsageBlock title={t("settings_statistics_shelf_sources")} rows={b.sourceRows} />
          <UsageBlock title={t("settings_statistics_card_composition")} rows={b.parts} />
        </ShBlockGrid>
      </>
    );
  return (
    <PageSection
      id="stat-usage"
      title={t("settings_statistics_usage")}
      icon={<PlayIcon size={14} />}
      initialOpen
      after={
        <ShButton
          shape="square"
          ariaLabel={t("settings_statistics_usage_clear")}
          disabled={!hasUsage}
          icon={<TrashIcon size={12} />}
          onActivate={clear}
        />
      }
    >
      {content}
    </PageSection>
  );
}

function ProviderArea({ group }: { group: StatisticsGroup }) {
  const t = useTexts();
  const categoryOf = (e: StatisticsEntry) =>
    e.category && CATEGORY_ORDER.includes(e.category) ? e.category : "other";
  const own = PROVIDER_TEXTS[group.id];
  const title = own ? t(own) : group.name;
  return (
    <PageSection id={`stat-${title}`} title={title} icon={<StackIcon size={14} />} initialOpen>
      {CATEGORY_ORDER.filter((c) => group.entries.some((e) => categoryOf(e) === c)).map(
        (category) => (
          <ShSection key={category} variant="page" title={t(`settings_statistics_cat_${category}`)}>
            <ShBlockGrid>
              {group.entries
                .filter((e) => categoryOf(e) === category)
                .map((e) => (
                  <ShBlock key={e.id} span="third">
                    <ShMetric label={labelOf(t, e)} value={entryText(e)} />
                  </ShBlock>
                ))}
            </ShBlockGrid>
          </ShSection>
        ),
      )}
    </PageSection>
  );
}

// The recap's two switches; its editions are the rows above the description.
function RewindSection({ open }: { open: boolean }) {
  const t = useTexts();
  return (
    <PageSection
      id="stat-rewind"
      title={t("rewind_section")}
      icon={<RewindIcon size={14} />}
      initialOpen={open}
    >
      <PrefToggle
        field="rewindSeasonalEntry"
        label={t("rewind_seasonal_entry")}
        description={t("rewind_seasonal_entry_desc")}
        absent
      />
      <PrefToggle
        field="rewindReducedMotion"
        label={t("rewind_reduced_motion")}
        description={t("rewind_reduced_motion_desc")}
      />
    </PageSection>
  );
}

// Apart from the recap, so a level without them neither asks the providers nor reads the usage.
function Figures() {
  const t = useTexts();
  const groups = useStatistics();
  const [shares, toggle] = useShares();
  // The library's own entries are all in its trends above.
  const areas = (groups ?? []).filter((g) => g.entries.length > 0 && g.id !== LIBRARY_STATISTICS);
  return (
    <>
      <div className="ds-page-hint">{t("settings_statistics_desc")}</div>
      <EarlierHistoryHint />
      <Trends shares={shares} toggle={toggle} />
      <LibraryTrends groups={groups} />
      <Usage />
      {areas.map((g) => (
        <ProviderArea key={g.id} group={g} />
      ))}
    </>
  );
}

export function StatisticsTab() {
  const figures = usePageDraws("statisticsFigures");
  return (
    <>
      <RewindRows />
      {figures ? <Figures /> : null}
      <RewindSection open={!figures} />
    </>
  );
}
