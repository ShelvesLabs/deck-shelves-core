// Draws a picture's plan on a canvas and reads it back as PNG. The picture leaves the screen, so it
// carries the client's own colors and the tone of its game rather than the theme's; a game's art is
// drawn once loaded, its initials on a plain tile until then or without it.
import { groundAt, type Mark, PICTURE_COLORS } from "./palette";
import type { Op, PicturePlan, Tone } from "./picture";

interface Colors {
  readonly ink: string;
  readonly tone: string;
}

const FONT = "system-ui, Arial, sans-serif";

const toneOf = (c: Colors, tone: Tone): string =>
  ({
    white: "#ffffff",
    soft: "rgba(255, 255, 255, 0.85)",
    dim: "rgba(255, 255, 255, 0.68)",
    tone: c.tone,
    veil: "rgba(255, 255, 255, 0.12)",
    track: "rgba(255, 255, 255, 0.18)",
    ink: c.ink,
  })[tone];

/** The art loaded so far, by the key of its place (`artKey`). */
export type Pictures = ReadonlyMap<string, HTMLImageElement>;

/** Which art an art place takes: the app's header, capsule or hero. */
export const artKey = (op: Extract<Op, { kind: "art" }>) => `${op.appId}:${op.look}`;

type Context = CanvasRenderingContext2D;

function ground(context: Context, plan: PicturePlan, c: Colors) {
  const fill = context.createLinearGradient(0, 0, plan.width * 0.4, plan.height);
  fill.addColorStop(0, PICTURE_COLORS.tile);
  fill.addColorStop(0.7, c.ink);
  context.fillStyle = fill;
  context.fillRect(0, 0, plan.width, plan.height);
  const tint = context.createRadialGradient(
    plan.width,
    0,
    0,
    plan.width,
    0,
    Math.max(plan.width, plan.height) * 0.7,
  );
  tint.addColorStop(0, c.tone);
  tint.addColorStop(1, "transparent");
  context.globalAlpha = 0.3;
  context.fillStyle = tint;
  context.fillRect(0, 0, plan.width, plan.height);
  context.globalAlpha = 1;
}

function emblem(context: Context, op: Extract<Op, { kind: "emblem" }>, c: Colors) {
  context.save();
  context.translate(op.x, op.y);
  context.scale(op.size / 100, op.size / 100);
  context.lineWidth = 3;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const mark of op.marks) paintMark(context, mark, c);
  context.restore();
}

function paintMark(context: Context, mark: Mark, c: Colors) {
  const path = new Path2D(mark.d);
  if (mark.paint === "line") {
    context.strokeStyle = "#ffffff";
    context.stroke(path);
    return;
  }
  context.fillStyle = mark.paint === "tone" ? c.tone : "rgba(255, 255, 255, 0.2)";
  context.fill(path);
}

type ArtOp = Extract<Op, { kind: "art" }>;

// The image cut to the place's shape from its middle, as a cover fills a box.
function cover(context: Context, image: HTMLImageElement, op: ArtOp) {
  const scale = Math.max(op.w / image.naturalWidth, op.h / image.naturalHeight) || 1;
  const [w, h] = [op.w / scale, op.h / scale];
  context.globalAlpha = op.alpha ?? 1;
  context.drawImage(
    image,
    (image.naturalWidth - w) / 2,
    (image.naturalHeight - h) / 2,
    w,
    h,
    op.x,
    op.y,
    op.w,
    op.h,
  );
  context.globalAlpha = 1;
}

// A hero that did not load leaves the ground as it is; any other place shows a plain tile.
function tile(context: Context, op: ArtOp, c: Colors) {
  if (op.look === "hero") return;
  context.fillStyle = "rgba(255, 255, 255, 0.14)";
  context.fillRect(op.x, op.y, op.w, op.h);
  if (!op.title) return;
  context.fillStyle = c.tone;
  context.font = `700 ${Math.round(op.h * (op.look === "tall" ? 0.18 : 0.4))}px ${FONT}`;
  context.textAlign = "center";
  context.fillText(op.title, op.x + op.w / 2, op.y + op.h / 2 - op.h * 0.1, op.w);
  context.textAlign = "start";
}

function turnAbout(context: Context, turn: NonNullable<ArtOp["turn"]>) {
  context.translate(turn.x, turn.y);
  context.rotate(turn.angle);
  context.translate(-turn.x, -turn.y);
}

