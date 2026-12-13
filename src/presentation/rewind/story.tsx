// The recap as a story over the screen the user was on: one card at a time in a modal, wide or
// tall as the screen is, with the strip of the cards, the layout switch and Skip in its top line.
// R2 switches the layout from anywhere in the story, on the card shown.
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

// R2 turns the story to the other layout, named in the footer.
function useTurn(orientation: Orientation, setOrientation: (next: Orientation) => void) {
  const t = useTexts();
  const next = other(orientation);
  const onPress = (press: ShPress) => {
    if (press.button !== "TRIGGER_RIGHT") return false;
    setOrientation(next);
    return true;
  };
  const label = t(next === "vertical" ? "rewind_vertical" : "rewind_horizontal");
  return { onPress, hints: { TRIGGER_RIGHT: label } };
}

const twoScopes = (slide: Slide) => slide.kind === "card" && scopesOf(slide.card).length > 1;

interface StoryProps {
  readonly held: Held;
  readonly start: number;
  readonly close: () => void;
}

// The last card leads to the archive, where the edition's own actions are, unless this is the
// developer's preview, which the archive does not hold.
function EndAction({ held, close }: Pick<StoryProps, "held" | "close">) {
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

function Story({ held, start, close }: StoryProps) {
  const screen = useScreen();
  const t = useTexts();
  const doc = useDoc();
  const { ui } = useSh();
  const w = useWording(held.edition);
  const offered = useOffered();
  const root = useRef<HTMLElement>(null);
  const [orientation, setOrientation] = useOrientation(root);
  const turn = useTurn(orientation, setOrientation);
  const slides = slidesOf(held.edition);
  const last = slides.length - 1;
  const [index, setIndex] = useState(Math.min(start, last));
  const [scope, setScope] = useState<AccountScope>("signed-in");
  useEffect(() => {
    focusElement(ui, root.current);
  }, []);
  const slide = slides[index] as Slide;
  const actions: ReactNode = (
    <>
      {twoScopes(slide) ? <ScopeSwitch scope={scope} onChange={setScope} /> : null}
      <OrientationSwitch value={orientation} onChange={setOrientation} />
      {index < last ? (
        <ShButton onActivate={() => setIndex(last)}>{t("rewind_skip")}</ShButton>
      ) : (
        <EndAction held={held} close={close} />
      )}
    </>
  );
  return (
    <ShModal
      size="full"
      title={t("rewind_title", { year: held.edition.year })}
      onCancel={close}
      closeModal={close}
    >
      <ShFocusable className="ds-rewind-story" data-rw-orientation={orientation} {...turn}>
        <ShSlides
          count={slides.length}
          index={index}
          onIndexChange={setIndex}
          label={t("rewind_title", { year: held.edition.year })}
          positionText={t("rewind_position", { at: index + 1, total: slides.length })}
          actions={actions}
          onCancel={close}
          onOptions={
            offered ? () => openExport(screen, { w, slide, scope, orientation }) : undefined
          }
          optionsLabel={offered ? t("rewind_export") : undefined}
          okLabel={t("rewind_next")}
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
