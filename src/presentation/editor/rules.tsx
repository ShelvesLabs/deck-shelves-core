// A rule list: the rules a shelf, a smart shelf or a profile trigger holds, each with its options,
// and the categories of kinds to add, each kind with its inverse beside it when it has one.
import {
  ShButton,
  ShButtonSet,
  type ShChoiceOption,
  ShKeptSection,
  ShDropdownBox,
  ShFocusable,
  ShModal,
  ShRow,
  ShToggleRow,
} from "@shelveslabs/ui";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import {
  addRule,
  BATTERY_LEVELS,
  CPU_LEVELS,
  DEVICE_KINDS,
  FPS_LEVELS,
  HOURS,
  INPUT_MODES,
  isNamedKind,
  LIBRARY_KINDS,
  MEMORY_LEVELS,
  monthDay,
  PERIODS,
  PRESETS,
  partOf,
  pickPolarity,
  RESOLUTIONS,
  RULE_CATEGORIES,
  type Rule,
  type RuleCategory,
  type RuleKind,
  type RuleList,
  ruleList,
  SEASONS,
  STORAGE_LEVELS,
  WEEKDAYS,
  withRules,
} from "../../editor/rules";
import {
  BatteryIcon,
  BluetoothIcon,
  CalendarIcon,
  ClockIcon,
  GamepadIcon,
  GaugeIcon,
  HeadphonesIcon,
  MonitorIcon,
  OnlineIcon,
  PlayIcon,
  SteamIcon,
  XIcon,
} from "../icons";
import { type Screen, useScreen, useTexts } from "../screen";
import { onOff } from "../in-use";
import type { Translate } from "../texts";
import type { Levels } from "./levels";

type Glyph = (p: { size?: number }) => ReactNode;
type Update = (patch: Record<string, unknown>) => void;

const CATEGORY_ICONS: Readonly<Record<string, Glyph>> = {
  time: ClockIcon,
  session: GamepadIcon,
  power: BatteryIcon,
  connectivity: OnlineIcon,
  display: MonitorIcon,
  perf: GaugeIcon,
  peripherals: GamepadIcon,
  device: GamepadIcon,
};

const KIND_ICONS: Readonly<Record<string, Glyph>> = {
  timeWindow: ClockIcon,
  timeOfDayPeriod: ClockIcon,
  dayOfWeek: CalendarIcon,
  weekend: CalendarIcon,
  season: CalendarIcon,
  holiday: CalendarIcon,
  lastGameSource: SteamIcon,
  gameRunning: PlayIcon,
  battery: BatteryIcon,
  charging: BatteryIcon,
  offline: OnlineIcon,
  libraryAvailable: OnlineIcon,
  externalDisplay: MonitorIcon,
  docked: MonitorIcon,
  ultrawide: MonitorIcon,
  resolution: MonitorIcon,
  highCpu: GaugeIcon,
  lowMemory: GaugeIcon,
  lowFrameBudget: GaugeIcon,
  lowStorage: GaugeIcon,
  controllerConnected: GamepadIcon,
  headphonesConnected: HeadphonesIcon,
  bluetoothConnected: BluetoothIcon,
  device: GamepadIcon,
  inputMode: GamepadIcon,
};

const pad = (n: number) => String(n).padStart(2, "0");
const HOUR_OPTIONS = HOURS.map((h) => ({ value: h, label: `${pad(h)}:00` }));
const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: pad(i + 1) }));
const DAYS_OF_MONTH = Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: pad(i + 1) }));
const percent = (levels: readonly number[]) => levels.map((n) => ({ value: n, label: `${n}%` }));

/** One value of a rule's option, from a short list, in a box. */
function Pick<T extends string | number>(p: {
  label: string;
  options: ShChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
  width?: number;
}) {
  return (
    <ShDropdownBox<T>
      menuTitle={p.label}
      options={p.options}
      value={p.value}
      width={p.width}
      onChange={p.onChange}
    />
  );
}

