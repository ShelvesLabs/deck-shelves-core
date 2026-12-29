// The documentation: eight tabs of text the D-pad walks, as 3.4.2 writes them, and the About tab
// with the edition's links.
import {
  ShBanner,
  ShButton,
  ShButtonSet,
  ShCollapsible,
  ShTextBlock,
  ShTextList,
} from "@shelveslabs/ui";
import { ShQrCode } from "@shelveslabs/ui/qr-code";
import { isValidElement, type ReactNode, useState } from "react";
import type { Target as SearchTarget } from "../../search/search";
import type { OverviewItem } from "../panel/rows";
import { FunnelIcon, InfoCircleIcon, OnlineIcon, SortIcon, SparkleIcon } from "../icons";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { canReport, openReport } from "./diagnostics";
import { openTour } from "./assistant";
import { Target, useOpenedBySeek } from "../search-field";
import { PageFrame, type PageTab } from "./page";
import { usePageSearch } from "./search";
import { tabTarget } from "./targets";

/** One line of a page: its kind and its text keys. */
type Block =
  | { readonly kind: "heading" | "subheading" | "text"; readonly key: string }
  | {
      readonly kind: "item";
      readonly term: readonly string[];
      readonly key: string;
      readonly note?: string;
    }
  | { readonly kind: "steps"; readonly keys: readonly string[] }
  | { readonly kind: "note" | "tip" | "caution"; readonly key: string }
  | {
      readonly kind: "group";
      readonly key: string;
      readonly items: readonly Block[];
      readonly open?: boolean;
    };

const heading = (key: string): Block => ({ kind: "heading", key });
const sub = (key: string): Block => ({ kind: "subheading", key });
const text = (key: string): Block => ({ kind: "text", key });
const item = (term: string | readonly string[], key: string, note?: string): Block => ({
  kind: "item",
  term: typeof term === "string" ? [term] : term,
  key,
  note,
});
const tip = (key: string): Block => ({ kind: "tip", key });
const note = (key: string): Block => ({ kind: "note", key });

/** The overview's groups; the edition may add items to each. */
export const OVERVIEW_GROUPS: readonly {
  readonly key: string;
  readonly items: readonly string[];
}[] = [
  {
    key: "about_group_v25_new",
    items: [
      "about_feature_settings_page",
      "about_feature_profiles",
      "about_feature_button_bindings",
      "about_feature_grip_buttons",
      "about_feature_composite_shelves",
      "about_feature_unified_list",
      "about_feature_drag_reorder",
      "about_feature_light_mode",
      "about_feature_integrations_toggle",
      "about_feature_built_in_chip",
      "about_feature_filter_v3",
      "about_feature_sort_v3",
      "about_feature_source_v3",
      "about_feature_asset_refresh",
      "about_feature_keyboard_bindings",
      "about_feature_screensaver",
      "about_feature_cloud_sync",
    ],
  },
  {
    key: "about_group_shelves_filters",
    items: [
      "about_feature_shelves",
      "about_feature_sources",
      "about_feature_filters",
      "about_feature_advanced_groups",
      "about_feature_smart_shelves",
      "about_feature_edit_smart",
      "about_feature_saved_filters",
      "about_feature_hide_recents",
      "about_feature_online_shelves",
    ],
  },
  {
    key: "about_group_library_options",
    items: [
      "about_feature_sort",
      "about_feature_new_sorts",
      "about_feature_manual_base_sort",
      "about_feature_new_filters",
      "about_feature_developer_filter",
      "about_feature_playtime",
    ],
  },
  {
    key: "about_group_appearance",
    items: [
      "about_feature_highlight_first",
      "about_feature_global_toggles",
      "about_feature_mouse_hover",
      "about_feature_hero_per_shelf",
      "about_feature_hero_global",
    ],
  },
  {
    key: "about_group_management",
    items: [
      "about_feature_first_run",
      "about_feature_templates",
      "about_feature_reorder",
      "about_feature_visibility",
      "about_feature_import_export",
      "about_feature_duplicate",
      "about_feature_compat",
      "about_feature_refresh",
      "about_feature_suspend_resume",
      "about_feature_atomic_settings",
      "about_feature_api",
      "about_feature_ci_tests",
      "about_feature_screenshot_automation",
    ],
  },
];

