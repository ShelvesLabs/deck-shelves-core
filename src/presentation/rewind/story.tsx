// The recap as a story over the screen the user was on: one card at a time in a modal, wide, tall
// or square, with the strip of the cards in its top line. R2 turns the layout to the next and L2 to
// the one before, from any card, on the card shown; X on the last card makes the year's shelf, then
// edits it.
import type { AccountScope } from "@deck-shelves/api";
import {
  focusElement,
  ShFocusable,
  ShModal,
  type ShPress,
  ShSegmented,
  useSh,
} from "@shelveslabs/ui";
import { ShSlides } from "@shelveslabs/ui/slides";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useDoc } from "../pages/page";
import { type Screen, useScreen, useTexts } from "../screen";
import { RewindCard } from "./card";
import { openExport } from "./export";
import { type Held, useOffered, useOrientation, useWording } from "./held";
import { scopesOf } from "./figures";
import { ORIENTATIONS, type Orientation, type Slide, slidesOf, turnedFrom } from "./views";
import { useYearShelf } from "./year-shelf";

const LAYOUT_TEXTS: Readonly<Record<Orientation, string>> = {
  horizontal: "rewind_horizontal",
  vertical: "rewind_vertical",
  square: "rewind_square",
};

export function OrientationSwitch(p: {
  value: Orientation;
  onChange: (next: Orientation) => void;
}) {
  const t = useTexts();
  return (
    <ShSegmented
      ariaLabel={t("rewind_orientation")}
      value={p.value}
      onChange={p.onChange}
      options={ORIENTATIONS.map((value) => ({ value, label: t(LAYOUT_TEXTS[value]) }))}
    />
  );
}

export function ScopeSwitch(p: { scope: AccountScope; onChange: (scope: AccountScope) => void }) {
  const t = useTexts();
  return (
    <ShSegmented
      ariaLabel={t("rewind_all_accounts")}
      value={p.scope}
      onChange={p.onChange}
      options={[
        { value: "signed-in", label: t("rewind_this_account") },
        { value: "device", label: t("rewind_all_accounts") },
      ]}
    />
  );
}

const TURNS: Readonly<Record<string, 1 | -1>> = { TRIGGER_RIGHT: 1, TRIGGER_LEFT: -1 };

// R2 turns the story to the next layout and L2 to the one before, wrapping; L1 and R1 are
// left to the slides.
function useTurn(orientation: Orientation, setOrientation: (next: Orientation) => void) {
  const t = useTexts();
  const onPress = (press: ShPress) => {
    const way = TURNS[press.button];
    if (way === undefined) return false;
    setOrientation(turnedFrom(orientation, way));
    return true;
  };
  // One text for both triggers, so the client's footer shows one hint for the two of them.
  const label = t("rewind_switch");
  return { onPress, hints: { TRIGGER_LEFT: label, TRIGGER_RIGHT: label } };
}

const twoScopes = (slide: Slide) => slide.kind === "card" && scopesOf(slide.card).length > 1;

interface StoryProps {
  readonly held: Held;
  readonly start: number;
  readonly close: () => void;
}

interface TopLine {
  readonly slide: Slide;
  readonly scope: AccountScope;
  readonly setScope: (scope: AccountScope) => void;
}

// The top line holds only what a card asks for: the accounts on a card that has two.
function topActions(p: TopLine): ReactNode {
  return twoScopes(p.slide) ? <ScopeSwitch scope={p.scope} onChange={p.setScope} /> : undefined;
}

function Story({ held, start, close }: StoryProps) {
  const screen = useScreen();
  const t = useTexts();
  const doc = useDoc();
  const { ui } = useSh();
  const w = useWording(held.edition);
  const offered = useOffered();
  const root = useRef<HTMLElement>(null);
  const [orientation, setOrientation] = useOrientation();
  const turn = useTurn(orientation, setOrientation);
  const shelf = useYearShelf(w, close);
  const slides = slidesOf(held.edition);
  const last = slides.length - 1;
  const [index, setIndex] = useState(Math.min(start, last));
  const [scope, setScope] = useState<AccountScope>("signed-in");
  useEffect(() => {
    focusElement(ui, root.current);
  }, []);
  const slide = slides[index] as Slide;
  const atEnd = index === last;
  return (
    <ShModal
      size="full"
      title={t("rewind_title", { year: held.edition.year })}
      onCancel={close}
      closeModal={close}
    >
      <ShFocusable
        className="ds-rewind-story"
        data-rw-orientation={orientation}
        onSecondary={atEnd ? shelf?.act : undefined}
        secondaryLabel={atEnd ? shelf?.label : undefined}
        {...turn}
      >
        <ShSlides
          count={slides.length}
          index={index}
          onIndexChange={setIndex}
          label={t("rewind_title", { year: held.edition.year })}
          positionText={t("rewind_position", { at: index + 1, total: slides.length })}
          actions={topActions({ slide, scope, setScope })}
          onCancel={close}
          onOptions={
            offered ? () => openExport(screen, { w, slide, scope, orientation }) : undefined
          }
          optionsLabel={offered ? t("save") : undefined}
          okLabel={t("rewind_next")}
          onPress={turn.onPress}
          reducedMotion={doc?.rewindReducedMotion === true}
          elementRef={root}
        >
          <RewindCard w={w} slide={slide} orientation={orientation} scope={scope} />
        </ShSlides>
      </ShFocusable>
    </ShModal>
  );
}

/** Opens the story of an edition held, from its first card or the one asked. */
export function openStory(screen: Screen, held: Held, start = 0): void {
  screen.open((close) => <Story held={held} start={start} close={close} />);
}