function Line({ children }: { children: ReactNode }) {
  return (
    <ShFocusable flow="horizontal" className="ds-rule-line">
      {children}
    </ShFocusable>
  );
}

const Note = ({ children }: { children: ReactNode }) => (
  <span className="ds-rule-note">{children}</span>
);

function Below(p: {
  label: string;
  levels: ShChoiceOption<number>[];
  value: number;
  onPick: (n: number) => void;
}) {
  return (
    <Line>
      <Note>{p.label}</Note>
      <Pick label={p.label} options={p.levels} value={p.value} width={100} onChange={p.onPick} />
    </Line>
  );
}

function OneOf(p: {
  label: string;
  keys: readonly string[];
  name: (key: string) => string;
  value: unknown;
  fallback: string;
  onPick: (key: string) => void;
}) {
  const options = p.keys.map((k) => ({ value: k, label: p.name(k) }));
  const value = String(p.value ?? p.fallback);
  return (
    <Line>
      <Pick label={p.label} options={options} value={value} width={150} onChange={p.onPick} />
    </Line>
  );
}

function Days({ rule, update, t }: { rule: Rule; update: Update; t: Translate }) {
  const days = Array.isArray(rule.days) ? (rule.days as number[]) : [];
  const toggle = (day: number) =>
    update({
      days: days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort(),
    });
  return (
    <ShButtonSet fill>
      {WEEKDAYS.map((day) => (
        <ShButton key={day} onActivate={() => toggle(day)}>
          {`${days.includes(day) ? "✓ " : ""}${t(`smart_visible_day_${day}`)}`}
        </ShButton>
      ))}
    </ShButtonSet>
  );
}

function Holiday({ rule, update, t }: { rule: Rule; update: Update; t: Translate }) {
  const ranges = Array.isArray(rule.ranges) ? (rule.ranges as Record<string, unknown>[]) : [];
  const set = (at: number, key: "start" | "end", month: number, day: number) =>
    update({
      ranges: ranges.map((r, i) => (i === at ? { ...r, [key]: monthDay(month, day) } : r)),
    });
  const add = () => update({ ranges: [...ranges, { start: "12-20", end: "12-31" }] });
  const remove = (at: number) => update({ ranges: ranges.filter((_, i) => i !== at) });
  const part = (r: Record<string, unknown>, key: "start" | "end") =>
    [partOf(r[key], 0), partOf(r[key], 1)] as const;
  return (
    <div className="ds-rule-ranges">
      {ranges.map((r, i) => {
        const [sm, sd] = part(r, "start");
        const [em, ed] = part(r, "end");
        return (
          <Line key={i}>
            <Pick
              label={t("visibility_rule_holiday")}
              options={MONTHS}
              value={sm}
              width={64}
              onChange={(m) => set(i, "start", m, sd)}
            />
            <Pick
              label={t("visibility_rule_holiday")}
              options={DAYS_OF_MONTH}
              value={sd}
              width={64}
              onChange={(d) => set(i, "start", sm, d)}
            />
            <Note>{t("visibility_to")}</Note>
            <Pick
              label={t("visibility_rule_holiday")}
              options={MONTHS}
              value={em}
              width={64}
              onChange={(m) => set(i, "end", m, ed)}
            />
            <Pick
              label={t("visibility_rule_holiday")}
              options={DAYS_OF_MONTH}
              value={ed}
              width={64}
              onChange={(d) => set(i, "end", em, d)}
            />
            <ShButton
              shape="square"
              icon={<XIcon color="currentColor" />}
              ariaLabel={t("remove")}
              okLabel={t("remove")}
              onActivate={() => remove(i)}
            />
          </Line>
        );
      })}
      <ShButtonSet align="start">
        <ShButton onActivate={add}>{`+ ${t("visibility_holiday_add_range")}`}</ShButton>
      </ShButtonSet>
    </div>
  );
}