const HOWTO: readonly Block[] = [
  heading("about_howto_title"),
  { kind: "steps", keys: [1, 2, 3, 4, 5].map((n) => `about_howto_step${n}`) },
  tip("docs_howto_tip"),
  note("docs_howto_note_smart"),
  text("docs_howto_note_footer"),
];

const TEMPLATES = [
  "blank",
  "favorites",
  "recent",
  "installed",
  "most_played",
  "recently_added",
  "awaiting_update",
  "non_steam",
  "long_session",
  "steam_cloud",
  "deck_verified",
  "top_reviewed",
];

const SHELVES: readonly Block[] = [
  heading("docs_shelves_title"),
  text("docs_shelves_intro"),
  sub("docs_shelves_sources_title"),
  item("source_collection", "docs_shelves_source_collection"),
  item("source_tab", "docs_shelves_source_tab"),
  item("source_filter", "docs_shelves_source_filter"),
  tip("docs_shelves_child_filter_tip"),
  sub("docs_shelves_multi_source_title"),
  text("docs_shelves_multi_source_body"),
  tip("docs_shelves_multi_source_tip"),
  sub("docs_shelves_decoration_title"),
  text("docs_shelves_decoration_body"),
  tip("docs_shelves_decoration_tip"),
  sub("docs_shelves_quickactions_title"),
  text("docs_shelves_quickactions_body"),
  sub("docs_shelves_display_options_title"),
  text("docs_shelves_display_options_body"),
  sub("docs_shelves_manage_title"),
  text("docs_shelves_manage_body"),
  heading("docs_templates_title"),
  tip("docs_shelves_template_tip"),
  ...TEMPLATES.map((id) => item(`template_${id}`, `docs_template_${id}`)),
];

const SMART_GROUPS: readonly [string, readonly string[]][] = [
  ["docs_smart_group_daily", ["daily_pick", "recently_played", "time_of_day", "spare_time"]],
  ["docs_smart_group_deck_ready", ["deck_picks", "on_deck", "quick_play"]],
  [
    "docs_smart_group_discovery",
    ["not_started", "best_unplayed", "interrupted", "rediscover", "forgotten", "most_played_like"],
  ],
  [
    "docs_smart_group_anything_goes",
    [
      "random_pick",
      "non_steam",
      "long_session",
      "short_battery",
      "travel_mode",
      "low_battery_mode",
      "custom",
    ],
  ],
  [
    "docs_smart_group_heuristic",
    [
      "backlog_rescue",
      "forgotten_gems",
      "hidden_gems",
      "almost_finished",
      "recent_hidden_installs",
    ],
  ],
  ["docs_smart_group_social", ["couch_gaming", "coop_ready", "party_games", "friends_playing"]],
  ["docs_smart_group_rotation", ["weekly_rotation"]],
];

const SMART: readonly Block[] = [
  heading("docs_smart_shelves_title"),
  text("docs_smart_shelves_intro"),
  text("docs_smart_shelves_enable"),
  tip("docs_smart_shelves_hide_tip"),
  ...SMART_GROUPS.map(
    ([key, recipes]): Block => ({
      kind: "group",
      key,
      items: recipes.map((r) =>
        item(
          `smart_template_${r}`,
          r === "custom" ? "smart_template_custom_desc" : `docs_smart_template_${r}`,
          `docs_smart_sort_${r}`,
        ),
      ),
    }),
  ),
  sub("smart_surprise_me"),
  text("docs_smart_surprise_me"),
  sub("edit_tab_smart_filters"),
  text("docs_smart_filters_overview"),
  sub("smart_template_custom"),
  text("smart_template_custom_desc"),
  sub("docs_smart_params_title"),
  text("docs_smart_params_overview"),
  item("smart_param_min_deck_level", "docs_smart_param_min_deck_level"),
  item(["smart_param_max_playtime", "smart_param_min_playtime"], "docs_smart_param_playtime"),
  item(
    ["smart_param_days_ago", "smart_param_months_ago", "smart_param_years_ago"],
    "docs_smart_param_lookback",
  ),
  sub("smart_refresh_interval"),
  text("docs_smart_refresh_interval"),
  sub("smart_visible_hours_label"),
  text("docs_smart_visibility_window"),
  text("docs_smart_visibility_per_day"),
  sub("smart_visible_days_label"),
  text("docs_smart_visibility_days"),
  sub("smart_allow_day_overrides"),
  text("docs_smart_day_overrides"),
  sub("docs_smart_time_of_day_rotation_title"),
  text("docs_smart_time_of_day_rotation"),
];

