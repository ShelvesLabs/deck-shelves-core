// The assistant that applies a pack in three steps, and the tour of the first run.
import {
  ShButton,
  ShButtonSet,
  ShModal,
  ShRow,
  ShSteps,
  ShTag,
  ShTile,
  ShTileGrid,
} from "@shelveslabs/ui";
import { ShSlideStrip } from "@shelveslabs/ui/slides";
import { type ComponentType, type ReactNode, useEffect, useState } from "react";
import {
  type Pack,
  type PackGroup,
  PACKS,
  previewPack,
  recommendedPacks,
} from "../../editor/packs";
import { localNow } from "../../local-time";
import { suggestionsOf } from "../../usage/statistics";
import { RECIPE_ICONS, TEMPLATE_ICONS } from "../editor/template-icons";
import type { Presentation } from "../facade";
import {
  BatteryIcon,
  BookmarkIcon,
  CheckIcon,
  ClockIcon,
  CloudIcon,
  ConsoleIcon,
  DeckShelvesWordmark,
  FunnelIcon,
  GamepadIcon,
  GearIcon,
  HeadsetIcon,
  MonitorIcon,
  OnlineIcon,
  PuzzleIcon,
  RestoreIcon,
  SearchIcon,
  SideNavIcon,
  SlidersIcon,
  SparkleIcon,
  StackIcon,
  TargetIcon,
  ToolsIcon,
  WandIcon,
} from "../icons";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";
import { toast } from "../toast";
import { useDoc } from "./page";

type Doc = Record<string, unknown>;
type Glyph = ComponentType<{ size?: number }>;

const GROUPS: readonly PackGroup[] = ["quick", "pack", "device"];
const GROUP_ICONS: Readonly<Record<PackGroup, Glyph>> = {
  quick: WandIcon,
  pack: StackIcon,
  device: GamepadIcon,
};
const PACK_ICONS: Readonly<Record<string, Glyph>> = {
  essential: StackIcon,
  steam_and_nonsteam: PuzzleIcon,
  backlog_rescue: BookmarkIcon,
  portable_deck: BatteryIcon,
  rediscover: RestoreIcon,
  living_room: MonitorIcon,
  frame: HeadsetIcon,
  machine: ConsoleIcon,
  stream: CloudIcon,
};
const SETTING_TEXTS: Readonly<Record<string, string>> = {
  shelfHeroBackground: "shelf_hero_background",
  globalHighlightFirst: "highlight_first",
  smartShelvesEnabled: "smart_shelves_enabled",
  globalHeroEnabled: "global_hero_enabled",
  globalFullPageShelf: "full_page_shelves_label",
  globalEnableLogo: "enable_logo",
};

const titlesFor = (t: Translate) => ({
  template: (tpl: { title: string }) => t(tpl.title),
  recipe: (recipe: string) => t(`smart_template_${recipe}`),
});

type Step = "choose" | "review" | "done";
const STEP_ORDER: readonly Step[] = ["choose", "review", "done"];

function Steps({ step }: { step: Step }) {
  const t = useTexts();
  return (
    <ShSteps
      label={t("setup_wizard_title")}
      current={STEP_ORDER.indexOf(step)}
      steps={STEP_ORDER.map((s) => ({ id: s, label: t(`setup_step_${s}`) }))}
    />
  );
}

function PackIcon({ pack, size }: { pack: Pack; size: number }) {
  const Icon = PACK_ICONS[pack.id] ?? StackIcon;
  return <Icon size={size} />;
}

function useRecommended(): readonly string[] {
  const { facade } = useScreen();
  const doc = useDoc() ?? {};
  const hasShelves = Array.isArray(doc.shelves) && doc.shelves.length > 0;
  const [ids, setIds] = useState<readonly string[]>([]);
  useEffect(() => {
    let alive = true;
    void facade.statistics().then((groups) => {
      const now = localNow(facade.ports.environment);
      const hints = suggestionsOf(groups, (facade.document.current() ?? {}) as Doc, now, {
        max: 12,
      });
      if (alive) setIds(recommendedPacks(hints, hasShelves));
    });
    return () => {
      alive = false;
    };
  }, [facade, hasShelves]);
  return ids;
}

