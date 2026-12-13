import { afterEach, describe, expect, it, vi } from "vitest";
import { copyImage } from "../../src/presentation/clipboard";

const canvasGiving = (blob: Blob | null) =>
  ({ toBlob: (done: (b: Blob | null) => void) => done(blob) }) as unknown as HTMLCanvasElement;

afterEach(() => vi.unstubAllGlobals());

describe("copying a picture", () => {
  it("puts the canvas in the clipboard as a PNG", async () => {
    const write = vi.fn(async () => {});
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly items: Record<string, Blob>) {}
      },
    );
    vi.stubGlobal("navigator", { clipboard: { write } });
    expect(await copyImage(canvasGiving(new Blob(["png"], { type: "image/png" })))).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("says no where the page holds no images, or the canvas cannot be read", async () => {
    vi.stubGlobal("ClipboardItem", undefined);
    expect(await copyImage(canvasGiving(new Blob(["png"])))).toBe(false);
    vi.stubGlobal("ClipboardItem", class {});
    vi.stubGlobal("navigator", { clipboard: { write: async () => {} } });
    expect(await copyImage(canvasGiving(null))).toBe(false);
  });
});