// All four corners take the radius, or only the top two where the cover stands on a shelf.
function clipToRadius(context: Context, op: ArtOp, radius: number) {
  const bottom = op.topOnly ? 0 : radius;
  context.beginPath();
  context.roundRect(op.x, op.y, op.w, op.h, [radius, radius, bottom, bottom]);
  context.clip();
}

const imageOf = (op: ArtOp, pictures: Pictures) =>
  op.appId === undefined ? undefined : pictures.get(artKey(op));

function art(context: Context, op: ArtOp, c: Colors, pictures: Pictures) {
  const image = imageOf(op, pictures);
  context.save();
  if (op.turn) turnAbout(context, op.turn);
  if (op.radius) clipToRadius(context, op, op.radius);
  if (image) cover(context, image, op);
  else tile(context, op, c);
  context.restore();
}

function scrim(context: Context, op: Extract<Op, { kind: "scrim" }>) {
  const across = op.side === "left";
  const fill = across
    ? context.createLinearGradient(op.x, 0, op.x + op.w, 0)
    : context.createLinearGradient(0, op.y + op.h, 0, op.y);
  fill.addColorStop(0, groundAt(0.96));
  fill.addColorStop(0.45, groundAt(op.full ? 0.78 : 0.9));
  fill.addColorStop(1, groundAt(op.full ? 0.15 : 0.55));
  context.fillStyle = fill;
  context.fillRect(op.x, op.y, op.w, op.h);
}

function ringArc(context: Context, op: Extract<Op, { kind: "arc" }>, c: Colors) {
  context.beginPath();
  context.strokeStyle = toneOf(c, op.tone);
  context.lineWidth = op.r * 0.36;
  context.arc(op.x, op.y, op.r * 0.82, op.from, op.to);
  context.stroke();
}

function text(context: Context, op: Extract<Op, { kind: "text" }>, c: Colors) {
  context.font = `${op.bold ? 700 : 400} ${op.size}px ${FONT}`;
  context.fillStyle = toneOf(c, op.tone);
  context.fillText(op.text, op.x, op.y, op.width);
}

function box(context: Context, op: Extract<Op, { kind: "box" }>, c: Colors) {
  context.fillStyle = toneOf(c, op.tone);
  context.fillRect(op.x, op.y, op.w, op.h);
}

type Painter<K extends Op["kind"]> = (
  context: Context,
  op: Extract<Op, { kind: K }>,
  c: Colors,
  pictures: Pictures,
) => void;

const PAINTERS: { readonly [K in Op["kind"]]: Painter<K> } = {
  text,
  box,
  art,
  arc: ringArc,
  emblem,
  scrim,
};

const paintOp = <K extends Op["kind"]>(
  context: Context,
  op: Extract<Op, { kind: K }>,
  c: Colors,
  pictures: Pictures,
) => (PAINTERS[op.kind as K] as Painter<K>)(context, op, c, pictures);

/** Draws the plan; false where the canvas cannot draw. */
export function paintPicture(
  canvas: HTMLCanvasElement,
  plan: PicturePlan,
  pictures: Pictures = new Map(),
): boolean {
  canvas.width = plan.width;
  canvas.height = plan.height;
  const context = canvas.getContext("2d");
  if (!context) return false;
  const c = { ink: PICTURE_COLORS.ground, tone: plan.tone ?? PICTURE_COLORS.accent };
  ground(context, plan, c);
  context.textBaseline = "top";
  for (const op of plan.ops) paintOp(context, op, c, pictures);
  return true;
}

/** The canvas as a PNG in base64; empty when it cannot be read. */
export function pngOf(canvas: HTMLCanvasElement): string {
  try {
    const address = canvas.toDataURL("image/png");
    return address.startsWith("data:image/png;base64,")
      ? address.slice(address.indexOf(",") + 1)
      : "";
  } catch {
    return "";
  }
}

/** Loads each app's art for the picture; one that the file could not carry is left out. */
export function loadPictures(
  sources: ReadonlyMap<string, string>,
  done: (pictures: Pictures) => void,
): () => void {
  const loaded = new Map<string, HTMLImageElement>();
  let live = true;
  for (const [key, src] of sources) {
    const image = new Image();
    // Art served without leave to be read back would keep the canvas from being saved.
    image.crossOrigin = "anonymous";
    image.onload = () => {
      if (!live) return;
      loaded.set(key, image);
      done(new Map(loaded));
    };
    image.src = src;
  }
  return () => {
    live = false;
  };
}