const FILTER_ROWS: readonly [string, string][] = [
  ["filter_type_favorites", "docs_filter_favorites_desc"],
  ["filter_type_installed", "docs_filter_installed_desc"],
  ["filter_type_non_steam", "docs_filter_nonsteam_desc"],
  ["filter_type_hidden", "docs_filter_hidden_desc"],
  ["filter_type_update_pending", "docs_filter_update_pending_desc"],
  ["filter_type_is_new", "docs_filter_is_new_desc"],
  ["filter_type_deck_compatibility", "docs_filter_compat_desc"],
  ["filter_type_name_includes", "docs_filter_name_includes_desc"],
  ["filter_type_name_regex", "docs_filter_name_regex_desc"],
  ["filter_type_played_within_days", "docs_filter_played_within_desc"],
  ["filter_type_playtime_range", "docs_filter_playtime_range_desc"],
  ["filter_type_developer", "docs_filter_developer_desc"],
  ["filter_type_publisher", "docs_filter_publisher_desc"],
  ["filter_type_app_id_list", "docs_filter_appidlist_desc"],
  ["filter_type_collection", "docs_filter_collection_desc"],
  ["filter_type_shortcut_type", "docs_filter_shortcut_type_desc"],
  ["filter_type_app_status", "docs_filter_app_status_desc"],
  ["filter_type_cloud_available", "docs_filter_cloud_available_desc"],
  ["filter_type_controller_support", "docs_filter_controller_support_desc"],
  ["filter_type_friends_playing_now", "docs_filter_friends_playing_now_desc"],
  ["filter_type_friends_played_recently", "docs_filter_friends_played_recently_desc"],
  ["filter_type_friends", "docs_filter_friends_desc"],
  ["filter_type_store_tag", "docs_filter_store_tag_desc"],
  ["filter_type_achievements", "docs_filter_achievements_desc"],
  ["filter_type_store_category", "docs_filter_store_category_desc"],
  ["filter_type_purchase_date", "docs_filter_purchase_date_desc"],
  ["filter_type_discount", "docs_filter_discount_desc"],
  ["filter_type_game_language", "docs_filter_game_language_desc"],
  ["filter_type_group", "docs_filter_group_desc"],
];

const FILTERS: readonly Block[] = [
  heading("docs_filters_title"),
  text("docs_filters_intro"),
  sub("docs_filters_available_title"),
  ...FILTER_ROWS.map(([term, key]) => item(term, key)),
  sub("docs_filters_groups_title"),
  tip("docs_filters_and_or_tip"),
  tip("docs_filters_invert_tip"),
  text("docs_filters_groups_desc"),
];

const SORTS: readonly Block[] = [
  heading("docs_sort_title"),
  text("docs_filters_sort_body"),
  item("sort_alpha", "docs_sort_alpha_desc"),
  item("sort_recent", "docs_sort_recent_desc"),
  item("sort_added", "docs_sort_added_desc"),
  item("sort_playtime", "docs_sort_playtime_desc"),
  item("sort_release_date", "docs_sort_release_date_desc"),
  item("sort_size_on_disk", "docs_sort_size_desc"),
  item("sort_metacritic", "docs_sort_metacritic_desc"),
  item("sort_review_score", "docs_sort_review_desc"),
  note("docs_filters_sort_tab_note"),
  sub("docs_sort_direction_title"),
  tip("docs_sort_direction_tip"),
  text("docs_sort_direction_body"),
  sub("docs_sort_multikey_title"),
  tip("docs_sort_multikey_tip"),
  text("docs_sort_multikey_body"),
];

