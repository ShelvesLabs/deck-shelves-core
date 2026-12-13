// The Developer tab: the Home's debug overlay and its options, what the core measures of its cost,
// a simulated device, the inspector of one shelf, and the log.
import {
  ShButton,
  ShButtonSet,
  ShFocusable,
  ShDropdownRow,
  ShIcon,
  ShKeyValue,
  ShLogLine,
  type ShLogLevel,
  ShRow,
  ShToggleRow,
} from "@shelveslabs/ui";
import { ShBarList, ShMeter } from "@shelveslabs/ui/charts";
import { useState } from "react";
import type { Condition } from "../../conditions";
import { DASH } from "../../diagnostics/system";
import { asList } from "../../editor/conditions";
import { copyText } from "../clipboard";
import {
  CopyIcon,
  DocsIcon,
  FunnelIcon,
  GamepadIcon,
  GaugeIcon,
  PlayIcon,
  RefreshIcon,
  SparkleIcon,
  TrashIcon,
} from "../icons";
import { openAlertsPreview } from "../alerts/preview";
import { openRewind } from "../rewind/entries";
import { useReading, useScreen, useTexts } from "../screen";
import { toast } from "../toast";
import { PageSection, PREVIEW, PrefToggle, useDoc } from "./page";

type Doc = Record<string, unknown>;

const CORNERS = ["tl", "tr", "bl", "br"] as const;

function OverlayOptions() {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = useDoc() ?? {};
  const corner = CORNERS.includes(doc.debugOverlayCorner as (typeof CORNERS)[number])
    ? (doc.debugOverlayCorner as string)
    : "br";
  return (
    <>
      <ShDropdownRow
        indent={1}
        label={t("dev_overlay_corner")}
        menuTitle={t("dev_overlay_corner")}
        options={CORNERS.map((c) => ({ value: c, label: t(`dev_overlay_corner_${c}`) }))}
        value={corner}
        onChange={(value) => void facade.preferences.set("debugOverlayCorner", value)}
      />
      <PrefToggle field="debugOverlayVertical" label={t("dev_overlay_vertical")} absent />
      <PrefToggle field="debugOverlayFps" label={t("dev_overlay_show_fps")} absent />
      <PrefToggle field="debugOverlayStats" label={t("dev_overlay_show_stats")} absent />
      <PrefToggle field="debugOverlayPerShelf" label={t("dev_overlay_show_pershelf")} absent />
      <PrefToggle field="debugOverlayFocus" label={t("dev_overlay_show_focus")} />
      <PrefToggle field="debugOverlayOutlines" label={t("dev_overlay_outlines")} />
      <PrefToggle field="debugOverlayTransparent" label={t("dev_overlay_transparent")} />
    </>
  );
}

const ms = (v: number | undefined) => (v === undefined ? DASH : `${v.toFixed(0)} ms`);

function Performance() {
  const { facade } = useScreen();
  const t = useTexts();
  const read = () => ({
    m: facade.measures.snapshot(),
    reuses: facade.recipeReuses(),
    stopped: facade.stoppedShelves().length,
  });
  const [shown, setShown] = useState(read);
  const { m, reuses, stopped } = shown;
  const reads = reuses.hits + reuses.misses;
  const bar = (id: string, label: string, value: number) => ({
    id,
    label,
    value,
    valueText: String(value),
  });
  return (
    <PageSection
      id="adv-performance"
      title={t("perf_title")}
      icon={<GaugeIcon size={14} />}
      after={
        <ShButton
          shape="square"
          ariaLabel={t("diag_refresh")}
          icon={<RefreshIcon size={12} />}
          onActivate={() => setShown(read())}
        />
      }
    >
      <div className="ds-page-hint">{t("perf_desc")}</div>
      <ShKeyValue
        items={[
          { key: "start", label: t("perf_boot_critical"), value: ms(m.startMs) },
          { key: "mount", label: t("perf_mount"), value: ms(m.mountMs) },
          { key: "cards", label: t("perf_mount_cards"), value: String(m.mountCards) },
          { key: "fetches", label: t("perf_mount_fetches"), value: String(m.mountShelves) },
          { key: "retries", label: t("perf_remount_tries"), value: String(m.remounts) },
          { key: "stopped", label: t("perf_stopped_shelves"), value: String(stopped) },
        ]}
      />
      <ShBarList
        label={t("perf_active_title")}
        items={[bar("subscriptions", t("perf_active_subscriptions"), m.subscriptions)]}
      />
      <ShBarList
        label={t("perf_activity_title")}
        items={[
          bar("reconciles", t("perf_reconciles_min"), m.resolutionsPerMinute),
          bar("renders", t("perf_renders_min"), m.rendersPerMinute),
        ]}
      />
      {reads >= 10 ? (
        <ShMeter
          title={t("perf_cache_hit_rate")}
          label={t("perf_cache_hit_rate")}
          segments={[
            {
              id: "hits",
              label: t("perf_cache_hits_legend"),
              value: reuses.hits,
              valueText: String(reuses.hits),
              tone: "ok",
            },
            {
              id: "misses",
              label: t("perf_cache_misses_legend"),
              value: reuses.misses,
              valueText: String(reuses.misses),
              tone: "neutral",
            },
          ]}
        />
      ) : null}
    </PageSection>
  );
}

