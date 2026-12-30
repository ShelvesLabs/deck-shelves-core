// The Diagnostics section: the hardware, the software, the edition's blocks and the configuration,
// copied as text; and the problem report built from the same lines.
import { ShFocusable, ShTag, ShValueRow, ShActionGroup } from "@shelveslabs/ui";
import { iconAction } from "../icon-action";
import { ShMeter } from "@shelveslabs/ui/charts";
import { useEffect, useState } from "react";
import type { DataState } from "../../backups/full-backup";
import { bootLines } from "../../diagnostics/boot";
import { copyLines } from "../../diagnostics/copies";
import type { MeasuresSnapshot } from "../../diagnostics/measures";
import {
  type ReportKind,
  logText,
  reportAddress,
  reportClipboard,
  reportContext,
} from "../../diagnostics/report";
import {
  ENGLISH_SAFE_MODE,
  type SafeModeWords,
  safeModeLine,
  safeModeState,
  safeModeValue,
} from "../../diagnostics/safe-mode";
import {
  alertCounts,
  configSummary,
  cpuText,
  memoryText,
  DASH,
  type HardwareInfo,
  hardwareLines,
  sizeOf,
  type SystemInfo,
  systemLine,
} from "../../diagnostics/system";
import { copyText } from "../clipboard";
import type { Presentation } from "../facade";
import { confirmAction } from "../dialogs";
import {
  CopyIcon,
  FunnelIcon,
  GearIcon,
  MonitorIcon,
  PersonIcon,
  RefreshIcon,
  SlidersIcon,
  SparkleIcon,
  StackIcon,
  ToolsIcon,
} from "../icons";
import { nativeStatuses } from "../native/kept";
import { Recovery } from "../recovery";
import { type Screen, useReading, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import { useLoaded } from "./data";
import { PageSection, useDoc } from "./page";

type Doc = Record<string, unknown>;

const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);

function hardwareLabels(t: Translate) {
  return {
    title: t("hw_title"),
    model: t("hw_model"),
    cpu: t("hw_cpu"),
    ram: t("hw_ram"),
    ramSplit: t("hw_ram_split"),
    gpu: t("hw_gpu"),
    storage: t("hw_storage"),
  };
}

function safeModeWords(t: Translate): SafeModeWords {
  return {
    label: t("diag_safe_mode"),
    off: t("diag_safe_mode_off"),
    boots: t("diag_safe_mode_boots"),
    place: t("diag_safe_mode_place"),
    complete: t("diag_boot_complete"),
    incomplete: t("diag_boot_incomplete"),
  };
}

/** The Safe Mode line in English, as the report carries it. */
export const reportSafeModeLine = (facade: Presentation) =>
  safeModeLine(safeModeState(facade.safeMode), ENGLISH_SAFE_MODE);

const ms = (v: number | undefined) => (v === undefined ? DASH : `${v.toFixed(0)}ms`);

/** The performance lines of the copied text, with the section's labels. */
export function performanceLines(m: MeasuresSnapshot, t: Translate, stopped = 0): string[] {
  return [
    `${t("perf_title")}:`,
    `  ${t("perf_boot_critical")} / ${t("perf_mount")}: ${ms(m.startMs)} / ${ms(m.mountMs)}`,
    `  ${t("perf_active_subscriptions")}: ${m.subscriptions}`,
    ...(stopped > 0 ? [`  ${t("perf_stopped_shelves")}: ${stopped}`] : []),
  ];
}

function bootLabels(t: Translate) {
  return {
    title: t("boot_title"),
    origin: t("boot_origin"),
    phases: t("boot_phases"),
    firstDraw: t("boot_supervisor"),
    seeded: t("boot_seeded_cache"),
  };
}

async function bootFacts(facade: Presentation) {
  return {
    newSession: facade.ports.lifecycle?.newSession,
    safeMode: facade.safeMode.current(),
    keptChars: (await facade.caches.smart_shelves?.size()) ?? 0,
  };
}