function Bluetooth({ rule, update, t }: { rule: Rule; update: Update; t: Translate }) {
  const { facade } = useScreen();
  const device = facade.ports.environment?.device;
  // As text, since a reading may answer a new list each time.
  const paired = useSyncExternalStore(
    (listener) => device?.subscribe(listener) ?? (() => {}),
    () => JSON.stringify(device?.read().bluetoothPaired ?? []),
  );
  const devices = JSON.parse(paired) as { address: string; name: string }[];
  return (
    <div className="ds-rule-body">
      <Note>{devices.length ? t("visibility_bt_device") : t("visibility_bt_none")}</Note>
      {devices.length > 0 ? (
        <Line>
          <Pick
            label={t("visibility_bt_device")}
            options={devices.map((d) => ({ value: d.address, label: d.name }))}
            value={String(rule.mac ?? "")}
            onChange={(mac) =>
              update({ mac, name: devices.find((d) => d.address === mac)?.name ?? mac })
            }
          />
        </Line>
      ) : null}
    </div>
  );
}

const BODIES: Readonly<
  Record<string, (p: { rule: Rule; update: Update; t: Translate }) => ReactNode>
> = {
  timeWindow: ({ rule, update, t }) => (
    <Line>
      <Pick
        label={t("visibility_rule_timeWindow")}
        options={HOUR_OPTIONS}
        value={Number(rule.start) || 0}
        width={100}
        onChange={(start) => update({ start })}
      />
      <Note>{t("visibility_to")}</Note>
      <Pick
        label={t("visibility_rule_timeWindow")}
        options={HOUR_OPTIONS}
        value={Number(rule.end) || 0}
        width={100}
        onChange={(end) => update({ end })}
      />
    </Line>
  ),
  dayOfWeek: Days,
  weekend: ({ rule, update, t }) => (
    <OneOf
      label={t("visibility_rule_weekend")}
      keys={["weekend", "weekday"]}
      name={(k) => t(`visibility_weekend_${k}`)}
      value={rule.value}
      fallback="weekend"
      onPick={(value) => update({ value })}
    />
  ),
  timeOfDayPeriod: ({ rule, update, t }) => (
    <OneOf
      label={t("visibility_rule_timeOfDayPeriod")}
      keys={PERIODS}
      name={(k) => t(`visibility_period_${k}`)}
      value={rule.period}
      fallback="morning"
      onPick={(period) => update({ period })}
    />
  ),
  season: ({ rule, update, t }) => (
    <Line>
      <Pick
        label={t("visibility_rule_season")}
        options={SEASONS.map((k) => ({ value: k, label: t(`visibility_season_${k}`) }))}
        value={String(rule.season ?? "summer")}
        width={150}
        onChange={(season) => update({ season })}
      />
      <Pick
        label={t("visibility_rule_season")}
        options={["north", "south"].map((k) => ({
          value: k,
          label: t(`visibility_hemisphere_${k}`),
        }))}
        value={String(rule.hemisphere ?? "north")}
        width={150}
        onChange={(hemisphere) => update({ hemisphere })}
      />
    </Line>
  ),
  holiday: Holiday,
  battery: ({ rule, update, t }) => (
    <Below
      label={t("visibility_battery_below")}
      levels={percent(BATTERY_LEVELS)}
      value={Number(rule.below) || 20}
      onPick={(below) => update({ below })}
    />
  ),
  resolution: ({ rule, update, t }) => (
    <Below
      label={t("visibility_resolution_min")}
      levels={RESOLUTIONS.map(([width, name]) => ({ value: width, label: `${width} · ${name}` }))}
      value={Number(rule.minWidth) || 1920}
      onPick={(minWidth) => update({ minWidth })}
    />
  ),
  highCpu: ({ rule, update, t }) => (
    <Below
      label={t("visibility_cpu_above")}
      levels={percent(CPU_LEVELS)}
      value={Number(rule.above) || 80}
      onPick={(above) => update({ above })}
    />
  ),
  lowMemory: ({ rule, update, t }) => (
    <Below
      label={t("visibility_mem_below")}
      levels={percent(MEMORY_LEVELS)}
      value={Number(rule.below) || 15}
      onPick={(below) => update({ below })}
    />
  ),
  lowStorage: ({ rule, update, t }) => (
    <Below
      label={t("visibility_storage_below")}
      levels={percent(STORAGE_LEVELS)}
      value={Number(rule.below) || 10}
      onPick={(below) => update({ below })}
    />
  ),
  lowFrameBudget: ({ rule, update, t }) => (
    <Below
      label={t("visibility_fps_below")}
      levels={FPS_LEVELS.map((n) => ({ value: n, label: `${n} fps` }))}
      value={Number(rule.belowFps) || 45}
      onPick={(belowFps) => update({ belowFps })}
    />
  ),
  bluetoothConnected: Bluetooth,
  libraryAvailable: ({ rule, update, t }) => (
    <OneOf
      label={t("visibility_rule_libraryAvailable")}
      keys={LIBRARY_KINDS}
      name={(k) => t(k === "internal" ? "filter_storage_internal" : `filter_library_${k}`)}
      value={rule.category}
      fallback="external"
      onPick={(category) => update({ category })}
    />
  ),
  device: ({ rule, update, t }) => (
    <OneOf
      label={t("visibility_rule_device")}
      keys={DEVICE_KINDS}
      name={(k) => t(`device_kind_${k.replace("-", "_")}`)}
      value={rule.value}
      fallback="deck"
      onPick={(value) => update({ value })}
    />
  ),
  inputMode: ({ rule, update, t }) => (
    <OneOf
      label={t("visibility_rule_inputMode")}
      keys={INPUT_MODES}
      name={(k) => t(`input_mode_${k}`)}
      value={rule.value}
      fallback="pointer"
      onPick={(value) => update({ value })}
    />
  ),
};