const KINDS = ["real", "deck", "machine", "frame", "desktop", "handheld-arm", "unknown"] as const;

function DeviceSimulation() {
  const { facade } = useScreen();
  const t = useTexts();
  const [now, setNow] = useState(() => facade.simulation.current());
  const set = (next: Doc) => {
    facade.simulation.set(next);
    setNow(facade.simulation.current());
  };
  const kind = typeof now.kind === "string" ? now.kind : "real";
  const { kind: _k, ...withoutKind } = now;
  const { inputMode: _i, ...withoutMode } = now;
  return (
    <PageSection id="dev-device-sim" title={t("dev_sim_title")} icon={<GamepadIcon size={14} />}>
      <ShDropdownRow
        label={t("dev_sim_device")}
        menuTitle={t("dev_sim_device")}
        options={KINDS.map((k) => ({
          value: k,
          label: k === "real" ? t("dev_sim_device_real") : t(`device_kind_${k.replace("-", "_")}`),
        }))}
        value={kind}
        onChange={(value) => set(value === "real" ? withoutKind : { ...now, kind: value })}
      />
      <ShToggleRow
        label={t("dev_sim_pointer")}
        description={t("dev_sim_pointer_desc")}
        checked={now.inputMode === "pointer"}
        onChange={(on) => set(on ? { ...now, inputMode: "pointer" } : withoutMode)}
      />
    </PageSection>
  );
}

interface Inspection {
  readonly total: number;
  readonly final: number;
  readonly sort: string;
  readonly steps: readonly {
    readonly type: string;
    readonly negated: boolean;
    readonly count?: number;
  }[];
}

const MANY = 100_000;

function treeOf(shelf: Doc): Condition | undefined {
  const source = (shelf.source ?? {}) as Doc;
  if (source.type === "filter")
    return (source.filter as Doc | undefined)?.condition as Condition | undefined;
  return source.childFilter as Condition | undefined;
}

function typeOf(c: Condition): string {
  const doc = c as unknown as Doc;
  if (typeof doc.filter === "string") return doc.filter;
  if (typeof doc.field === "string") return doc.field;
  return "group";
}

function Inspector() {
  const { facade } = useScreen();
  const t = useTexts();
  const doc = useDoc() ?? {};
  const shelves = (Array.isArray(doc.shelves) ? doc.shelves : []) as Doc[];
  const [picked, setPicked] = useState<string | undefined>(
    () => shelves[0]?.id as string | undefined,
  );
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Inspection>();
  const run = async () => {
    const shelf = shelves.find((s) => s.id === picked);
    if (!shelf || running) return;
    setRunning(true);
    setResult(undefined);
    try {
      const whole = await facade.preview(shelf);
      const tree = treeOf(shelf);
      const steps = await Promise.all(
        (tree ? asList(tree).conditions : []).map(async (c) => {
          const alone = {
            ...shelf,
            source: { type: "filter", filter: { condition: c } },
            limit: MANY,
          };
          const found = await facade.preview(alone).catch(() => undefined);
          return {
            type: typeOf(c),
            negated: c.negate === true,
            count: found?.total ?? found?.ids.length,
          };
        }),
      );
      const sort = Array.isArray(shelf.sort)
        ? shelf.sort.join(" → ")
        : String(shelf.sort ?? "default");
      setResult({ total: whole.total ?? whole.ids.length, final: whole.ids.length, sort, steps });
    } finally {
      setRunning(false);
    }
  };
  return (
    <PageSection id="adv-resolver" title={t("resolver_title")} icon={<FunnelIcon size={14} />}>
      <div className="ds-page-hint">{t("resolver_desc")}</div>
      {shelves.length === 0 ? (
        <div className="ds-page-empty">{t("resolver_no_shelves")}</div>
      ) : (
        <>
          <ShDropdownRow
            label={t("resolver_title")}
            menuTitle={t("resolver_title")}
            options={shelves.map((s) => ({ value: String(s.id), label: String(s.title ?? s.id) }))}
            value={picked ?? ""}
            onChange={setPicked}
          />
          <ShButtonSet align="start">
            <ShButton
              icon={<PlayIcon size={12} />}
              disabled={running}
              onActivate={() => void run()}
            >
              {running ? t("resolver_running") : t("resolver_run")}
            </ShButton>
          </ShButtonSet>
          {result ? (
            <ShKeyValue
              items={[
                { key: "total", label: t("resolver_total"), value: String(result.total) },
                { key: "final", label: t("resolver_final"), value: String(result.final) },
                { key: "sort", label: t("resolver_sort"), value: result.sort },
                ...result.steps.map((s, i) => ({
                  key: `step-${i}`,
                  label: s.negated ? `${s.type} (${t("resolver_negated")})` : s.type,
                  value: s.count === undefined ? DASH : String(s.count),
                  note: i === 0 ? t("resolver_filters") : undefined,
                })),
              ]}
            />
          ) : null}
        </>
      )}
    </PageSection>
  );
}