const ONLINE: readonly Block[] = [
  heading("docs_online_title"),
  text("docs_online_body"),
  sub("docs_online_enable_title"),
  text("docs_online_enable_body"),
  note("docs_online_privacy_note"),
  sub("docs_online_sources_title"),
  item("source_wishlist", "docs_online_source_wishlist_desc"),
  item("source_store", "docs_online_source_store_desc"),
  sub("docs_online_templates_title"),
  item("template_wishlist", "docs_online_template_wishlist_desc"),
  item("template_wishlist_on_sale", "docs_online_template_wishlist_on_sale_desc"),
  item("template_free_wishlist", "docs_online_template_free_wishlist_desc"),
  item("template_free_now", "docs_online_template_free_now_desc"),
  sub("docs_online_sorts_title"),
  item("sort_price_low", "docs_online_sort_price_low_desc"),
  item("sort_discount_high", "docs_online_sort_discount_high_desc"),
  item("sort_original_price_high", "docs_online_sort_original_price_high_desc"),
  sub("docs_online_exclude_title"),
  text("docs_online_exclude_body"),
  sub("docs_online_discount_badge_title"),
  { kind: "text", key: "docs_online_discount_badge_body docs_online_discount_badge_mode" },
  sub("docs_online_refresh_title"),
  tip("docs_online_refresh_tip"),
  text("docs_online_refresh_body"),
];

const CALLOUTS = {
  note: "docs_callout_note",
  tip: "docs_callout_tip",
  caution: "docs_callout_caution",
};
const STATES = { note: "info", tip: "ok", caution: "warning" } as const;

// A key list joined by a space reads as one paragraph of each key in turn.
const words = (t: Translate, keys: string) =>
  keys
    .split(" ")
    .map((k) => t(k))
    .join(" ");

type ItemBlock = Extract<Block, { kind: "item" }>;
interface Placed<B extends Block> {
  readonly block: B;
  readonly id: string;
}
/** A line drawn on its own, or a run of items drawn as one list. */
type Piece = Placed<Exclude<Block, ItemBlock>> | Placed<ItemBlock>[];

// An item joins the run of items before it; any other line stands alone.
function add(out: Piece[], block: Block, id: string) {
  const last = out.at(-1);
  if (block.kind !== "item") out.push({ block, id });
  else if (Array.isArray(last)) last.push({ block, id });
  else out.push([{ block, id }]);
}

/** Each line with its target id, the items in a row together. */
function pieces(blocks: readonly Block[], at: string): Piece[] {
  const out: Piece[] = [];
  for (const [n, block] of blocks.entries()) add(out, block, `${at}/${n}`);
  return out;
}

function Terms({ item }: { item: ItemBlock }) {
  const t = useTexts();
  return (
    <>
      {item.term.map((term, n) => (
        <span key={term}>
          {n > 0 ? " / " : null}
          <b>{t(term)}</b>
        </span>
      ))}
      {" — "}
      {t(item.key)}
      {item.note ? <span className="ds-doc-note"> {t(item.note)}</span> : null}
    </>
  );
}

function Items({ items }: { items: readonly Placed<ItemBlock>[] }) {
  const t = useTexts();
  return (
    <ShTextList
      items={items.map(({ block, id }) =>
        block.term.length ? (
          <Target key={id} id={id}>
            <Terms item={block} />
          </Target>
        ) : (
          t(block.key)
        ),
      )}
    />
  );
}

function Steps({ keys }: { keys: readonly string[] }) {
  const t = useTexts();
  return (
    <ShTextList
      items={keys.map((step, n) => (
        <>
          <b>{n + 1}.</b> {t(step)}
        </>
      ))}
    />
  );
}

