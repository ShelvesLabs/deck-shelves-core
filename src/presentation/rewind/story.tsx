// The recap as a story over the screen the user was on: one card at a time in a modal, wide or
// tall, with the strip of the cards in its top line. L1 and L2 switch the layout from any card, on
// the card shown; X on the last card makes the year's shelf, then edits it.
import type { AccountScope } from "@deck-shelves/api";
import {
  focusElement,
  ShButton,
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
import { type Orientation, type Slide, slidesOf } from "./views";
import { useYearShelf } from "./year-shelf";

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
      options={[
        { value: "horizontal", label: t("rewind_horizontal") },
        { value: "vertical", label: t("rewind_vertical") },
      ]}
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

const other = (orientation: Orientation): Orientation =>
  orientation === "horizontal" ? "vertical" : "horizontal";

const TURNS: ReadonlySet<string> = new Set(["BUMPER_LEFT", "TRIGGER_LEFT"]);

// L1 and L2 turn the story to the other layout, named in the footer.
function useTurn(orientation: Orientation, setOrientation: (next: Orientation) => void) {
  const t = useTexts();
  const next = other(orientation);
  const onPress = (press: ShPress) => {
    if (!TURNS.has(press.button)) return false;
    setOrientation(next);
    return true;
  };
  const label = t(next === "vertical" ? "rewind_vertical" : "rewind_horizontal");
  return { onPress, hints: { BUMPER_LEFT: label, TRIGGER_LEFT: label } };
}

const twoScopes = (slide: Slide) => slide.kind === "card" && scopesOf(slide.card).length > 1;

interface StoryProps {
  readonly held: Held;
  readonly start: number;
  readonly close: () => void;
}

// The last card leads to the archive, where the edition's own actions are, unless this is the
// developer's preview, which the archive does not hold.
function useArchiveButton({ held, close }: Pick<StoryProps, "held" | "close">): ReactNode {
  const screen = useScreen();
  const t = useTexts();
  const { pages } = screen.edition;
  if (held.preview || !pages) return null;
  const archive = () => {
    close();
    pages.open("rewind", String(held.edition.year));
  };
  return <ShButton onActivate={archive}>{t("rewind_open_archive")}</ShButton>;
}

interface TopLine {
  readonly slide: Slide;
  readonly scope: AccountScope;
  readonly setScope: (scope: AccountScope) => void;
  readonly end: ReactNode;
}

// The top line holds only what a card asks for: the accounts on a card that has two, the archive
// on the last one.
function topActions(p: TopLine): ReactNode {
  const scopes = twoScopes(p.slide) ? <ScopeSwitch scope={p.scope} onChange={p.setScope} /> : null;
  if (!scopes && !p.end) return undefined;
  return (
    <>
      {scopes}
      {p.end}
    </>
  );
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
  const archive = useArchiveButton({ held, close });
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
        onSecondary={atEnd ? shelf.run : undefined}
        secondaryLabel={atEnd ? shelf.label : undefined}
        {...turn}
      >
        <ShSlides
          count={slides.length}
          index={index}
          onIndexChange={setIndex}
          label={t("rewind_title", { year: held.edition.year })}
          positionText={t("rewind_position", { at: index + 1, total: slides.length })}
          actions={topActions({ slide, scope, setScope, end: atEnd ? archive : null })}
          onCancel={close}
          onOptions={
            offered ? () => openExport(screen, { w, slide, scope, orientation }) : undefined
          }
          optionsLabel={offered ? t("rewind_export") : undefined}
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
