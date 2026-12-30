// The fields of each condition type: what a row draws under its type list and the options each
// change writes; a plugin's field draws its generated row or its own editor.
import {
  ShButton,
  type ShChoiceOption,
  ShDropdownRow,
  ShFocusable,
  ShScrollArea,
  ShSliderRow,
  ShTextField,
  ShToggleRow,
} from "@shelveslabs/ui";
import {
  Component,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import type { Condition, FieldCondition } from "../../conditions";
import type { PluginChoice } from "../../editor/choices";
import {
  boundsOf,
  COMPAT_LEVELS,
  type ConditionField,
  dayOf,
  MINUTES_A_DAY,
  optionsOf,
  rowType,
  SHORTCUT_KINDS,
  secondsOf,
  splitList,
  STEAM_FEATURES,
  VR_LEVELS,
  windowMinutes,
  windowChoices,
  windowUnit,
  withBounds,
} from "../../editor/conditions";
import { STATUS_GROUPS } from "../../providers/game";
import { hiddenLeftOut, type LibraryFolder, type LibraryList } from "../../ports";
import { InternalDriveIcon, NetworkDriveIcon, SdCardIcon } from "../icons";
import { useScreen } from "../screen";
import type { Translate } from "../texts";
import { GameLanguageFields } from "./game-language";
import { ParameterRows } from "./source-params";

type Doc = Record<string, unknown>;

/** What every row of one editor reads: the texts, the collections, the plugins' types and fields. */
export interface Editing {
  readonly t: Translate;
  readonly language: string;
  readonly onlineFeaturesOn: boolean;
  readonly collections: readonly LibraryList[];
  readonly pluginFilters: readonly PluginChoice[];
  readonly fields: ReadonlyMap<string, ConditionField>;
  knows(type: string): boolean;
  /** Whether a condition reads as it states, the types and fields it names known. */
  reads(condition: Condition): boolean;
}

export const EditingContext = createContext<Editing | undefined>(undefined);

export function useEditing(): Editing {
  const editing = useContext(EditingContext);
  if (!editing) throw new Error("a condition row drawn outside its editor");
  return editing;
}

interface Ctx {
  readonly t: Translate;
  readonly o: Doc;
  /** The row's condition, for a type whose fields read more than its options. */
  readonly condition: Condition;
  patch(options: Doc): void;
}

const Dim = ({ children }: { children: ReactNode }) => (
  <div className="ds-editor-hint">{children}</div>
);

function Choice(p: {
  label: string;
  description?: string;
  options: ShChoiceOption<string>[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <ShDropdownRow
      label={p.label}
      description={p.description}
      menuTitle={p.label}
      options={p.options}
      value={p.value}
      line="none"
      onChange={p.onChange}
    />
  );
}

function Text(p: {
  label: string;
  description?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <ShTextField
      id={id}
      label={p.label}
      description={p.description}
      value={p.value}
      onChange={p.onChange}
    />
  );
}

function Slider(p: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** What the value 0 reads as, for a bound left open. */
  open?: string;
  onChange: (v: number) => void;
}) {
  const unit = p.unit ?? "";
  return (
    <ShSliderRow
      label={p.label}
      value={p.value}
      min={p.min}
      max={p.max}
      step={p.step ?? 1}
      line="none"
      formatValue={(v) => (p.open && v === 0 ? p.open : `${v}${unit}`)}
      onChange={p.onChange}
    />
  );
}

function windowText(t: Translate, minutes: number) {
  const { unit, value } = windowUnit(minutes);
  return t(`filter_window_${unit}`, { value });
}

// The slider moves between the windows on offer, evenly spaced however far apart they are; the
// stored days stay a plain number, a fraction for a window under a day.
function FriendsWindow({ t, o, patch }: Ctx) {
  const minutes = windowMinutes(o.days);
  const choices = windowChoices(minutes);
  const at = (i: number) => choices[i] ?? minutes;
  return (
    <>
      <ShSliderRow
        label={t("filter_friends_played_recently_within")}
        value={choices.indexOf(minutes)}
        min={0}
        max={choices.length - 1}
        step={1}
        line="none"
        formatValue={(i) => windowText(t, at(i))}
        onChange={(i) => patch({ days: at(i) / MINUTES_A_DAY })}
      />
      <Dim>{t("filter_friends_played_recently_info")}</Dim>
    </>
  );
}

/** A switch per key, the picked ones written as a list. */
function Switches(p: {
  keys: readonly string[];
  picked: readonly string[];
  label: (key: string) => string;
  onChange: (next: string[]) => void;
}) {
  const set = new Set(p.picked);
  return (
    <>
      {p.keys.map((key) => (
        <ShToggleRow
          key={key}
          label={p.label(key)}
          checked={set.has(key)}
          line="none"
          onChange={(on) => {
            const next = new Set(set);
            if (on) next.add(key);
            else next.delete(key);
            p.onChange([...next]);
          }}
        />
      ))}
    </>
  );
}

const listOf = (v: unknown, fallback: string[] = []): string[] =>
  Array.isArray(v) ? (v as unknown[]).map(String) : fallback;
const textList = (v: unknown) => (Array.isArray(v) ? v.join(", ") : "");

function matchMode({ t, o, patch }: Ctx) {
  return (
    <Choice
      label={t("filter_match_label")}
      options={[
        { value: "any", label: t("filter_group_mode_or") },
        { value: "all", label: t("filter_group_mode_and") },
      ]}
      value={String(o.mode ?? "any")}
      onChange={(mode) => patch({ mode })}
    />
  );
}

function dates({ t, o, patch }: Ctx) {
  const op = String(o.op ?? "after");
  return (
    <>
      <Choice
        label={t("filter_compare")}
        options={[
          { value: "after", label: t("filter_date_after") },
          { value: "before", label: t("filter_date_before") },
          { value: "unknown", label: t("filter_date_unknown") },
        ]}
        value={op}
        onChange={(next) => patch({ op: next })}
      />
      {op !== "unknown" ? (
        <Text
          label={t("filter_release_date_label")}
          description={t("filter_release_date_hint")}
          value={dayOf(o.ts)}
          onChange={(raw) => patch({ ts: secondsOf(raw) })}
        />
      ) : null}
    </>
  );
}

function bounds(
  { t, o, patch }: Ctx,
  keys: [string, string],
  range: { min: number; max: number; step?: number; unit?: string },
) {
  const [low, high] = keys;
  const min = Number(o[low] ?? 0);
  const max = Number(o[high] ?? 0);
  return (
    <>
      <Slider
        label={t("filter_playtime_min")}
        value={min}
        {...range}
        onChange={(v) => patch({ [low]: v > 0 ? v : undefined })}
      />
      <Slider
        label={t("filter_playtime_max")}
        value={max}
        {...range}
        open={t("filter_playtime_any")}
        onChange={(v) => patch({ [high]: v > 0 ? v : undefined })}
      />
    </>
  );
}

function compatibility({ t, o, patch }: Ctx) {
  return (
    <Switches
      keys={COMPAT_LEVELS}
      picked={listOf(o.levels)}
      label={(k) => t(`compat_${k}`)}
      onChange={(levels) => patch({ levels })}
    />
  );
}

const parsePrice = (raw: string) => {
  const n = Number(String(raw).replace(",", ".").trim());
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

const toGb = (mb: unknown) => (typeof mb === "number" && mb > 0 ? Math.round(mb / 1024) : 0);

const FIELDS: Readonly<Record<string, (c: Ctx) => ReactNode>> = {
  remotePlayLocation: ({ t, o, patch }) => (
    <Choice
      label={t("filter_type_remote_play")}
      description={t("filter_remote_play_hint")}
      options={[
        { value: "local", label: t("filter_remote_play_local") },
        { value: "local-only", label: t("filter_remote_play_local_only") },
        { value: "remote", label: t("filter_remote_play_remote") },
        { value: "remote-only", label: t("filter_remote_play_remote_only") },
        { value: "both", label: t("filter_remote_play_both") },
      ]}
      value={String(o.mode ?? "remote-only")}
      onChange={(mode) => patch({ mode })}
    />
  ),
  libraryLocation: ({ t, o, patch }) => (
    <>
      <Dim>{t("filter_library_location_hint")}</Dim>
      <FolderPicker picked={listOf(o.libraryIds)} onChange={(ids) => patch({ libraryIds: ids })} />
    </>
  ),
  hidden: ({ t, o, patch }) => (
    <>
      <Choice
        label={t("filter_type_hidden")}
        options={[
          { value: "any", label: t("filter_hidden_any") },
          { value: "only", label: t("filter_hidden_only") },
          { value: "exclude", label: t("filter_hidden_exclude") },
        ]}
        value={String(o.mode ?? "exclude")}
        onChange={(mode) => patch({ mode })}
      />
      <HiddenLeftOut />
    </>
  ),
  collection: (c) => <CollectionPicker {...c} />,
  deckCompatibility: compatibility,
  deviceCompatibility: compatibility,
  steamosCompatibility: compatibility,
  machineCompatibility: compatibility,
  frameCompatibility: compatibility,
  vrSupport: ({ t, o, patch }) => (
    <Switches
      keys={VR_LEVELS}
      picked={listOf(o.levels)}
      label={(k) => t(`vr_${k}`)}
      onChange={(levels) => patch({ levels })}
    />
  ),
  shortcutType: ({ t, o, patch }) => (
    <Switches
      keys={SHORTCUT_KINDS}
      picked={listOf(o.kinds, ["game"])}
      label={(k) => t(`shortcut_kind_${k}`)}
      onChange={(kinds) => patch({ kinds })}
    />
  ),
  appStatus: ({ t, o, patch }) => (
    <Switches
      keys={Object.keys(STATUS_GROUPS)}
      picked={listOf(o.groups, ["downloading", "queued"])}
      label={(g) => t(`app_status_${g}`)}
      onChange={(groups) => patch({ groups })}
    />
  ),
  playedWithinDays: ({ t, o, patch }) => (
    <Slider
      label={t("filter_days")}
      value={Number(o.days ?? 30)}
      min={1}
      max={365}
      unit="d"
      onChange={(days) => patch({ days })}
    />
  ),
  neglected: ({ t, o, patch }) => (
    <Slider
      label={t("filter_neglected_days")}
      value={Number(o.days ?? 30)}
      min={1}
      max={365}
      unit="d"
      onChange={(days) => patch({ days })}
    />
  ),
  recentlyActive: ({ t, o, patch }) => (
    <Slider
      label={t("filter_recent_min_minutes")}
      value={Number(o.minMinutes ?? 1)}
      min={1}
      max={300}
      unit="min"
      onChange={(minMinutes) => patch({ minMinutes })}
    />
  ),
  playtimeRange: (c) =>
    bounds(c, ["minHours", "maxHours"], { min: 0, max: 500, step: 5, unit: "h" }),
  nameIncludes: ({ t, o, patch }) => (
    <Text
      label={t("filter_type_name_includes")}
      value={String(o.text ?? "")}
      onChange={(text) => patch({ text })}
    />
  ),
  nameRegex: ({ t, o, patch }) => (
    <Text
      label={t("filter_type_name_regex")}
      value={String(o.pattern ?? "")}
      onChange={(pattern) => patch({ pattern })}
    />
  ),
  appIdList: ({ t, o, patch }) => (
    <Text
      label={t("filter_type_app_id_list")}
      description={t("filter_app_id_list_hint")}
      value={textList(o.appIds)}
      onChange={(raw) =>
        patch({
          appIds: raw
            .split(",")
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isFinite(n) && n > 0),
        })
      }
    />
  ),
  developer: ({ o, patch }) => (
    <DeveloperPicker
      picked={listOf(o.developers)}
      onChange={(developers) => patch({ developers })}
    />
  ),
  publisher: ({ o, patch }) => (
    <PublisherPicker
      picked={listOf(o.publishers)}
      onChange={(publishers) => patch({ publishers })}
    />
  ),
  friendsPlayingNow: ({ t }) => <Dim>{t("filter_friends_playing_now_info")}</Dim>,
  friendsPlayedRecently: (c) => <FriendsWindow {...c} />,
  priceRange: (c) => <PriceRange {...c} />,
  discount: ({ t, o, patch }) => {
    const low = Number(o.minDiscount ?? 10);
    const high = Number(o.maxDiscount ?? 100);
    return (
      <>
        <Slider
          label={t("filter_discount_min")}
          value={low}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={(v) => patch({ minDiscount: v, maxDiscount: Math.max(v, high) })}
        />
        <Slider
          label={t("filter_discount_max")}
          value={high}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={(v) => patch({ maxDiscount: v, minDiscount: Math.min(v, low) })}
        />
      </>
    );
  },
  reviewScore: ({ t, o, patch }) => (
    <>
      <Choice
        label={t("filter_review_source")}
        options={[
          { value: "metacritic", label: t("filter_review_source_metacritic") },
          { value: "steam", label: t("filter_review_source_steam") },
        ]}
        value={String(o.source ?? "metacritic")}
        onChange={(source) => patch({ source })}
      />
      <Choice
        label={t("filter_compare")}
        options={[
          { value: ">=", label: t("filter_op_gte") },
          { value: "<=", label: t("filter_op_lte") },
        ]}
        value={String(o.op ?? ">=")}
        onChange={(op) => patch({ op })}
      />
      <Slider
        label={t("filter_review_value")}
        value={Number(o.value ?? 75)}
        min={0}
        max={100}
        step={5}
        onChange={(value) => patch({ value })}
      />
    </>
  ),
  releaseDate: dates,
  purchaseDate: dates,
  genres: ({ t, o, patch }) => (
    <Text
      label={t("filter_type_genres")}
      description={t("filter_comma_hint")}
      value={textList(o.genres)}
      onChange={(raw) => patch({ genres: splitList(raw) })}
    />
  ),
  categories: ({ t, o, patch }) => (
    <Text
      label={t("filter_type_categories")}
      description={t("filter_comma_hint")}
      value={textList(o.categories)}
      onChange={(raw) => patch({ categories: splitList(raw) })}
    />
  ),
  franchise: ({ t, o, patch }) => (
    <Text
      label={t("filter_type_franchise")}
      value={String(o.franchise ?? "")}
      onChange={(franchise) => patch({ franchise })}
    />
  ),
  multiplayerType: ({ t, o, patch }) => (
    <Choice
      label={t("filter_type_multiplayer_type")}
      options={[
        "any",
        "single",
        "multi",
        "coop",
        "online",
        "local",
        "local_coop",
        "local_versus",
      ].map((kind) => ({ value: kind, label: t(`filter_mp_${kind}`) }))}
      value={String(o.kind ?? "any")}
      onChange={(kind) => patch({ kind })}
    />
  ),
  playedOnce: ({ t, o, patch }) => (
    <Slider
      label={t("filter_played_once_max")}
      value={Number(o.maxMinutes ?? 60)}
      min={1}
      max={300}
      unit="min"
      onChange={(maxMinutes) => patch({ maxMinutes })}
    />
  ),
  installedSizeRange: ({ t, o, patch }) => (
    <>
      <Slider
        label={t("filter_min")}
        value={toGb(o.minMB)}
        min={0}
        max={500}
        step={5}
        unit="GB"
        onChange={(v) => patch({ minMB: v > 0 ? v * 1024 : 0 })}
      />
      <Slider
        label={t("filter_max")}
        value={toGb(o.maxMB)}
        min={0}
        max={500}
        step={5}
        unit="GB"
        open={t("filter_playtime_any")}
        onChange={(v) => patch({ maxMB: v > 0 ? v * 1024 : undefined })}
      />
    </>
  ),
  customTags: ({ t, o, patch }) => (
    <Text
      label={t("filter_type_custom_tags")}
      description={t("filter_comma_hint")}
      value={textList(o.tags)}
      onChange={(raw) => patch({ tags: splitList(raw) })}
    />
  ),
  parserCategories: ({ t, o, patch }) => (
    <Text
      label={t("filter_type_parser_categories")}
      description={t("filter_comma_hint")}
      value={textList(o.tags)}
      onChange={(raw) => patch({ tags: splitList(raw) })}
    />
  ),
  storeTag: (c) => (
    <>
      <Text
        label={c.t("filter_type_store_tag")}
        description={c.t("filter_tags_hint")}
        value={textList(c.o.tags)}
        onChange={(raw) => c.patch({ tags: splitList(raw) })}
      />
      {matchMode(c)}
    </>
  ),
  storeCategory: (c) => (
    <>
      <FeatureSwitches
        picked={listOf(c.o.ids)}
        onChange={(ids) => c.patch({ ids: ids.map(Number) })}
      />
      {matchMode(c)}
    </>
  ),
  friends: ({ t, o, patch }) => (
    <>
      <Slider
        label={t("filter_min")}
        value={Number(o.min ?? 1)}
        min={1}
        max={20}
        onChange={(min) => patch({ min })}
      />
      <Dim>{t("filter_friends_info")}</Dim>
    </>
  ),
  achievements: ({ t, o, patch }) => {
    const min = Number(o.min ?? 1);
    const max = typeof o.max === "number" && o.max > 0 ? o.max : 0;
    return (
      <>
        <Slider
          label={t("filter_min")}
          value={min}
          min={0}
          max={200}
          onChange={(v) => patch({ min: v, max: max > 0 ? max : undefined })}
        />
        <Slider
          label={t("filter_max")}
          value={max}
          min={0}
          max={200}
          open={t("filter_playtime_any")}
          onChange={(v) => patch({ min, max: v > 0 ? v : undefined })}
        />
        <Dim>{t("filter_achievements_info")}</Dim>
      </>
    );
  },
  achievementPercentRange: ({ t, o, patch }) => (
    <>
      <Slider
        label={t("filter_min")}
        value={Number(o.min ?? 0)}
        min={0}
        max={100}
        step={5}
        unit="%"
        onChange={(min) => patch({ min })}
      />
      <Slider
        label={t("filter_max")}
        value={Number(o.max ?? 100)}
        min={0}
        max={100}
        step={5}
        unit="%"
        onChange={(max) => patch({ max })}
      />
    </>
  ),
  familySharing: ({ t }) => <Dim>{t("filter_family_sharing_info")}</Dim>,
  gameLanguage: (c) => <GameLanguage {...c} />,
};

function GameLanguage(c: Ctx) {
  const { language, onlineFeaturesOn } = useEditing();
  return <GameLanguageFields {...c} language={language} onlineFeaturesOn={onlineFeaturesOn} />;
}

/** The fields under a row's type list: the official type's, a plugin field's row, the options a
 *  plugin's type declares, or none. */
export function ConditionFields(p: { condition: Condition; onChange: (next: Condition) => void }) {
  const { t, pluginFilters } = useEditing();
  const type = rowType(p.condition);
  if (type.kind === "field")
    return <FieldRow condition={p.condition as FieldCondition} onChange={p.onChange} />;
  if (type.kind !== "type") return null;
  const o = optionsOf(p.condition);
  const patch = (options: Doc) =>
    p.onChange({ ...p.condition, options: { ...o, ...options } } as Condition);
  const draw = FIELDS[type.id];
  if (draw) return <>{draw({ t, o, patch, condition: p.condition })}</>;
  const declared = pluginFilters.find((f) => f.id === type.id)?.options ?? [];
  return (
    <ParameterRows
      id={type.id}
      parameters={declared}
      stored={o}
      line="none"
      onChange={(name, value) => patch({ [name]: value })}
    />
  );
}

function CollectionPicker({ t, o, patch }: Ctx) {
  const { collections } = useEditing();
  const current = String(o.collectionId ?? "");
  const options = collections.map((c) => ({ value: String(c.id), label: c.name }));
  const placeholder = { value: "", label: t("select_placeholder") };
  const has = current !== "" && options.some((x) => x.value === current);
  return (
    <Choice
      label={t("filter_collection_label")}
      options={
        options.length === 0
          ? [placeholder]
          : current === "" || has
            ? options
            : [placeholder, ...options]
      }
      value={has ? current : ""}
      onChange={(collectionId) => patch({ collectionId })}
    />
  );
}

function PriceRange({ t, o, patch }: Ctx) {
  const low = useId();
  const high = useId();
  return (
    <>
      <ShTextField
        id={low}
        label={t("filter_price_min")}
        value={o.minPrice != null ? String(o.minPrice) : ""}
        onChange={(v) => patch({ minPrice: parsePrice(v) })}
      />
      <ShTextField
        id={high}
        label={t("filter_price_max")}
        description={t("filter_price_hint")}
        value={o.maxPrice != null ? String(o.maxPrice) : ""}
        onChange={(v) => patch({ maxPrice: parsePrice(v) })}
      />
    </>
  );
}

/** The library's names of one kind, sorted; undefined while the library loads. */
function useLibraryNames(pick: "developers" | "publishers"): string[] | undefined {
  const { facade } = useScreen();
  const library = facade.ports.library;
  const loaded = useSyncExternalStore(
    (listener) => library?.subscribe(() => listener()) ?? (() => {}),
    () => library?.loaded ?? true,
  );
  if (!library) return [];
  if (!loaded) return undefined;
  const names = new Set<string>();
  for (const app of library.apps()) for (const name of app[pick] ?? []) if (name) names.add(name);
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** A grid of checks, two to a line. */
function PickGrid(p: {
  items: readonly { id: string; label: string; icon?: ReactNode; note?: string }[];
  picked: readonly string[];
  onChange: (next: string[]) => void;
  column?: boolean;
}) {
  const set = new Set(p.picked);
  return (
    <ShFocusable flow="vertical" className={p.column ? "ds-pick-list" : "ds-pick-grid"}>
      {p.items.map((item) => {
        const on = set.has(item.id);
        const toggle = () => {
          const next = new Set(set);
          if (on) next.delete(item.id);
          else next.add(item.id);
          p.onChange([...next]);
        };
        return (
          <ShButton key={item.id} align={p.column ? "start" : undefined} onActivate={toggle}>
            <span className={on ? "ds-pick-mark ds-pick-mark--on" : "ds-pick-mark"}>
              {on ? "✓" : "·"}
            </span>
            {item.icon}
            <span className="ds-pick-label">{item.label}</span>
            {item.note ? <span className="ds-pick-note">{item.note}</span> : null}
          </ShButton>
        );
      })}
    </ShFocusable>
  );
}

function DeveloperPicker(p: { picked: readonly string[]; onChange: (next: string[]) => void }) {
  const { t } = useEditing();
  const names = useLibraryNames("developers");
  if (!names) return <Dim>{t("filter_developer_loading")}</Dim>;
  if (names.length === 0) return <Dim>{t("filter_developer_empty")}</Dim>;
  return (
    <ShScrollArea maxHeight={260}>
      <PickGrid
        items={names.map((n) => ({ id: n, label: n }))}
        picked={p.picked}
        onChange={p.onChange}
      />
    </ShScrollArea>
  );
}

function PublisherPicker(p: { picked: readonly string[]; onChange: (next: string[]) => void }) {
  const { t } = useEditing();
  const names = useLibraryNames("publishers");
  if (!names) return <Dim>{t("filter_publisher_loading")}</Dim>;
  if (names.length === 0) return <Dim>{t("filter_publisher_empty")}</Dim>;
  return <Switches keys={names} picked={p.picked} label={(n) => n} onChange={p.onChange} />;
}

const FOLDER_ICONS = {
  internal: InternalDriveIcon,
  external: SdCardIcon,
  network: NetworkDriveIcon,
} as const;

/** Says so where the place does not tell the hidden apps: the filter is kept and finds none. */
function HiddenLeftOut() {
  const { facade } = useScreen();
  const { t } = useEditing();
  return hiddenLeftOut(facade.ports.library) ? <Dim>{t("filter_hidden_unavailable")}</Dim> : null;
}

function FolderPicker(p: { picked: readonly string[]; onChange: (next: string[]) => void }) {
  const { facade } = useScreen();
  const { t } = useEditing();
  const list = facade.ports.library?.folders;
  const [folders, setFolders] = useState<readonly LibraryFolder[] | undefined>(
    list ? undefined : [],
  );
  useEffect(() => {
    if (!list) return;
    let alive = true;
    void list().then(
      (found) => {
        if (alive) setFolders(found);
      },
      () => {
        if (alive) setFolders([]);
      },
    );
    return () => {
      alive = false;
    };
  }, [list]);
  if (!folders) return <Dim>{t("filter_library_location_loading")}</Dim>;
  if (folders.length === 0) return <Dim>{t("filter_library_location_empty")}</Dim>;
  return (
    <PickGrid
      column
      items={folders.map((f) => {
        const Icon = FOLDER_ICONS[f.kind];
        return {
          id: f.id,
          label: f.name,
          icon: <Icon size={18} />,
          note: f.mounted ? undefined : t("filter_library_location_unmounted"),
        };
      })}
      picked={p.picked}
      onChange={p.onChange}
    />
  );
}

function FeatureSwitches(p: { picked: readonly string[]; onChange: (next: string[]) => void }) {
  const { facade } = useScreen();
  const names = facade.ports.library?.featureNames?.() ?? {};
  return (
    <Switches
      keys={STEAM_FEATURES}
      picked={p.picked}
      label={(id) => names[id] ?? id}
      onChange={p.onChange}
    />
  );
}

/** A plugin's own editor, in a boundary of its own: a failure leaves the rest of the row working. */
class OwnEditorBoundary extends Component<
  { children?: ReactNode; onError: (error: unknown) => void },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function OwnEditor(p: {
  field: ConditionField;
  condition: FieldCondition;
  onChange: (next: Condition) => void;
}) {
  const drawn = p.field.editor?.({ condition: p.condition, onChange: p.onChange });
  return <>{drawn as ReactNode}</>;
}

function FieldRow(p: { condition: FieldCondition; onChange: (next: Condition) => void }) {
  const { facade } = useScreen();
  const { fields } = useEditing();
  const field = fields.get(p.condition.field);
  if (!field) return null;
  if (field.editor)
    return (
      <OwnEditorBoundary
        onError={(error) =>
          facade.logger.warn("a plugin's condition editor failed", {
            field: field.id,
            error: String(error),
          })
        }
      >
        <OwnEditor field={field} condition={p.condition} onChange={p.onChange} />
      </OwnEditorBoundary>
    );
  return <GeneratedRow field={field} condition={p.condition} onChange={p.onChange} />;
}

const NUMBER_TYPES = new Set(["number", "percentage", "duration"]);

/** The row a field's type generates. */
function GeneratedRow(p: {
  field: ConditionField;
  condition: FieldCondition;
  onChange: (next: Condition) => void;
}) {
  const { t } = useEditing();
  const { field, condition } = p;
  const set = (value: unknown, operator = condition.operator) =>
    p.onChange({ ...condition, operator, value });
  if (field.type === "boolean")
    return (
      <ShToggleRow
        label={field.name}
        checked={condition.value !== false}
        line="none"
        onChange={(on) => set(on, "equals")}
      />
    );
  if (NUMBER_TYPES.has(field.type))
    return <NumberBounds field={field} condition={condition} onChange={p.onChange} />;
  if (field.type === "enum" || (field.type === "set" && field.values))
    return (
      <Switches
        keys={field.values ?? []}
        picked={listOf(condition.value)}
        label={(v) => v}
        onChange={(values) => set(values, field.type === "enum" ? "isAnyOf" : "hasAnyOf")}
      />
    );
  if (field.type === "set")
    return (
      <Text
        label={field.name}
        description={t("filter_comma_hint")}
        value={textList(condition.value)}
        onChange={(raw) => set(splitList(raw), "hasAnyOf")}
      />
    );
  if (field.type === "date" || field.type === "datetime") {
    const op =
      condition.operator === "isUnknown"
        ? "unknown"
        : condition.operator === "before"
          ? "before"
          : "after";
    return (
      <>
        <Choice
          label={t("filter_compare")}
          options={[
            { value: "after", label: t("filter_date_after") },
            { value: "before", label: t("filter_date_before") },
            { value: "unknown", label: t("filter_date_unknown") },
          ]}
          value={op}
          onChange={(next) => {
            if (next === "unknown") {
              const { value: _v, ...rest } = condition;
              p.onChange({ ...rest, operator: "isUnknown" });
            } else set(condition.value, next);
          }}
        />
        {op !== "unknown" ? (
          <Text
            label={t("filter_release_date_label")}
            description={t("filter_release_date_hint")}
            value={typeof condition.value === "string" ? condition.value : ""}
            onChange={(day) => set(day.trim())}
          />
        ) : null}
      </>
    );
  }
  return (
    <Text
      label={field.name}
      value={typeof condition.value === "string" ? condition.value : ""}
      onChange={(text) => set(text, "contains")}
    />
  );
}

const readNumber = (raw: string) => {
  const text = raw.replace(",", ".").trim();
  if (!text) return undefined;
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
};

function NumberBounds(p: {
  field: ConditionField;
  condition: FieldCondition;
  onChange: (next: Condition) => void;
}) {
  const { t } = useEditing();
  const low = useId();
  const high = useId();
  const { min, max } = boundsOf(p.condition);
  const unit = p.field.unit ? ` (${p.field.unit})` : "";
  return (
    <>
      <ShTextField
        id={low}
        label={`${t("filter_min")}${unit}`}
        value={min === undefined ? "" : String(min)}
        onChange={(raw) => p.onChange(withBounds(p.condition, readNumber(raw), max))}
      />
      <ShTextField
        id={high}
        label={`${t("filter_max")}${unit}`}
        value={max === undefined ? "" : String(max)}
        onChange={(raw) => p.onChange(withBounds(p.condition, min, readNumber(raw)))}
      />
    </>
  );
}