/** A group the reader opens and closes, and a pick inside it opens. */
function DocGroup(p: { id: string; title: string; initialOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(p.initialOpen ?? true);
  useOpenedBySeek(p.id, open, () => setOpen(true));
  return (
    <Target id={p.id}>
      <ShCollapsible title={p.title} open={open} onToggle={setOpen}>
        {p.children}
      </ShCollapsible>
    </Target>
  );
}

function Drawn({ piece }: { piece: Piece }): ReactNode {
  const t = useTexts();
  if (Array.isArray(piece)) return <Items items={piece} />;
  const { block: b, id } = piece;
  switch (b.kind) {
    case "heading":
    case "subheading":
      return (
        <Target id={id}>
          <ShTextBlock kind={b.kind}>{t(b.key)}</ShTextBlock>
        </Target>
      );
    case "text":
      return <ShTextBlock>{words(t, b.key)}</ShTextBlock>;
    case "steps":
      return <Steps keys={b.keys} />;
    case "group":
      return (
        <DocGroup id={id} title={t(b.key)} initialOpen={b.open}>
          <Blocks blocks={b.items} at={id} />
        </DocGroup>
      );
    default:
      return (
        <ShBanner state={STATES[b.kind]} title={t(CALLOUTS[b.kind])} focusable>
          {t(b.key)}
        </ShBanner>
      );
  }
}

const pieceKey = (piece: Piece) => (Array.isArray(piece) ? piece[0]?.id : piece.id);

function Blocks({ blocks, at }: { blocks: readonly Block[]; at: string }): ReactNode {
  return pieces(blocks, at).map((piece) => <Drawn key={pieceKey(piece)} piece={piece} />);
}

const placed = (item: ReactNode | OverviewItem): OverviewItem =>
  typeof item === "object" && item !== null && !isValidElement(item) && "text" in item
    ? item
    : { text: item as ReactNode };

const lacks = (keys: readonly string[], item: OverviewItem) =>
  item.after !== "start" && !keys.includes(item.after ?? "");

/** A feature group's items: the core's in order, and the edition's after the one each names. */
export function groupItems(
  keys: readonly string[],
  t: Translate,
  extra: readonly (ReactNode | OverviewItem)[],
): ReactNode[] {
  const items = extra.map(placed);
  const after = (key: string) => items.filter((item) => item.after === key).map((i) => i.text);
  const ends = items.filter((item) => lacks(keys, item)).map((item) => item.text);
  return [...after("start"), ...keys.flatMap((key) => [t(key), ...after(key)]), ...ends];
}

const OVERVIEW_TOP = [
  heading("docs_overview_title"),
  text("about_description"),
  text("about_features_title"),
];
const OVERVIEW_END = [
  text("docs_overview_footer_explore"),
  text("docs_overview_footer_support_hint"),
];
const overviewGroup = (n: number) => `doc:overview-group/${n}`;

function Overview() {
  const { facade, places } = useScreen();
  const t = useTexts();
  return (
    <>
      <Blocks blocks={OVERVIEW_TOP} at="doc:overview" />
      {OVERVIEW_GROUPS.map((g, i) => (
        <DocGroup key={g.key} id={overviewGroup(i)} title={t(g.key)} initialOpen={i === 0}>
          <ShTextList
            items={groupItems(g.items, t, places.overviewFeatures?.(facade, g.key) ?? [])}
          />
        </DocGroup>
      ))}
      <Blocks blocks={OVERVIEW_END} at="doc:overview-end" />
    </>
  );
}

function open(screen: Screen, address: string | undefined) {
  const host = screen.facade.ports.hostPage;
  if (address && host?.openAddress) host.openAddress(address);
}

function Donation() {
  const screen = useScreen();
  const t = useTexts();
  const donation = screen.edition.links?.donation;
  if (!donation) return null;
  return (
    <div className="ds-support">
      <ShQrCode value={donation.address} label={donation.label} size={144} />
      <div className="ds-support__side">
        <ShTextBlock>{t("about_kofi_qr_hint")}</ShTextBlock>
        {screen.facade.ports.hostPage?.openAddress ? (
          <ShButtonSet align="start">
            <ShButton onActivate={() => open(screen, donation.address)}>{donation.label}</ShButton>
          </ShButtonSet>
        ) : null}
      </div>
    </div>
  );
}

const SUPPORT_TITLES = [
  ["doc:support/0", "about_support_title"],
  ["doc:support/1", "about_learn_more_title"],
] as const;

function Support() {
  const screen = useScreen();
  const t = useTexts();
  const { links } = screen.edition;
  const opener = !!screen.facade.ports.hostPage?.openAddress;
  const link = (address: string | undefined, label: string) =>
    opener && address ? (
      <ShButton key={label} onActivate={() => open(screen, address)}>
        {label}
      </ShButton>
    ) : null;
  const report = canReport(screen);
  const version = useReading(screen.facade.version);
  return (
    <>
      <Target id={SUPPORT_TITLES[0][0]}>
        <ShTextBlock kind="heading">{t("about_support_title")}</ShTextBlock>
      </Target>
      <ShTextBlock>{t("about_support_description")}</ShTextBlock>
      <Donation />
      <Target id={SUPPORT_TITLES[1][0]}>
        <ShTextBlock kind="heading">{t("about_learn_more_title")}</ShTextBlock>
      </Target>
      <ShTextBlock>{t("about_learn_more_description")}</ShTextBlock>
      <ShButtonSet align="start">
        {link(links?.repository, t("about_learn_more_github"))}
        {report ? (
          <>
            <ShButton onActivate={() => void openReport(screen, "bug")}>
              {t("about_report_bug")}
            </ShButton>
            <ShButton onActivate={() => void openReport(screen, "enhancement")}>
              {t("about_report_enhancement")}
            </ShButton>
            <ShButton onActivate={() => void openReport(screen, "feature")}>
              {t("about_report_feature")}
            </ShButton>
          </>
        ) : null}
        <ShButton onActivate={() => openTour(screen)}>{t("showcase_replay")}</ShButton>
        {link(links?.chat, t("about_discord"))}
        {link(links?.forum, t("about_reddit"))}
        {link(links?.releaseNotes?.(version), t("about_release_notes"))}
      </ShButtonSet>
      <div className="ds-version-line">
        {t("about_version")}: {version}
        {opener && links?.releases ? (
          <>
            {" · "}
            <ShButton variant="ghost" onActivate={() => open(screen, links.releases)}>
              {t("about_other_versions")}
            </ShButton>
          </>
        ) : null}
      </div>
    </>
  );
}

const BLOCK_TABS: readonly (readonly [id: string, label: string, blocks: readonly Block[]])[] = [
  ["howto", "about_howto_title", HOWTO],
  ["shelves", "docs_shelves_title", SHELVES],
  ["smart", "docs_smart_shelves_title", SMART],
  ["filters", "docs_filters_title", FILTERS],
  ["sort", "docs_sort_title", SORTS],
  ["online", "docs_online_title", ONLINE],
];

const ICONS: Readonly<Record<string, ReactNode>> = {
  smart: <SparkleIcon />,
  filters: <FunnelIcon />,
  sort: <SortIcon />,
  online: <OnlineIcon size={14} />,
};

function lineTargets(block: Block, id: string, path: readonly string[]): SearchTarget[] {
  switch (block.kind) {
    case "heading":
    case "subheading":
      return [{ id, label: block.key, path, focus: id }];
    case "item":
      return block.term.map((term, n) => ({ id: `${id}~${n}`, label: term, path, focus: id }));
    case "group":
      return [
        { id, label: block.key, path, focus: id },
        ...blockTargets(block.items, id, [...path, id]),
      ];
    default:
      return [];
  }
}

function blockTargets(
  blocks: readonly Block[],
  at: string,
  path: readonly string[],
): SearchTarget[] {
  return blocks.flatMap((block, n) => lineTargets(block, `${at}/${n}`, path));
}

const tabOnly = (id: string, label: string): SearchTarget => ({
  id: tabTarget(id),
  label,
  path: [],
  focus: tabTarget(id),
});

/** The documentation's tabs, headings, item terms and group titles, in the page's order; a
 *  heading that repeats its tab's title is left to the tab. */
export function docsTargets(): SearchTarget[] {
  const overview = [tabTarget("overview")];
  return [
    tabOnly("overview", "docs_overview_title"),
    ...OVERVIEW_GROUPS.map((g, n) => ({
      id: overviewGroup(n),
      label: g.key,
      path: overview,
      focus: overviewGroup(n),
    })),
    ...BLOCK_TABS.flatMap(([id, label, blocks]) => [
      tabOnly(id, label),
      ...blockTargets(blocks, `doc:${id}`, [tabTarget(id)]).filter(
        (target) => target.label !== label,
      ),
    ]),
    tabOnly("support", "about"),
    ...SUPPORT_TITLES.map(([id, label]) => ({
      id,
      label,
      path: [tabTarget("support")],
      focus: id,
    })),
  ];
}

export function DocsPage() {
  const t = useTexts();
  const search = usePageSearch(t, docsTargets, "search_docs_placeholder");
  const tabs: PageTab[] = [
    { id: "overview", label: t("docs_overview_title"), content: () => <Overview /> },
    ...BLOCK_TABS.map(([id, label, blocks]) => ({
      id,
      label: t(label),
      icon: ICONS[id],
      content: () => <Blocks blocks={blocks} at={`doc:${id}`} />,
    })),
    { id: "support", label: t("about"), icon: <InfoCircleIcon />, content: () => <Support /> },
  ];
  return <PageFrame title={t("about")} current="docs" tabs={tabs} search={search} />;
}