const LEVELS: Readonly<Record<string, ShLogLevel>> = {
  debug: "debug",
  info: "info",
  warn: "warning",
  error: "error",
};

const time = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour12: false });

function Log() {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const entries = useReading(facade.log);
  const copy = () => {
    if (!entries.length) return;
    const text = [...entries]
      .reverse()
      .map(
        (e) =>
          `${time(e.time)} ${e.level.toUpperCase()} ${e.message}${e.context ? ` | ${e.context}` : ""}`,
      )
      .join("\n");
    void copyText(text).then((done) => {
      if (done) toast(screen, "copy", t("settings_advanced_logs_copied"));
    });
  };
  return (
    <PageSection
      id="dev-logs"
      title={t("settings_advanced_logs_title")}
      count={entries.length}
      icon={<DocsIcon size={14} />}
      after={
        <ShFocusable className="ds-row-buttons" flow="horizontal">
          <ShButton
            shape="square"
            ariaLabel={t("settings_advanced_logs_copy")}
            disabled={!entries.length}
            icon={<CopyIcon size={12} />}
            onActivate={copy}
          />
          <ShButton
            shape="square"
            ariaLabel={t("settings_advanced_logs_clear")}
            disabled={!entries.length}
            icon={<TrashIcon size={12} />}
            onActivate={() => facade.log.clear()}
          />
        </ShFocusable>
      }
    >
      <PrefToggle
        field="verboseLoggingEnabled"
        label={t("settings_advanced_verbose_title")}
        description={t("settings_advanced_verbose_desc")}
      />
      <div className="ds-page-hint">{t("settings_advanced_logs_desc")}</div>
      {entries.length === 0 ? (
        <div className="ds-page-empty">{t("settings_advanced_logs_empty")}</div>
      ) : (
        entries.map((e) => (
          <ShLogLine
            key={e.id}
            level={LEVELS[e.level] ?? "info"}
            levelLabel={t(`settings_advanced_logs_level_${e.level}`)}
            source="Deck Shelves"
            message={e.message}
            time={time(e.time)}
            detail={e.context ? { summary: e.context } : undefined}
          />
        ))
      )}
    </PageSection>
  );
}

// This year's recap from the history now, opened at once; the edition held stays as it is.
function RewindPreview() {
  const screen = useScreen();
  const t = useTexts();
  const open = async () => {
    if (await screen.facade.rewind.preview()) openRewind(screen, PREVIEW);
    else toast(screen, "info", t("dev_rewind_preview_empty"));
  };
  return (
    <ShRow
      icon={<SparkleIcon size={14} />}
      label={t("dev_rewind_preview_title")}
      description={t("dev_rewind_preview_desc")}
      action={{ label: t("dev_rewind_preview_open"), onActivate: () => void open() }}
    />
  );
}

// The Alerts tab, the bell and the dialog over sample alerts, with sample toasts; nothing is kept.
function AlertsPreview() {
  const screen = useScreen();
  const t = useTexts();
  return (
    <ShRow
      icon={<ShIcon name="bell" />}
      label={t("dev_alerts_preview_title")}
      description={t("dev_alerts_preview_desc")}
      action={{ label: t("dev_alerts_preview_open"), onActivate: () => openAlertsPreview(screen) }}
    />
  );
}

export function DeveloperTab() {
  const t = useTexts();
  const doc = useDoc() ?? {};
  return (
    <>
      <PrefToggle
        field="debugOverlayEnabled"
        label={t("dev_overlay_title")}
        description={t("dev_overlay_desc")}
      />
      {doc.debugOverlayEnabled === true ? <OverlayOptions /> : null}
      <Performance />
      <DeviceSimulation />
      <RewindPreview />
      <AlertsPreview />
      <Inspector />
      <Log />
    </>
  );
}
