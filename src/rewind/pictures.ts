// The recap's pictures, saved as PNG files in the user's pictures folder through the backend.
import type { BackendPort } from "../ports";

export const PICTURE_METHOD = "save_picture";

/** The three shapes a picture takes, in pixels. */
export const PICTURE_FORMATS = {
  story: { ratio: "9:16", width: 1080, height: 1920 },
  square: { ratio: "1:1", width: 1080, height: 1080 },
  wide: { ratio: "16:9", width: 1920, height: 1080 },
} as const;

export type PictureFormat = keyof typeof PICTURE_FORMATS;

// What no file name takes on the systems the editions run on.
const UNSAFE = /[\\/:*?"<>|]/g;

/** "Deck Shelves Rewind 2027 - Most used shelves.png". */
export function pictureName(year: number, card: string): string {
  const named = card.replace(UNSAFE, "-").replace(/\s+/g, " ").trim().slice(0, 80);
  return `Deck Shelves Rewind ${year} - ${named || year}.png`;
}

interface Saved {
  readonly ok?: unknown;
  readonly name?: unknown;
}

export function rewindPictures(backend: BackendPort | undefined) {
  let offered: Promise<boolean> | undefined;
  return {
    /** Whether the backend saves pictures, asked once. Asked with nothing to save, the method
     *  answers without writing; a backend without it refuses the call. */
    offered(): Promise<boolean> {
      offered ??= backend
        ? backend.call(PICTURE_METHOD, {}).then(
            () => true,
            () => false,
          )
        : Promise.resolve(false);
      return offered;
    },
    /** Saves a PNG given in base64; the name it was saved under, none when nothing was written. */
    async save(name: string, png: string): Promise<string | undefined> {
      const answer = (await backend
        ?.call(PICTURE_METHOD, { name, data: png })
        .catch(() => undefined)) as Saved | undefined;
      return answer?.ok === true && typeof answer.name === "string" ? answer.name : undefined;
    },
  };
}

export type RewindPictures = ReturnType<typeof rewindPictures>;
