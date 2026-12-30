// "Why is it here": the shelf resolved once for the game, each stage it met and, for a
// recommendation, what its provider said.
import type {
  ShelfExplanationCheck,
  ShelfExplanationStage,
  ShelfGameExplanation,
} from "@deck-shelves/api";
import { ShButton, ShButtonSet, ShKeyValue, type ShKeyValueItem, ShModal } from "@shelveslabs/ui";
import { useEffect, useState } from "react";
import type { Recommendation } from "../../recommendations/recommended";
import { type Screen, useScreen, useTexts } from "../screen";
import type { Translate } from "../texts";

type Told = ShelfGameExplanation | null | undefined;

const item = (key: string, label: string, value: string, note?: string): ShKeyValueItem => ({
  key,
  label,
  value,
  note,
  mono: false,
});

// A text the catalogs lack, as a stage a later version adds, reads as its id.
const known = (t: Translate, key: string, fallback: string) => {
  const text = t(key);
  return text === key ? fallback : text;
};

function checksNote(t: Translate, checks: readonly ShelfExplanationCheck[] = []) {
  if (checks.length === 0) return undefined;
  const met = checks.filter((c) => c.answer === true).length;
  const unknown = checks.filter((c) => c.answer === "unknown").length;
  const note = t("why_checks", { met, total: checks.length });
  return unknown ? `${note} · ${t("why_checks_unknown", { count: unknown })}` : note;
}

const stageItem = (t: Translate, s: ShelfExplanationStage, i: number) =>
  item(
    `stage-${i}`,
    known(t, `why_stage_${s.stage}`, s.stage),
    t(s.kept ? "why_stage_kept" : "why_stage_dropped"),
    checksNote(t, s.checks),
  );

function verdict(t: Translate, told: Told): string {
  if (told === undefined) return t("why_reading");
  if (told === null) return t("why_unknown");
  if (!told.included) return t("why_left_out");
  return t("why_shown", { place: (told.position ?? 0) + 1 });
}

/** The verdict, then each stage the game met. */
export function explanationItems(t: Translate, told: Told): ShKeyValueItem[] {
  const stages = told ? told.stages.map((s, i) => stageItem(t, s, i)) : [];
  return [item("verdict", t("why_verdict"), verdict(t, told)), ...stages];
}

/** What the provider said, the parts it gave. */
export function recommendationItems(t: Translate, r: Recommendation | undefined): ShKeyValueItem[] {
  if (!r) return [];
  const confidence = r.confidence && t(`recommendation_confidence_${r.confidence}`);
  return [
    item("from", t("recommendation_from"), r.from),
    r.reason && item("reason", t("recommendation_reason"), r.reason),
    r.provenance && item("provenance", t("recommendation_provenance"), r.provenance),
    confidence && item("confidence", t("recommendation_confidence"), confidence),
  ].filter((x): x is ShKeyValueItem => !!x);
}

function useExplanation(shelfId: string, appId: number): Told {
  const { facade } = useScreen();
  const [told, setTold] = useState<Told>(undefined);
  useEffect(() => {
    const stop = new AbortController();
    const settle = (answer: Told) => {
      if (!stop.signal.aborted) setTold(answer);
    };
    facade.explain(shelfId, appId, stop.signal).then(settle, () => settle(null));
    return () => stop.abort();
  }, [facade, shelfId, appId]);
  return told;
}

function WhyHere(p: { title: string; shelfId: string; appId: number; close: () => void }) {
  const { facade } = useScreen();
  const t = useTexts();
  const told = useExplanation(p.shelfId, p.appId);
  const items = [
    ...explanationItems(t, told),
    ...recommendationItems(t, facade.recommended.why(p.appId)),
  ];
  return (
    <ShModal
      title={p.title}
      onCancel={p.close}
      onConfirm={p.close}
      confirmHint={t("close")}
      closeModal={p.close}
      actions={
        <ShButtonSet fill>
          <ShButton shape="wide" variant="primary" onActivate={p.close}>
            {t("close")}
          </ShButton>
        </ShButtonSet>
      }
    >
      <ShKeyValue items={items} />
    </ShModal>
  );
}

/** Opens the explanation of a game on a shelf. */
export function openWhyHere(screen: Screen, shelfId: string, appId: number, name: string): void {
  const t = screen.texts.current();
  const title = name ? `${t("menu_why_here")} · ${name}` : t("menu_why_here");
  screen.facade.ports.navigation?.closeMenus();
  screen.open((close) => <WhyHere title={title} shelfId={shelfId} appId={appId} close={close} />);
}