function Choose(p: { pick: (pack: Pack) => void; undo: () => void; close: () => void }) {
  const t = useTexts();
  const doc = useDoc() ?? {};
  const recommended = useRecommended();
  return (
    <ShModal
      title={t("setup_wizard_title")}
      description={t("setup_wizard_desc")}
      size="full"
      strip={<Steps step="choose" />}
      onCancel={p.close}
      closeModal={p.close}
      actions={
        <ShButton shape="wide" onActivate={p.close}>
          {t("close")}
        </ShButton>
      }
    >
      <ShTileGrid
        className="ds-tiles ds-tiles--thirds"
        groups={GROUPS.map((group) => {
          const Icon = GROUP_ICONS[group];
          return {
            id: group,
            title: (
              <span className="ds-assistant-group">
                <Icon size={12} />
                {t(`setup_group_${group}`)}
              </span>
            ),
            children: PACKS.filter((pack) => pack.group === group).map((pack) => (
              <ShTile
                key={pack.id}
                title={t(`setup_pack_${pack.id}_title`)}
                description={t(`setup_pack_${pack.id}_desc`)}
                icon={<PackIcon pack={pack} size={26} />}
                tag={
                  recommended.includes(pack.id) ? (
                    <ShTag tone="accent" label={t("setup_recommended_short")} />
                  ) : undefined
                }
                onActivate={() => p.pick(pack)}
              />
            )),
          };
        })}
      />
      {doc.lastSetupApply ? (
        <ShButtonSet fill>
          <ShButton icon={<RestoreIcon size={14} />} onActivate={p.undo}>
            {t("setup_revert_last")}
          </ShButton>
        </ShButtonSet>
      ) : null}
    </ShModal>
  );
}

function tileIcon(icon: ReactNode | undefined, Fallback: Glyph): ReactNode {
  return icon ?? <Fallback size={16} />;
}

type Preview = ReturnType<typeof previewPack>;

// What the pack adds, a tag per kind that has any.
function Counts({ preview }: { preview: Preview }) {
  const t = useTexts();
  const counts = [
    ["setup_count_shelves", preview.shelves.filter((s) => !s.already).length],
    ["setup_count_smart", preview.recipes.filter((s) => !s.already).length],
    ["setup_count_settings", preview.settings.length],
  ] as const;
  return (
    <div className="ds-assistant-counts">
      {counts
        .filter(([, count]) => count > 0)
        .map(([key, count]) => (
          <ShTag key={key} label={t(key, { count })} />
        ))}
    </div>
  );
}

function PreviewRows({ preview }: { preview: Preview }) {
  const t = useTexts();
  const have = <ShTag tone="ok" label={t("setup_preview_have")} />;
  return (
    <>
      {preview.shelves.map((s) => (
        <ShRow
          key={s.templateId}
          dim={s.already}
          focusable
          icon={tileIcon(TEMPLATE_ICONS[s.templateId], StackIcon)}
          label={t(s.title)}
          control={s.already ? have : undefined}
        />
      ))}
      {preview.recipes.map((s) => (
        <ShRow
          key={s.recipe}
          dim={s.already}
          focusable
          icon={tileIcon(RECIPE_ICONS[s.recipe], SparkleIcon)}
          label={t(`smart_template_${s.recipe}`)}
          control={s.already ? have : undefined}
        />
      ))}
      {preview.settings.map((c) => (
        <ShRow
          key={c.key}
          focusable
          icon={<GearIcon size={16} />}
          label={t("setup_preview_setting", { name: t(SETTING_TEXTS[c.key] ?? c.key) })}
        />
      ))}
    </>
  );
}

const addsNothing = (preview: Preview) =>
  [...preview.shelves, ...preview.recipes].every((s) => s.already) && preview.settings.length === 0;