/** A rule in the user's words; a kind nothing names by its id. */
const ruleName = (t: Translate, rule: Rule) =>
  isNamedKind(rule.kind) ? t(`visibility_rule_${rule.kind}${rule.not ? "_not" : ""}`) : rule.kind;

/** The line of a stored rule list; none without a rule. */
export function toldRules(t: Translate, label: string, value: unknown, back: () => void) {
  const { rules } = ruleList(value);
  if (rules.length === 0) return false;
  const names = rules.map((rule) => ruleName(t, rule)).join(", ");
  return { label: t(label), value: names, back, backLabel: t("remove") };
}

function RuleRow(p: { rule: Rule; update: Update; remove: () => void; t: Translate }) {
  const { rule, t } = p;
  const label = ruleName(t, rule);
  const Body = BODIES[rule.kind];
  return (
    <div className="ds-rule">
      <ShRow
        label={label}
        line="none"
        after={
          <ShButton
            shape="square"
            icon={<XIcon color="currentColor" />}
            ariaLabel={t("remove")}
            okLabel={t("remove")}
            onActivate={p.remove}
          />
        }
      />
      {Body ? <Body rule={rule} update={p.update} t={t} /> : null}
    </div>
  );
}

function KindLabel({ kind, label }: { kind: string; label: string }) {
  const Icon = KIND_ICONS[kind] ?? GamepadIcon;
  return (
    <span className="ds-rule-kind">
      <Icon size={14} />
      <span>{label}</span>
    </span>
  );
}

function Pair(p: {
  kind: RuleKind;
  active: "base" | "inverse" | null;
  pick: (not: boolean) => void;
  t: Translate;
}) {
  const button = (not: boolean) => {
    const on = p.active === (not ? "inverse" : "base");
    const key = `visibility_rule_${p.kind.kind}${not ? "_not" : ""}`;
    return (
      <span className={on ? "ds-rule-pick ds-rule-pick--on" : "ds-rule-pick"}>
        <ShButton onActivate={() => p.pick(not)}>
          <KindLabel kind={p.kind.kind} label={p.t(key)} />
        </ShButton>
      </span>
    );
  };
  return (
    <ShFocusable flow="horizontal" className="ds-rule-pair">
      {button(false)}
      <span className="ds-rule-swap" aria-hidden="true">
        ⇄
      </span>
      {button(true)}
    </ShFocusable>
  );
}

