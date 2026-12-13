// The archive of an edition: every card of the recap at once, wide or tall, to look through at
// leisure, with the edition's own actions on top. A card plays the story from itself and saves
// itself as a picture; the edition is read from the archive once per opening.
import type { AccountScope } from "@deck-shelves/api";
import { ShButton, ShFocusable } from "@shelveslabs/ui";
import { useEffect, useRef, useState } from "react";
import type { ToastKind } from "../../ports";
import { confirmAction } from "../dialogs";
import { type Screen, useScreen, useTexts } from "../screen";
import { toast } from "../toast";
import { RewindCard } from "./card";
import { openExport } from "./export";
import {
  type Asked,
  type Held,
  heldOf,
  useOffered,
  useOrientation,
  useWording,
  type Which,
} from "./held";
import { partialText, periodText, scopesOf, type Wording } from "./figures";
import { OrientationSwitch, openStory } from "./story";
import { type Orientation, type Slide, slidesOf } from "./views";

// The edition as the archive holds it: undefined while read, null when there is none.
function useEdition(year: Asked, which: Which, version: number) {
  const { facade } = useScreen();
  const [held, setHeld] = useState<Held | null>();
  useEffect(() => {
    let live = true;
    void heldOf(facade, year, which).then((found) => live && setHeld(found));
    return () => {
      live = false;
    };
  }, [facade, year, which, version]);
  return held;
}

// A done action's toast, or the failure's.
function tell(screen: Screen, ok: boolean, kind: ToastKind, done: string, year: number) {
  const t = screen.texts.current();
  toast(screen, ok ? kind : "error", t(ok ? done : "rewind_failed", { year }));
  return ok;
}

async function regenerate(screen: Screen, year: number, reread: () => void) {
  const ok = await screen.facade.rewind.regenerate(year);
  if (tell(screen, ok, "success", "rewind_regenerated", year)) reread();
}

async function remove(screen: Screen, year: number) {
  const ok = await screen.facade.rewind.remove(year);
  if (tell(screen, ok, "delete", "rewind_removed", year)) screen.edition.pages?.back();
}

function confirmRemove(screen: Screen, year: number) {
  const t = screen.texts.current();
  confirmAction(screen, {
    title: t("rewind_remove"),
    body: t("rewind_remove_confirm", { year }),
    okText: t("remove"),
    cancelText: t("cancel"),
    destructive: true,
    onConfirm: () => void remove(screen, year),
  });
}

interface Shown {
  readonly held: Held;
  readonly which: Which;
  setWhich(which: Which): void;
  reread(): void;
}

// Playing the story, the layout, the other revision, generating again and removing the edition.
function Actions(p: Shown & { orientation: Orientation; setOrientation(next: Orientation): void }) {
  const screen = useScreen();
  const t = useTexts();
  const { year } = p.held.edition;
  const other = p.which === "newest" ? "original" : "newest";
  return (
    <ShFocusable className="ds-rewind-archive__actions" flow="horizontal">
      <ShButton variant="primary" onActivate={() => openStory(screen, p.held)}>
        {t("rewind_play")}
      </ShButton>
      <OrientationSwitch value={p.orientation} onChange={p.setOrientation} />
      {p.held.original ? (
        <ShButton onActivate={() => p.setWhich(other)}>
          {t(other === "original" ? "rewind_show_original" : "rewind_show_newest")}
        </ShButton>
      ) : null}
      <ShButton onActivate={() => void regenerate(screen, year, p.reread)}>
        {t("rewind_regenerate")}
      </ShButton>
      <ShButton onActivate={() => confirmRemove(screen, year)}>{t("rewind_remove")}</ShButton>
    </ShFocusable>
  );
}

const otherScope = (scope: AccountScope): AccountScope =>
  scope === "device" ? "signed-in" : "device";

type ItemProps = {
  w: Wording;
  slide: Slide;
  at: number;
  held: Held;
  orientation: Orientation;
  offered: boolean;
};

// Y saves the card as a picture, where the device can.
function useSave(p: ItemProps, scope: AccountScope) {
  const screen = useScreen();
  const t = useTexts();
  if (!p.offered) return {};
  const asked = { w: p.w, slide: p.slide, scope, orientation: p.orientation };
  return { onOptions: () => openExport(screen, asked), optionsLabel: t("rewind_export") };
}

// X switches a provider's card between the account and the device, when it answers both.
function useScopeSwitch(slide: Slide) {
  const t = useTexts();
  const [scope, setScope] = useState<AccountScope>("signed-in");
  if (slide.kind !== "card" || scopesOf(slide.card).length < 2) return { scope };
  const label = t(scope === "device" ? "rewind_this_account" : "rewind_all_accounts");
  return { scope, onSecondary: () => setScope(otherScope), secondaryLabel: label };
}

// One card of the gallery, a stop of its own: A plays the story from it.
function Item(p: ItemProps) {
  const screen = useScreen();
  const t = useTexts();
  const { scope, ...switcher } = useScopeSwitch(p.slide);
  return (
    <ShFocusable
      className="ds-rewind-archive__item"
      focusable
      onActivate={() => openStory(screen, p.held, p.at)}
      okLabel={t("rewind_play")}
      {...useSave(p, scope)}
      {...switcher}
    >
      <RewindCard w={p.w} slide={p.slide} orientation={p.orientation} scope={scope} />
    </ShFocusable>
  );
}

// The summary leads, as the edition at a glance; the chapters follow in their order.
const galleryOf = (slides: readonly Slide[]) =>
  slides
    .map((slide, at) => ({ slide, at }))
    .sort((a, b) => Number(b.slide.kind === "summary") - Number(a.slide.kind === "summary"));

function Archive(p: Shown) {
  const t = useTexts();
  const w = useWording(p.held.edition);
  const offered = useOffered();
  const root = useRef<HTMLDivElement>(null);
  const [orientation, setOrientation] = useOrientation(root);
  const partial = partialText(w);
  return (
    <div ref={root} className="ds-rewind-archive" data-rw-orientation={orientation}>
      <header className="ds-rewind-archive__head">
        <h1 className="ds-rewind-archive__title">
          {t("rewind_title", { year: p.held.edition.year })}
        </h1>
        <p className="ds-rewind-archive__period">{partial ?? periodText(w)}</p>
        <Actions {...p} orientation={orientation} setOrientation={setOrientation} />
      </header>
      <div className="ds-rewind-archive__gallery">
        {galleryOf(slidesOf(p.held.edition)).map(({ slide, at }) => (
          <Item
            key={at}
            w={w}
            slide={slide}
            at={at}
            held={p.held}
            orientation={orientation}
            offered={offered}
          />
        ))}
      </div>
    </div>
  );
}

/** The archive of a year's edition, the newest one's when none is asked. */
export function RewindPage({ year }: { year?: Asked }) {
  const t = useTexts();
  const [which, setWhich] = useState<Which>("newest");
  const [version, setVersion] = useState(0);
  const held = useEdition(year, which, version);
  if (held === undefined) return <div className="ds-loading">{t("loading")}</div>;
  if (held === null) return <div className="ds-page-hint">{t("rewind_failed")}</div>;
  const { edition } = held;
  return (
    <Archive
      key={`${edition.year}:${edition.revision}:${which}`}
      held={held}
      which={which}
      setWhich={setWhich}
      reread={() => setVersion((v) => v + 1)}
    />
  );
}
