// A game's art as the recap uses it: the first of its addresses that loads, and a tone taken from
// it to tint the card about that game. The tone's hue is the mean angle of the art's hues, each
// counted by how colourful its pixel is, at a lightness that reads on the card's dark ground; art
// the page may not read back gives none, and the card keeps the accent. Both are worked out once
// per address.

const SIDE = 12;
const LIGHTNESS = 64;

const loaded = new Map<string, Promise<string | undefined>>();
const tones = new Map<string, Promise<string | undefined>>();

const at = (pixels: ArrayLike<number>, i: number) => pixels[i] ?? 0;

function hueOf(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  if (chroma === 0) return 0;
  if (max === r) return (((g - b) / chroma + 6) % 6) * 60;
  return max === g ? ((b - r) / chroma + 2) * 60 : ((r - g) / chroma + 4) * 60;
}

interface Mix {
  readonly x: number;
  readonly y: number;
  readonly chroma: number;
  readonly light: number;
}

const EMPTY: Mix = { x: 0, y: 0, chroma: 0, light: 0 };

function mixed(mix: Mix, r: number, g: number, b: number): Mix {
  const top = Math.max(r, g, b);
  const chroma = top - Math.min(r, g, b);
  const angle = (hueOf(r, g, b) * Math.PI) / 180;
  return {
    x: mix.x + chroma * Math.cos(angle),
    y: mix.y + chroma * Math.sin(angle),
    chroma: mix.chroma + chroma,
    light: mix.light + top,
  };
}

function hslOf(mix: Mix): string | undefined {
  if (mix.chroma === 0) return undefined;
  const hue = ((Math.atan2(mix.y, mix.x) * 180) / Math.PI + 360) % 360;
  const saturation = Math.min(85, Math.max(40, (mix.chroma / mix.light) * 100));
  return `hsl(${Math.round(hue) % 360}, ${Math.round(saturation)}%, ${LIGHTNESS}%)`;
}

/** The art's hue at a readable lightness; none for a gray picture. */
export function toneOf(pixels: ArrayLike<number>): string | undefined {
  let mix = EMPTY;
  const count = Math.floor(pixels.length / 4);
  for (let pixel = 0; pixel < count; pixel++) {
    const i = pixel * 4;
    mix = mixed(mix, at(pixels, i), at(pixels, i + 1), at(pixels, i + 2));
  }
  return hslOf(mix);
}

function image(src: string, readBack: boolean): Promise<HTMLImageElement | undefined> {
  return new Promise((resolve) => {
    const picture = new Image();
    // Read back, art served without leave would keep the canvas from being read.
    if (readBack) picture.crossOrigin = "anonymous";
    picture.onload = () => resolve(picture);
    picture.onerror = () => resolve(undefined);
    picture.src = src;
  });
}

async function firstOf(addresses: readonly string[]): Promise<string | undefined> {
  for (const src of addresses) if (await image(src, false)) return src;
  return undefined;
}

/** Of a game's addresses, the earliest one the page can load. */
export function firstLoaded(addresses: readonly string[]): Promise<string | undefined> {
  const key = addresses.join("\n");
  const known = loaded.get(key) ?? firstOf(addresses);
  loaded.set(key, known);
  return known;
}

function sampled(picture: HTMLImageElement | undefined): string | undefined {
  const context = picture && document.createElement("canvas").getContext("2d");
  if (!picture || !context) return undefined;
  try {
    context.drawImage(picture, 0, 0, SIDE, SIDE);
    return toneOf(context.getImageData(0, 0, SIDE, SIDE).data);
  } catch {
    return undefined;
  }
}

/** The tone of the art at an address; none when it cannot be read. */
export function artTone(src: string): Promise<string | undefined> {
  const known = tones.get(src) ?? image(src, true).then(sampled);
  tones.set(src, known);
  return known;
}
