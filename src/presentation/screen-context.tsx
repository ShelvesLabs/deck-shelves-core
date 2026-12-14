// The screen a component draws in, and the hooks that read its facade, images and texts.
import { createContext, useContext, useSyncExternalStore } from "react";
import type { ShSectionMemory } from "@shelveslabs/ui";
import type { Reading } from "./facade";
import { localImages } from "./images";
import type { Screen } from "./screen";
import type { Translate } from "./texts";

export const ScreenContext = createContext<Screen | undefined>(undefined);

export function useScreen(): Screen {
  const screen = useContext(ScreenContext);
  if (!screen) throw new Error("a Deck Shelves screen drawn outside its surface");
  return screen;
}

export function useReading<T>(reading: Reading<T>): T {
  return useSyncExternalStore(reading.subscribe, reading.current, reading.current);
}

/** Whether a kept section is open now: as the user left it, else as it opens by default. */
export function useKeptOpen(memory: ShSectionMemory, id: string, byDefault: boolean): boolean {
  const read = () => memory.isOpen(id);
  return useSyncExternalStore(memory.subscribe, read, read) ?? byDefault;
}

const NO_IMAGES = localImages(undefined);

/** What to draw for a stored image, drawn again when a read arrives; outside a screen, an address
 *  only. */
export function useImage(value: string | undefined): string | undefined {
  const images = useContext(ScreenContext)?.facade.images ?? NO_IMAGES;
  return useSyncExternalStore(images.subscribe, () => images.address(value));
}

/**
 * The translation function of the language showing, drawn again when the language or the plugins'
 * texts change. Call it inside a screen.
 */
export function useTexts(): Translate {
  const { texts } = useScreen();
  return useSyncExternalStore(texts.subscribe, texts.current, texts.current);
}