function Review(p: { pack: Pack; apply: () => void; back: () => void }) {
  const t = useTexts();
  const doc = useDoc() ?? {};
  const preview = previewPack(doc, p.pack);
  const nothing = addsNothing(preview);
  return (
    <ShModal
      title={t("setup_wizard_title")}
      size="full"
      strip={<Steps step="review" />}
      onCancel={p.back}
      onConfirm={nothing ? undefined : p.apply}
      confirmHint={t("setup_apply")}
      closeModal={p.back}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" onActivate={p.back}>
            {t("setup_back")}
          </ShButton>
          <ShButton shape="wide" variant="primary" disabled={nothing} onActivate={p.apply}>
            {t("setup_apply")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <div className="ds-assistant-hero">
        <PackIcon pack={p.pack} size={30} />
        <div className="ds-assistant-hero__title">{t(`setup_pack_${p.pack.id}_title`)}</div>
        <div className="ds-assistant-hero__desc">{t(`setup_pack_${p.pack.id}_desc`)}</div>
      </div>
      <Counts preview={preview} />
      {nothing ? <div className="ds-page-hint">{t("setup_nothing_to_add")}</div> : null}
      <div className="ds-page-hint">{t("setup_preview_title")}</div>
      <PreviewRows preview={preview} />
    </ShModal>
  );
}

function Done(p: { undo: () => void; close: () => void }) {
  const t = useTexts();
  return (
    <ShModal
      title={t("setup_wizard_title")}
      size="full"
      strip={<Steps step="done" />}
      onCancel={p.close}
      closeModal={p.close}
      actions={
        <ShButton shape="wide" onActivate={p.close}>
          {t("close")}
        </ShButton>
      }
    >
      <div className="ds-assistant-hero">
        <CheckIcon size={36} color="currentColor" />
        <div className="ds-assistant-hero__title">{t("setup_done_title")}</div>
        <div className="ds-assistant-hero__desc">{t("setup_done_body")}</div>
      </div>
      <ShButtonSet fill>
        <ShButton
          icon={<RestoreIcon size={14} />}
          okLabel={t("setup_revert_last")}
          onActivate={p.undo}
        >
          {t("setup_undo")}
        </ShButton>
      </ShButtonSet>
    </ShModal>
  );
}

function Assistant({ close }: { close: () => void }) {
  const screen = useScreen();
  const { facade } = screen;
  const t = useTexts();
  const [step, setStep] = useState<Step>("choose");
  const [pack, setPack] = useState<Pack>();
  const undo = async () => {
    if (await facade.packs.undo()) toast(screen, "reset", t("setup_reverted_toast"), "shelves");
    close();
  };
  const apply = async () => {
    if (!pack) return;
    if (await facade.packs.apply(pack.id, titlesFor(t))) {
      toast(screen, "success", t("setup_applied_toast"), "shelves");
      await facade.packs.markSeen("setupWizardSeen");
    }
    setStep("done");
  };
  if (step === "review" && pack)
    return <Review pack={pack} apply={() => void apply()} back={() => setStep("choose")} />;
  if (step === "done") return <Done undo={() => void undo()} close={close} />;
  return (
    <Choose
      pick={(picked) => {
        setPack(picked);
        setStep("review");
      }}
      undo={() => void undo()}
      close={close}
    />
  );
}

export function openAssistant(screen: Screen): void {
  screen.open((close) => <Assistant close={close} />);
}

const TOUR: readonly (readonly [string, Glyph | undefined])[][] = [
  [["welcome", undefined]],
  [
    ["shelves", StackIcon],
    ["smart", SparkleIcon],
  ],
  [
    ["filters", FunnelIcon],
    ["customization", WandIcon],
  ],
  [
    ["layout", MonitorIcon],
    ["shortcuts", GamepadIcon],
  ],
  [
    ["search", SearchIcon],
    ["sidenav", SideNavIcon],
  ],
  [
    ["profiles", TargetIcon],
    ["online", OnlineIcon],
  ],
  [
    ["stats", SlidersIcon],
    ["extras", ClockIcon],
  ],
  [["tools", ToolsIcon]],
];
// Their texts name other parties, so the edition gives them.
const EDITION_TEXTS = new Set(["layout", "tools"]);

function TourStep(p: { step: string; Icon?: Glyph }) {
  const { facade, places } = useScreen();
  const t = useTexts();
  const body = EDITION_TEXTS.has(p.step)
    ? places.tourText?.(facade, p.step)
    : t(`showcase_${p.step}_body`);
  return (
    <div className="ds-tour-step">
      {p.Icon ? (
        <span className="ds-tour-step__icon">
          <p.Icon size={26} />
        </span>
      ) : (
        <DeckShelvesWordmark width={220} />
      )}
      <div className="ds-tour-step__title">{t(`showcase_${p.step}_title`)}</div>
      {body ? <div className="ds-tour-step__body">{body}</div> : null}
    </div>
  );
}

function TourButtons(p: { at: number; go: (at: number) => void; next: () => void }) {
  const t = useTexts();
  const last = p.at === TOUR.length;
  return (
    <ShButtonSet fill>
      {last ? null : (
        <ShButton shape="wide" onActivate={() => p.go(TOUR.length)}>
          {t("showcase_skip")}
        </ShButton>
      )}
      {p.at > 0 ? (
        <ShButton shape="wide" onActivate={() => p.go(p.at - 1)}>
          {t("showcase_back")}
        </ShButton>
      ) : null}
      <ShButton shape="wide" variant="primary" onActivate={p.next}>
        {last ? t("showcase_finish") : t("showcase_next")}
      </ShButton>
    </ShButtonSet>
  );
}

// The last screen: the first run offers how to start, a later visit only closes.
function TourFinal(p: { firstRun: boolean; choose: (then?: () => void) => void }) {
  const screen = useScreen();
  const t = useTexts();
  const { packs } = screen.facade;
  return (
    <div className="ds-tour-final">
      <div className="ds-tour-step__body">{t("showcase_final_body")}</div>
      {p.firstRun ? (
        <>
          <ShButton onActivate={() => p.choose(() => openAssistant(screen))}>
            {t("showcase_choice_configure")}
          </ShButton>
          <ShButton
            onActivate={() => p.choose(() => void packs.addDefaults((tpl) => t(tpl.title)))}
          >
            {t("showcase_choice_default")}
          </ShButton>
        </>
      ) : null}
      <ShButton onActivate={() => p.choose()}>{t("showcase_choice_scratch")}</ShButton>
    </div>
  );
}

function Tour(p: { close: () => void; firstRun: boolean }) {
  const { facade } = useScreen();
  const t = useTexts();
  const [at, setAt] = useState(0);
  const last = at === TOUR.length;
  const end = () => {
    if (p.firstRun) void facade.packs.markSeen("showcaseSeen");
    p.close();
  };
  const next = () => (last ? end() : setAt(at + 1));
  const choose = (then?: () => void) => {
    end();
    then?.();
  };
  return (
    <ShModal
      title={last ? t("showcase_final_title") : ""}
      onCancel={last ? end : () => setAt(TOUR.length)}
      onConfirm={next}
      confirmHint={last ? t("showcase_finish") : t("showcase_next")}
      closeModal={end}
      actions={<TourButtons at={at} go={setAt} next={next} />}
    >
      {last ? (
        <TourFinal firstRun={p.firstRun} choose={choose} />
      ) : (
        TOUR[at]?.map(([step, Icon]) => <TourStep key={step} step={step} Icon={Icon} />)
      )}
      <div className="ds-tour-progress">
        <ShSlideStrip count={SCREENS.length} index={at} variant="dots" />
        <span>{t("showcase_progress", { current: at + 1, total: SCREENS.length })}</span>
      </div>
    </ShModal>
  );
}

// One dot per screen: the tour's, then the last one with the choices.
const SCREENS = [...TOUR.map((steps) => steps.map(([step]) => step).join("-")), "final"];

// By the activation's facade, which every surface's screen shares.
const touring = new WeakSet<Presentation>();

/** The tour again, without the first run's choices. */
export function openTour(screen: Screen): void {
  screen.open((close) => <Tour close={close} firstRun={false} />);
}

/** Opens the tour once per activation, when the first document read has not seen it. */
export function useFirstRunTour(): void {
  const screen = useScreen();
  const doc = useDoc();
  useEffect(() => {
    if (!doc || doc.showcaseSeen === true || touring.has(screen.facade)) return;
    touring.add(screen.facade);
    screen.open((close) => <Tour close={close} firstRun />);
  }, [screen, doc]);
}