function Category(p: {
  category: RuleCategory;
  list: RuleList;
  prefix: string;
  onChange: (next: RuleList | undefined) => void;
  t: Translate;
  children?: ReactNode;
}) {
  const { sections } = useScreen();
  const { category, list, t } = p;
  const id = `${p.prefix}-${category.id}`;
  const kinds = new Set(category.kinds.map((k) => k.kind));
  const count = list.rules.filter((r) => kinds.has(r.kind)).length;
  const [opensFirst] = useState(count > 0);
  const Icon = CATEGORY_ICONS[category.id] ?? GamepadIcon;
  return (
    <ShKeptSection
      id={id}
      memory={sections}
      defaultOpen={opensFirst}
      icon={<Icon />}
      title={t(`visibility_cat_${category.id}`)}
      count={count > 0 ? count : undefined}
      countOnlyClosed
    >
      <ShFocusable flow="horizontal" className="ds-rule-picks">
        {category.kinds.map((kind) => {
          if (kind.inverse) {
            const found = list.rules.find((r) => r.kind === kind.kind);
            const active = found ? (found.not ? "inverse" : "base") : null;
            return (
              <Pair
                key={kind.kind}
                kind={kind}
                active={active}
                pick={(not) => p.onChange(pickPolarity(list, kind, not))}
                t={t}
              />
            );
          }
          const held = list.rules.some((r) => r.kind === kind.kind);
          return (
            <span key={kind.kind} className="ds-rule-pick">
              <ShButton
                disabled={held}
                onActivate={() => {
                  if (!held) p.onChange(addRule(list, kind));
                }}
              >
                <KindLabel kind={kind.kind} label={t(`visibility_rule_${kind.kind}`)} />
              </ShButton>
            </span>
          );
        })}
      </ShFocusable>
      {p.children}
    </ShKeptSection>
  );
}

function Presets({ onChange, t }: { onChange: (next: RuleList) => void; t: Translate }) {
  return (
    <ShButtonSet fill>
      <ShButton onActivate={() => onChange(PRESETS.evenings)}>
        <KindLabel kind="timeWindow" label={t("visibility_preset_evenings")} />
      </ShButton>
      <ShButton onActivate={() => onChange(PRESETS.weekends)}>
        <KindLabel kind="dayOfWeek" label={t("visibility_preset_weekends")} />
      </ShButton>
    </ShButtonSet>
  );
}

/** A rule list over a stored value; none is stored once it holds no rule. */
export function RuleListEditor(p: {
  value: unknown;
  onChange: (next: RuleList | undefined) => void;
  prefix: string;
}) {
  const t = useTexts();
  const list = ruleList(p.value);
  const setRules = (rules: readonly Rule[]) => p.onChange(withRules(list, rules));
  return (
    <div className="ds-rules">
      {list.rules.length > 1 ? (
        <ShToggleRow
          label={t("visibility_mode_all_label")}
          description={t("visibility_mode_all_desc")}
          checked={list.mode === "all"}
          onChange={(all) => p.onChange({ mode: all ? "all" : "any", rules: list.rules })}
        />
      ) : null}
      {list.rules.map((rule, i) => (
        <RuleRow
          key={i}
          rule={rule}
          t={t}
          update={(patch) =>
            setRules(list.rules.map((r, at) => (at === i ? { ...r, ...patch } : r)))
          }
          remove={() => setRules(list.rules.filter((_, at) => at !== i))}
        />
      ))}
      {RULE_CATEGORIES.map((category) => (
        <Category
          key={category.id}
          category={category}
          list={list}
          prefix={p.prefix}
          onChange={p.onChange}
          t={t}
        >
          {category.id === "time" ? <Presets onChange={p.onChange} t={t} /> : null}
        </Category>
      ))}
    </div>
  );
}

