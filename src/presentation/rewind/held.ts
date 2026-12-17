// The edition the story and the archive draw, read from the archive once per opening, and what
// both share: the user's words, the layout they are drawn in, and whether pictures can be saved.
import { useEffect, useState } from "react";
import type { Edition } from "../../rewind/edition";
import { PREVIEW } from "../pages/page";
import type { Presentation } from "../facade";
import { useScreen, useTexts } from "../screen";
import type { Wording } from "./figures";
import type { Orientation } from "./views";

export type Which = "newest" | "original";

export interface Held {
  readonly edition: Edition;
  /** Whether a first final edition is kept beside the newest. */
  readonly original: boolean;
  /** The developer's preview, which the archive does not hold. */
  readonly preview?: boolean;
}

export type Asked = number | typeof PREVIEW | undefined;

const previewHeld = (facade: Presentation): Held | null => {
  const edition = facade.rewind.previewed();
  return edition ? { edition, original: false, preview: true } : null;
};

// The edition asked for, the newest without a year; opened, it is no longer new.
async function archived(facade: Presentation, year: number | undefined, which: Which) {
  const entries = await facade.rewind.editions();
  const entry = year === undefined ? entries[0] : entries.find((e) => e.year === year);
  const edition = entry && (await facade.rewind.read(entry.year, which));
  if (!edition || !entry) return null;
  void facade.rewind.seen(edition.year);
  return { edition, original: entry.original };
}

/** The edition asked for, or the preview; null when there is none. */
export const heldOf = (facade: Presentation, year: Asked, which: Which = "newest") =>
  year === PREVIEW ? Promise.resolve(previewHeld(facade)) : archived(facade, year, which);

/** The locale the numbers and dates follow. */
export function useLocale(): string {
  const { facade } = useScreen();
  return facade.ports.environment?.locale?.current() || "en-US";
}

export function useWording(edition: Edition): Wording {
  return { t: useTexts(), locale: useLocale(), edition };
}

export function useOffered(): boolean {
  const { facade } = useScreen();
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    let live = true;
    void facade.rewind.pictures.offered().then((yes) => live && setOffered(yes));
    return () => {
      live = false;
    };
  }, [facade]);
  return offered;
}

/** The layout an opening draws in: wide until the user switches it, which lasts until it closes. */
export const useOrientation = () => useState<Orientation>("horizontal");