async function diagnosticLines(screen: Screen, hw: HardwareInfo | undefined, sys?: SystemInfo) {
  const { facade, edition } = screen;
  const t = screen.texts.current();
  const doc = (facade.document.current() ?? {}) as Doc;
  const extra = (await edition.diagnosticLines?.()) ?? [];
  const measured = facade.measures.snapshot();
  return [
    ...(hw ? hardwareLines(hw, hardwareLabels(t)) : []),
    `${t("diag_version")}: ${facade.version.current()}`,
    `${t("diag_os")}: ${systemLine(sys)}`,
    safeModeLine(safeModeState(facade.safeMode), safeModeWords(t)),
    `${t("diag_data")}: ${dataLine(t, await facade.backups.full.state())}`,
    ...copyLines(facade.copies.others()),
    ...refusedLines(facade, t),
    ...extra,
    ...performanceLines(measured, t, facade.stoppedShelves().length),
    ...bootLines(measured, await bootFacts(facade), bootLabels(t)),
    `${t("diag_config")}:`,
    ...configSummary(
      doc,
      facade.accounts.switchSeen(),
      alertCounts(facade.alerts.states().values()),
      nativeStatuses(facade),
    ).map((line) => `  ${line}`),
  ];
}

/** The report's lines in English, as every report reads. */
async function reportLines(screen: Screen, hardware: boolean) {
  const { facade, edition } = screen;
  const [sys, hw] = await Promise.all([
    facade.system.info(),
    hardware ? facade.system.hardware() : Promise.resolve(undefined),
  ]);
  const english = {
    title: "Hardware",
    model: "Model",
    cpu: "CPU",
    ram: "RAM",
    ramSplit: "{{installed}} ({{system}} for the system, {{gpu}} for the GPU)",
    gpu: "GPU",
    storage: "Storage",
  };
  const m = facade.measures.snapshot();
  const extra = (await edition.diagnosticLines?.()) ?? [];
  const quarantined = await facade.backups.quarantined();
  const doc = (facade.document.current() ?? {}) as Doc;
  const lines = [
    `Version: ${facade.version.current()}`,
    `OS: ${systemLine(sys)}`,
    reportSafeModeLine(facade),
    ...copyLines(facade.copies.others()),
    ...(hw ? hardwareLines(hw, english) : []),
    "Performance:",
    `  Start / Home mount: ${ms(m.startMs)} / ${ms(m.mountMs)}`,
    `  Subscriptions: ${m.subscriptions}`,
    `  Resolutions/renders per min: ${m.resolutionsPerMinute}/${m.rendersPerMinute}`,
    `  Shelves that stopped updating: ${facade.stoppedShelves().length}`,
    ...extra,
    // A count above 0 means the settings file was unreadable at some point (copies kept aside).
    `Unreadable settings copies kept: ${quarantined}`,
    "Config:",
    ...configSummary(
      doc,
      facade.accounts.switchSeen(),
      alertCounts(facade.alerts.states().values()),
      nativeStatuses(facade),
    ).map((line) => `  ${line}`),
  ];
  return { lines, sys };
}

/** Whether the edition gives a report form and a way to open it. */
export const canReport = (screen: Screen) =>
  !!screen.edition.report && !!screen.facade.ports.hostPage?.openAddress;

export async function openReport(
  screen: Screen,
  kind: ReportKind,
  options: { hardware?: boolean; error?: string } = {},
): Promise<void> {
  const { facade, edition } = screen;
  const report = edition.report;
  const open = facade.ports.hostPage?.openAddress;
  if (!report || !open) return;
  const { lines, sys } = await reportLines(screen, options.hardware === true);
  const context = reportContext(lines, options.error);
  const log = logText(facade.log.current());
  void copyText(reportClipboard(context, log)).then((copied) => {
    if (copied) toast(screen, "copy", screen.texts.current()("about_report_copied"));
  });
  const fields =
    kind === "bug"
      ? (report.fields?.(sys, safeModeValue(safeModeState(facade.safeMode), ENGLISH_SAFE_MODE)) ??
        {})
      : {};
  open.call(facade.ports.hostPage, reportAddress(report.address, kind, context, fields));
}