/** The rule fields both editors keep on their Auto tab. */
export interface AutoFields {
  readonly autoPin?: unknown;
  readonly autoCollapse?: unknown;
  readonly autoCollapseWhenEmpty: boolean;
}

/** Whether the Auto tab holds anything to tell. */
export const hasAutoRules = (fields: AutoFields) =>
  fields.autoCollapseWhenEmpty ||
  [fields.autoPin, fields.autoCollapse].some((value) => ruleList(value).rules.length > 0);

/** The Auto tab: the pin rules, then the collapse rules after "Collapse when the shelf is empty". */
export function AutoTab(p: {
  fields: AutoFields;
  levels: Levels;
  update: (patch: {
    autoPin?: RuleList;
    autoCollapse?: RuleList;
    autoCollapseWhenEmpty?: boolean;
  }) => void;
}) {
  const t = useTexts();
  const { fields, levels, update } = p;
  const whenEmpty = t("visibility_autocollapse_empty");
  return (
    <>
      {levels.row(
        "shelf:autoPin",
        () => (
          <>
            <ShRow
              label={t("visibility_autopin_label")}
              description={t("visibility_autopin_desc")}
            />
            <RuleListEditor
              value={fields.autoPin}
              onChange={(autoPin) => update({ autoPin })}
              prefix="pin"
            />
          </>
        ),
        toldRules(t, "visibility_autopin_label", fields.autoPin, () =>
          update({ autoPin: undefined }),
        ),
      )}
      {levels.row(
        "shelf:autoCollapseWhenEmpty",
        () => (
          <>
            <ShRow
              label={t("visibility_autocollapse_label")}
              description={t("visibility_autocollapse_desc")}
            />
            <ShToggleRow
              label={whenEmpty}
              checked={fields.autoCollapseWhenEmpty}
              onChange={(autoCollapseWhenEmpty) => update({ autoCollapseWhenEmpty })}
            />
          </>
        ),
        fields.autoCollapseWhenEmpty && {
          label: whenEmpty,
          value: onOff(t, true),
          back: () => update({ autoCollapseWhenEmpty: false }),
        },
      )}
      {levels.row(
        "shelf:autoCollapse",
        () => (
          <RuleListEditor
            value={fields.autoCollapse}
            onChange={(autoCollapse) => update({ autoCollapse })}
            prefix="col"
          />
        ),
        toldRules(t, "visibility_autocollapse_label", fields.autoCollapse, () =>
          update({ autoCollapse: undefined }),
        ),
      )}
    </>
  );
}

/** A profile's trigger, edited as a rule list in a dialog; Save (≡ too) sets it. */
export function openTriggerDialog(screen: Screen, profileId: string, trigger: unknown): void {
  screen.open((close) => <TriggerDialog profileId={profileId} trigger={trigger} close={close} />);
}

function TriggerDialog(p: { profileId: string; trigger: unknown; close: () => void }) {
  const { facade } = useScreen();
  const t = useTexts();
  const [trigger, setTrigger] = useState<RuleList | undefined>(() =>
    p.trigger ? ruleList(p.trigger) : undefined,
  );
  const save = () => {
    p.close();
    void facade.profiles.setTrigger(p.profileId, trigger);
  };
  return (
    <ShModal
      title={t("profile_trigger_modal_title")}
      description={t("profile_trigger_modal_desc")}
      size="wide"
      onCancel={p.close}
      onConfirm={save}
      confirmHint={t("save")}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={p.close}>
            {t("cancel")}
          </ShButton>
          <ShButton shape="wide" variant="primary" onActivate={save}>
            {t("save")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <RuleListEditor value={trigger} onChange={setTrigger} prefix="trig" />
    </ShModal>
  );
}