/** Asks whether to add the hardware, then reports the Home's failure, or Safe Mode's line, as a
 *  bug. */
export function askReport(screen: Screen, error: string): void {
  const t = screen.texts.current();
  confirmAction(screen, {
    title: t("report_issue_title"),
    body: t("report_issue_desc"),
    okText: t("confirm_continue"),
    cancelText: t("cancel"),
    toggleLabel: t("report_issue_hardware"),
    toggleDesc: t("report_issue_hardware_desc"),
    onConfirm: (hardware) => void openReport(screen, "bug", { hardware, error }),
  });
}

// One line each in the software block; nothing without any.
function Lines({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="ds-diag-config">
      {lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </div>
  );
}

/** The other running copies of the plugin, one line each; nothing for a copy alone. */
function OtherCopies({ facade }: { facade: Presentation }) {
  const [others, setOthers] = useState(() => facade.copies.others());
  useEffect(() => facade.copies.subscribe(() => setOthers(facade.copies.others())), [facade]);
  return <Lines lines={copyLines(others)} />;
}

// The plugins' sources refused for the parameters they declare, with the reason.
const refusedLines = (facade: Presentation, t: Translate) =>
  facade
    .diagnostics()
    .refusedSources.map(({ id, reason }) => `${id}: ${t("diag_plugin_refused")} (${reason})`);

/** The software block's Safe Mode row, drawn again when Safe Mode turns on or off. */
function SafeModeRow({ facade }: { facade: Presentation }) {
  const t = useTexts();
  const { safeMode } = facade;
  useReading({ current: safeMode.current, subscribe: safeMode.subscribe });
  const value = safeModeValue(safeModeState(safeMode), safeModeWords(t));
  return <ShValueRow label={t("diag_safe_mode")} value={value} focusable />;
}

const dataLine = (t: Translate, state: DataState) =>
  state.on ? t("diag_data_on") : t("diag_data_off", { reason: state.reason });

/** Whether the data library keeps the restore points and the full backup, and why not. */
function DataRow({ facade }: { facade: Presentation }) {
  const t = useTexts();
  const state = useLoaded<DataState>(() => facade.backups.full.state());
  if (!state) return null;
  return <ShValueRow label={t("diag_data")} value={dataLine(t, state)} focusable />;
}

// A figure of the machine: its name small over its value.
function Spec(p: { label: string; value: string }) {
  return (
    <ShFocusable className="ds-diag-spec" focusable>
      <span className="ds-diag-spec__label">{p.label}</span>
      <span className="ds-diag-spec__value">{p.value}</span>
    </ShFocusable>
  );
}

function Hardware({ hw }: { hw: HardwareInfo }) {
  const t = useTexts();
  const disks = [
    ...(hw.diskTotalBytes
      ? [{ label: t("hw_storage"), total: hw.diskTotalBytes, free: hw.diskFreeBytes }]
      : []),
    ...hw.externalDisks.flatMap((d) =>
      d.totalBytes ? [{ label: d.label, total: d.totalBytes, free: d.freeBytes }] : [],
    ),
  ];
  return (
    <div className="ds-diag-card">
      <div className="ds-diag-card__title">
        <MonitorIcon size={13} />
        {t("hw_title")}
      </div>
      <Spec label={t("hw_model")} value={hw.model ?? DASH} />
      <ShFocusable className="ds-diag-specs" flow="grid">
        <Spec label={t("hw_cpu")} value={cpuText(hw)} />
        <Spec label={t("hw_ram")} value={memoryText(hw, t("hw_ram_split"))} />
        {hw.gpu ? <Spec label={t("hw_gpu")} value={hw.gpu} /> : null}
      </ShFocusable>
      {disks.map((d) => {
        const free = d.free ?? 0;
        const used = Math.max(0, d.total - free);
        return (
          <ShMeter
            key={d.label}
            title={d.label}
            totalText={sizeOf(d.total)}
            label={d.label}
            segments={[
              {
                id: "used",
                label: t("hw_storage_used"),
                value: used,
                valueText: sizeOf(used),
                tone: "info",
              },
              {
                id: "free",
                label: t("hw_storage_free"),
                value: free,
                valueText: sizeOf(free),
                tone: "neutral",
              },
            ]}
          />
        );
      })}
    </div>
  );
}

export function DiagnosticsSection() {
  const screen = useScreen();
  const { facade, places } = screen;
  const t = useTexts();
  const doc = useDoc() ?? {};
  const version = useReading(facade.version);
  const [tick, setTick] = useState(0);
  const [sys, setSys] = useState<SystemInfo>();
  const [hw, setHw] = useState<HardwareInfo>();
  useEffect(() => {
    let alive = true;
    void facade.system.info().then((found) => alive && setSys(found));
    void facade.system.hardware().then((found) => alive && setHw(found));
    return () => {
      alive = false;
    };
  }, [facade, tick]);
  const copy = () =>
    void diagnosticLines(screen, hw, sys)
      .then((lines) => copyText(lines.join("\n")))
      .then((copied) => {
        if (copied) toast(screen, "copy", t("diag_copied"));
      });
  const counts = [
    { key: "shelves", icon: <StackIcon size={14} />, value: len(doc.shelves) },
    { key: "smart", icon: <SparkleIcon size={14} />, value: len(doc.smartShelves) },
    { key: "profiles", icon: <PersonIcon size={14} />, value: len(doc.profiles) },
    {
      key: "filters",
      icon: <FunnelIcon size={14} />,
      value: len(doc.savedFilters) + len(doc.savedSmartFilters),
    },
  ];
  return (
    <PageSection
      id="adv-diagnostics"
      title={t("diagnostics_title")}
      icon={<ToolsIcon size={14} />}
      after={
        <ShActionGroup
          compact
          actions={[
            iconAction("copy", <CopyIcon size={12} />, t("diag_copy"), copy),
            iconAction("refresh", <RefreshIcon size={12} />, t("diag_refresh"), () =>
              setTick((n) => n + 1),
            ),
          ]}
        />
      }
    >
      <div className="ds-page-hint">{t("diagnostics_desc")}</div>
      {hw ? <Hardware hw={hw} /> : null}
      <div className="ds-diag-card">
        <div className="ds-diag-card__title">
          <GearIcon size={13} />
          {t("diag_software")}
        </div>
        <ShValueRow label={t("diag_os")} value={systemLine(sys)} focusable />
        <SafeModeRow facade={facade} />
        <DataRow facade={facade} />
        {places.diagnosticsSoftware?.(facade, tick)}
        <OtherCopies facade={facade} />
        <Lines lines={refusedLines(facade, t)} />
      </div>
      {places.diagnostics?.(facade, tick)}
      <div className="ds-diag-card">
        <div className="ds-diag-card__title">
          <SlidersIcon size={13} />
          {t("diag_config")}
        </div>
        <div className="ds-diag-counts">
          {counts.map((c) => (
            <ShTag
              key={c.key}
              tone="ok"
              label={
                <span className="ds-diag-count">
                  {c.icon}
                  {c.value}
                </span>
              }
            />
          ))}
        </div>
        <ShValueRow label={t("diag_version")} value={version} focusable />
        <div className="ds-diag-config">
          {configSummary(
            doc,
            facade.accounts.switchSeen(),
            alertCounts(facade.alerts.states().values()),
            nativeStatuses(facade),
          ).map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      </div>
      <Recovery />
    </PageSection>
  );
}
