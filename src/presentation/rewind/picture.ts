// A picture of a slide, planned from what the slide says alone, in the card's own design: the dark
// ground tinted by the slide's game, that game's hero behind it, the chapter's name, the slide's
// figures and games, and the edition's name and period at the foot. A wide picture lays them side
// by side, a tall or square one stacks them; whatever does not fit is drawn smaller. Nothing else
// reaches the file.
import { PICTURE_FORMATS, type PictureFormat } from "../../rewind/pictures";
import { initialsOf, type Look } from "./art";
import { type FigureEntry, type FigureView, tiledRanking } from "./figures";
import { CHAPTER_MARKS, type Field, type Mark } from "./palette";
import type { Part } from "./views";

export type Tone = "white" | "soft" | "dim" | "tone" | "veil" | "track" | "ink";

export type Op =
  | {
      readonly kind: "text";
      readonly text: string;
      readonly x: number;
      readonly y: number;
      readonly size: number;
      readonly bold: boolean;
      readonly tone: Tone;
      /** The most the line takes; a longer one is drawn narrower. */
      readonly width: number;
    }
  | {
      readonly kind: "box";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly tone: Tone;
    }
  | {
      readonly kind: "art";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      /** The app whose art fills it; none when names are hidden. */
      readonly appId?: number;
      /** Drawn when there is no art: the initials, or nothing. */
      readonly title: string;
      readonly look: Look;
      /** How much of the art shows over the ground, from 0 to 1. */
      readonly alpha?: number;
      /** The corners' radius; none leaves them square. */
      readonly radius?: number;
      /** Only the top corners take the radius: the cover stands on a shelf. */
      readonly topOnly?: boolean;
      /** The place turned by this angle, in radians, about this point. */
      readonly turn?: { readonly angle: number; readonly x: number; readonly y: number };
    }
  | {
      readonly kind: "arc";
      readonly x: number;
      readonly y: number;
      readonly r: number;
      readonly from: number;
      readonly to: number;
      readonly tone: Tone;
    }
  | {
      readonly kind: "emblem";
      readonly marks: readonly Mark[];
      readonly x: number;
      readonly y: number;
      readonly size: number;
    }
  | {
      /** The ground laid over art from one side, so the words over it read. */
      readonly kind: "scrim";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly side: "left" | "bottom";
      /** Over art that fills the picture, which needs more of it. */
      readonly full: boolean;
    };

export interface PicturePlan {
  readonly width: number;
  readonly height: number;
  /** The tone taken from the slide's game; the accent without one. */
  readonly tone?: string;
  readonly ops: readonly Op[];
}

export interface Persona {
  readonly marks: readonly Mark[];
  readonly role: string;
  readonly name: string;
  readonly desc: string;
  readonly evidence: string;
  /** From 0 to 2, the threshold at 1. */
  readonly score: number;
}

export type PictureBody =
  | {
      readonly kind: "opener";
      readonly at: string;
      readonly heading: string;
      readonly figures: readonly Extract<FigureView, { kind: "number" }>[];
      readonly persona?: string;
      readonly games: readonly FigureEntry[];
    }
  | {
      readonly kind: "top";
      readonly entry: FigureEntry;
      readonly heading: string;
      readonly figures: readonly FigureView[];
      readonly share?: { readonly text: string; readonly value: number };
    }
  | { readonly kind: "figures"; readonly figures: readonly FigureView[]; readonly part?: Part }
  | {
      readonly kind: "dna";
      readonly personas: readonly Persona[];
      readonly games: readonly FigureEntry[];
    }
  | {
      readonly kind: "summary";
      readonly figures: readonly FigureView[];
      readonly games: readonly FigureEntry[];
      readonly persona?: Persona;
    };

export interface PictureContent {
  readonly field: Field;
  /** The chapter's name over the slide. */
  readonly kicker: string;
  /** The edition's name and its period, at the foot. */
  readonly title: string;
  readonly period: string;
  readonly body: PictureBody;
  /** Game and shelf names said by their kind, and no art. */
  readonly hideNames: boolean;
  /** The game whose hero is behind the slide, all over it or veiled. */
  readonly backdrop?: { readonly entry: FigureEntry; readonly full: boolean };
  readonly tone?: string;
}

type Number = Extract<FigureView, { kind: "number" }>;
type List = Extract<FigureView, { kind: "list" }>;

/** A part laid out from a top left corner, and the height it took. */
interface Placed {
  readonly ops: Op[];
  readonly h: number;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  /** A hundredth of the picture's short side, scaled down when the slide does not fit. */
  readonly u: number;
  readonly hide: boolean;
  /** The picture is wider than it is tall: the screen turns the summary's collage only then. */
  readonly landscape: boolean;
}

const CHAR = 0.56;

type TextOp = Extract<Op, { kind: "text" }>;

const text = (
  b: Box,
  value: string,
  y: number,
  size: number,
  tone: Tone,
  bold = false,
): TextOp => ({
  kind: "text",
  text: value,
  x: b.x,
  y,
  size: size * b.u,
  bold,
  tone,
  width: b.w,
});

// Lines of a text as wide as the box holds, by the width of an average character.
function wrapped(value: string, size: number, width: number): string[] {
  const most = Math.max(4, Math.floor(width / (size * CHAR)));
  const lines: string[] = [];
  for (const word of value.split(/\s+/)) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + word.length < most)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

function paragraph(
  b: Box,
  value: string,
  y: number,
  size: number,
  tone: Tone,
  bold = false,
): Placed {
  const lines = wrapped(value, size * b.u, b.w);
  return {
    ops: lines.map((line, i) => text(b, line, y + i * size * b.u * 1.1, size, tone, bold)),
    h: lines.length * size * b.u * 1.1,
  };
}

/** Parts laid one under the other with a gap. */
function stack(b: Box, y: number, parts: readonly ((at: number) => Placed)[], gap: number): Placed {
  const ops: Op[] = [];
  let at = y;
  for (const part of parts) {
    const placed = part(at);
    ops.push(...placed.ops);
    at += placed.h + gap * b.u;
  }
  return { ops, h: Math.max(0, at - y - gap * b.u) };
}

const nameOf = (e: FigureEntry, hide: boolean) => (hide ? e.kind : e.name);

function stat(b: Box, f: Number, y: number, lead: boolean): Placed {
  const size = lead ? 15 : 8;
  return stack(
    b,
    y,
    [
      (at) => ({ ops: [text(b, f.value, at, size, lead ? "tone" : "white", true)], h: size * b.u }),
      (at) => paragraph(b, f.label, at, lead ? 3.8 : 3.2, "soft", lead),
      ...(f.note ? [(at: number) => paragraph(b, f.note ?? "", at, 2.8, "dim")] : []),
    ],
    1,
  );
}

// A cover's corners take the screen's radius: 1.2 units, and 0.8 on the top only on a shelf.
function art(
  b: Box,
  e: FigureEntry,
  x: number,
  y: number,
  w: number,
  look: Look,
  onShelf = false,
): Op {
  const h = look === "tall" ? w * 1.5 : w / 2.14;
  return {
    kind: "art",
    x,
    y,
    w,
    h,
    title: b.hide ? "" : initialsOf(e.name),
    look,
    radius: (onShelf ? 0.8 : 1.2) * b.u,
    ...(onShelf && { topOnly: true }),
    ...(!b.hide && e.appId !== undefined && { appId: e.appId }),
  };
}

function rankLine(b: Box, e: FigureEntry, place: number, max: number, y: number): Placed {
  const { u } = b;
  const thumb = e.appId === undefined ? 0 : 13 * u;
  const left = b.x + 6 * u + (thumb ? thumb + 2 * u : 0);
  const room = b.x + b.w - left;
  const ops: Op[] = [
    { ...text(b, String(place), y, 5, "tone", true), width: 5 * u },
    ...(thumb ? [art(b, e, b.x + 6 * u, y, thumb, "wide")] : []),
    { ...text(b, nameOf(e, b.hide), y, 3.6, "white", true), x: left, width: room - 12 * u },
    { ...text(b, e.value, y, 3.4, "soft", true), x: b.x + b.w - 11 * u, width: 11 * u },
    { kind: "box", x: left, y: y + 4.6 * u, w: room, h: 0.9 * u, tone: "track" },
    {
      kind: "box",
      x: left,
      y: y + 4.6 * u,
      w: max > 0 ? (room * e.amount) / max : 0,
      h: 0.9 * u,
      tone: "tone",
    },
  ];
  return { ops, h: Math.max(6 * u, thumb / 2.14) };
}

const most = (entries: readonly FigureEntry[]) => Math.max(0, ...entries.map((e) => e.amount));

const SHORT_RANKING = 5;

function rankColumn(b: Box, entries: readonly FigureEntry[], from: number, max: number, y: number) {
  return stack(
    b,
    y,
    entries.map((e, i) => (at: number) => rankLine(b, e, from + i + 1, max, at)),
    1.6,
  );
}

// A wide picture splits a long ranking in two columns, as the card does.
function ranking(b: Box, f: List, y: number): Placed {
  if (tiledRanking(f)) return rankTiles(b, f, y);
  const max = most(f.entries);
  if (b.w <= 120 * b.u || f.entries.length <= SHORT_RANKING)
    return rankColumn(b, f.entries, 0, max, y);
  const half = { ...b, w: (b.w - 6 * b.u) / 2 };
  const first = rankColumn(half, f.entries.slice(0, SHORT_RANKING), 0, max, y);
  const second = rankColumn(
    { ...half, x: b.x + half.w + 6 * b.u },
    f.entries.slice(SHORT_RANKING),
    SHORT_RANKING,
    max,
    y,
  );
  return { ops: [...first.ops, ...second.ops], h: Math.max(first.h, second.h) };
}

function columns(b: Box, f: List, y: number): Placed {
  const { u } = b;
  const slot = b.w / Math.max(1, f.entries.length);
  const plot = 22 * u;
  const max = most(f.entries);
  const ops = f.entries.flatMap((e, i): Op[] => {
    const h = max > 0 ? (plot * e.amount) / max : 0;
    const x = b.x + i * slot;
    return [
      { kind: "box", x: x + slot * 0.15, y: y + 4 * u + plot - h, w: slot * 0.7, h, tone: "tone" },
      { ...text(b, e.value, y, 2.6, "soft", true), x, width: slot },
      { ...text(b, e.name.toUpperCase(), y + 5 * u + plot, 2.6, "dim"), x, width: slot },
    ];
  });
  return { ops, h: 8 * u + plot };
}

const ARC_TONES: readonly Tone[] = ["tone", "white", "soft", "veil"];

function ring(b: Box, f: List, y: number): Placed {
  const { u } = b;
  const r = 11 * u;
  const whole = f.entries.reduce((sum, e) => sum + e.amount, 0) || 1;
  let from = -Math.PI / 2;
  const arcs = f.entries.map((e, i): Op => {
    const to = from + (e.amount / whole) * 2 * Math.PI;
    const arc: Op = {
      kind: "arc",
      x: b.x + r,
      y: y + r,
      r,
      from,
      to,
      tone: ARC_TONES[i % 4] as Tone,
    };
    from = to;
    return arc;
  });
  const legend: Box = { ...b, x: b.x + 2 * r + 5 * u, w: b.w - 2 * r - 5 * u };
  const lines = stack(
    legend,
    y,
    f.entries.map((e, i) => (at: number) => ({
      ops: [
        {
          kind: "box",
          x: legend.x,
          y: at + 1 * u,
          w: 2.4 * u,
          h: 2.4 * u,
          tone: ARC_TONES[i % 4] as Tone,
        },
        {
          ...text(legend, `${e.value}  ${nameOf(e, b.hide)}`, at, 3.4, "white", true),
          x: legend.x + 4 * u,
          width: legend.w - 4 * u,
        },
      ],
      h: 4 * u,
    })),
    1.4,
  );
  return { ops: [...arcs, ...lines.ops], h: Math.max(2 * r, lines.h) };
}

function tiles(b: Box, f: List, y: number): Placed {
  const { u } = b;
  const across = b.w > 90 * u ? 3 : 2;
  const w = (b.w - (across - 1) * 2 * u) / across;
  const ops = f.entries.flatMap((e, i): Op[] => {
    const x = b.x + (i % across) * (w + 2 * u);
    const top = y + Math.floor(i / across) * 13 * u;
    return [
      { kind: "box", x, y: top, w, h: 11 * u, tone: "veil" },
      { ...text(b, e.value, top + 1.5 * u, 5.5, "white", true), x: x + 2 * u, width: w - 4 * u },
      { ...text(b, nameOf(e, b.hide), top + 7 * u, 2.6, "soft"), x: x + 2 * u, width: w - 4 * u },
    ];
  });
  return { ops, h: Math.ceil(f.entries.length / across) * 13 * u - 2 * u };
}

// A short ranking with no art: its tiles, each with a bar of its share of the first.
function rankTiles(b: Box, f: List, y: number): Placed {
  const { u } = b;
  const drawn = tiles(b, f, y);
  const max = most(f.entries);
  const across = b.w > 90 * u ? 3 : 2;
  const w = (b.w - (across - 1) * 2 * u) / across - 4 * u;
  const bars = f.entries.flatMap((e, i): Op[] => {
    const x = b.x + (i % across) * (w + 6 * u) + 2 * u;
    const top = y + Math.floor(i / across) * 13 * u + 9.8 * u;
    return [
      { kind: "box", x, y: top, w, h: 0.7 * u, tone: "track" },
      { kind: "box", x, y: top, w: max > 0 ? (w * e.amount) / max : 0, h: 0.7 * u, tone: "tone" },
    ];
  });
  return { ops: [...drawn.ops, ...bars], h: drawn.h };
}

const DRAWN = { rank: ranking, series: columns, share: ring, tiles };

function list(b: Box, f: List, y: number): Placed {
  return stack(
    b,
    y,
    [
      (at) => paragraph(b, f.label, at, 3.6, "white", true),
      (at) => DRAWN[f.shape](b, f, at),
      ...(f.note ? [(at: number) => paragraph(b, f.note ?? "", at, 2.8, "dim")] : []),
    ],
    2,
  );
}

const figure = (b: Box, f: FigureView, lead: boolean) => (at: number) =>
  f.kind === "number" ? stat(b, f, at, lead) : list(b, f, at);

function figures(b: Box, all: readonly FigureView[], y: number): Placed {
  const numbers = all.filter((f) => f.kind === "number");
  const lists = all.filter((f) => f.kind === "list");
  if (!numbers.length || !lists.length || b.w < 120 * b.u)
    return stack(
      b,
      y,
      all.map((f, i) => figure(b, f, i === 0)),
      4,
    );
  const side = { ...b, w: b.w * 0.36 };
  const rest = { ...b, x: b.x + b.w * 0.42, w: b.w * 0.58 };
  const left = stack(
    side,
    y,
    numbers.map((f, i) => figure(side, f, i === 0)),
    4,
  );
  const right = stack(
    rest,
    y,
    lists.map((f) => figure(rest, f, false)),
    4,
  );
  return { ops: [...left.ops, ...right.ops], h: Math.max(left.h, right.h) };
}

const SQUARES = 100;

// A lone count's part of its whole: a hundred squares, the part's share lit, and the words.
function partOf(b: Box, part: Part, y: number): Placed {
  const across = b.w > 120 * b.u ? 20 : 10;
  const gap = 0.8 * b.u;
  const size = Math.min(4 * b.u, (b.w - (across - 1) * gap) / across);
  const lit = Math.round(part.share * SQUARES);
  const squares = Array.from(
    { length: SQUARES },
    (_, i): Op => ({
      kind: "box",
      x: b.x + (i % across) * (size + gap),
      y: y + Math.floor(i / across) * (size + gap),
      w: size,
      h: size,
      tone: i < lit ? "tone" : "track",
    }),
  );
  const grid = (SQUARES / across) * (size + gap);
  const words = stack(
    b,
    y + grid + 2 * b.u,
    [
      (at) => paragraph(b, `${part.shareText} · ${part.text}`, at, 5, "tone", true),
      (at) => paragraph(b, part.label, at, 3.2, "soft"),
    ],
    1,
  );
  return { ops: [...squares, ...words.ops], h: grid + 2 * b.u + words.h };
}

function figuresOf(b: Box, body: Extract<PictureBody, { kind: "figures" }>, y: number): Placed {
  const { part } = body;
  if (!part) return figures(b, body.figures, y);
  return stack(
    b,
    y,
    [...body.figures.map((f) => figure(b, f, true)), (at: number) => partOf(b, part, at)],
    5,
  );
}

const SHELF = 4;

// Games standing on drawn shelves, four to a shelf, in a box as wide as asked.
function shelves(b: Box, games: readonly FigureEntry[], x: number, y: number, w: number): Placed {
  const gap = 1.6 * b.u;
  const cover = Math.min((w - (SHELF - 1) * gap) / SHELF, 20 * b.u);
  const row = cover * 1.5 + 4 * b.u;
  const rows = Math.ceil(games.length / SHELF);
  const covers = games.map((e, i) =>
    art(
      b,
      e,
      x + (i % SHELF) * (cover + gap),
      y + Math.floor(i / SHELF) * row,
      cover,
      "tall",
      true,
    ),
  );
  const planks = Array.from(
    { length: rows },
    (_, r): Op => ({
      kind: "box",
      x,
      y: y + r * row + cover * 1.5 + 0.6 * b.u,
      w: SHELF * cover + (SHELF - 1) * gap,
      h: 1.2 * b.u,
      tone: "tone",
    }),
  );
  return { ops: [...covers, ...planks], h: rows ? rows * row - 2.2 * b.u : 0 };
}

// The games beside the words on a wide picture, above them on a tall or square one.
function withShelves(
  b: Box,
  games: readonly FigureEntry[],
  y: number,
  words: (side: Box, at: number) => Placed,
): Placed {
  if (!games.length) return words(b, y);
  if (b.w > 120 * b.u) {
    const shelf = shelves(b, games, b.x + b.w * 0.52, y, b.w * 0.48);
    const said = words({ ...b, w: b.w * 0.46 }, y);
    return { ops: [...shelf.ops, ...said.ops], h: Math.max(shelf.h, said.h) };
  }
  const shelf = shelves(b, games, b.x, y, b.w);
  const said = words(b, y + shelf.h + 5 * b.u);
  return { ops: [...shelf.ops, ...said.ops], h: shelf.h + 5 * b.u + said.h };
}

function opener(b: Box, body: Extract<PictureBody, { kind: "opener" }>, y: number): Placed {
  const { persona } = body;
  return withShelves(b, body.games, y, (side, at) =>
    stack(
      side,
      at,
      [
        (to) => paragraph(side, body.at, to, 3.6, "soft", true),
        (to) => paragraph(side, body.heading, to, 9, "white", true),
        ...(persona ? [(to: number) => paragraph(side, persona, to, 6, "tone", true)] : []),
        ...body.figures.map((f, i) => figure(side, f, i === 0)),
      ],
      3,
    ),
  );
}

function shareBar(b: Box, share: { text: string; value: number }, y: number): Placed {
  const w = b.w * 0.8;
  return stack(
    b,
    y,
    [
      (at) => ({
        ops: [
          { kind: "box", x: b.x, y: at, w, h: 1.2 * b.u, tone: "track" },
          { kind: "box", x: b.x, y: at, w: w * share.value, h: 1.2 * b.u, tone: "tone" },
        ],
        h: 1.2 * b.u,
      }),
      (at) => paragraph(b, share.text, at, 3, "soft"),
    ],
    1.4,
  );
}

function top(b: Box, body: Extract<PictureBody, { kind: "top" }>, y: number): Placed {
  const w = Math.min(36 * b.u, b.w * 0.4);
  const cover = art(b, body.entry, b.x, y, w, "tall");
  const { share } = body;
  const side = { ...b, x: b.x + w + 6 * b.u, w: b.w - w - 6 * b.u };
  const facts = stack(
    side,
    y,
    [
      (at) => paragraph(side, body.heading, at, 3.6, "tone", true),
      (at) => paragraph(side, nameOf(body.entry, b.hide), at, 8, "white", true),
      ...body.figures.map((f, i) => figure(side, f, i === 0)),
      ...(share ? [(at: number) => shareBar(side, share, at)] : []),
    ],
    3,
  );
  return { ops: [cover, ...facts.ops], h: Math.max(w * 1.5, facts.h) };
}

function persona(b: Box, p: Persona, y: number, main: boolean): Placed {
  const size = (main ? 26 : 14) * b.u;
  const side = { ...b, x: b.x + size + 5 * b.u, w: b.w - size - 5 * b.u };
  const words = stack(
    side,
    y,
    [
      (at) => paragraph(side, p.role, at, 3, "soft", true),
      (at) => paragraph(side, p.name, at, main ? 9 : 5.5, main ? "tone" : "white", true),
      ...(main
        ? [
            (at: number) => paragraph(side, p.desc, at, 3.6, "white"),
            (at: number) => ({
              ops: [
                {
                  kind: "box",
                  x: side.x,
                  y: at,
                  w: side.w * 0.8,
                  h: 1.2 * b.u,
                  tone: "track",
                } as Op,
                {
                  kind: "box",
                  x: side.x,
                  y: at,
                  w: side.w * 0.4 * Math.min(2, p.score),
                  h: 1.2 * b.u,
                  tone: "tone",
                } as Op,
                {
                  kind: "box",
                  x: side.x + side.w * 0.4,
                  y: at - 0.8 * b.u,
                  w: 0.4 * b.u,
                  h: 2.8 * b.u,
                  tone: "white",
                } as Op,
              ],
              h: 1.2 * b.u,
            }),
            (at: number) => paragraph(side, p.evidence, at, 2.8, "dim"),
          ]
        : []),
    ],
    1.6,
  );
  return {
    ops: [{ kind: "emblem", marks: p.marks, x: b.x, y, size }, ...words.ops],
    h: Math.max(size, words.h),
  };
}

function dna(b: Box, body: Extract<PictureBody, { kind: "dna" }>, y: number): Placed {
  return withShelves(b, body.games, y, (side, at) =>
    stack(
      side,
      at,
      body.personas.map((p, i) => (to: number) => persona(side, p, to, i === 0)),
      6,
    ),
  );
}

// The wide summary's collage is laid as the screen draws it: the middle column sits lower, then
// the whole is turned four degrees anticlockwise about the middle of the collage.
const TURN = (-4 * Math.PI) / 180;
const MIDDLE_DROP = 4;

function collage(b: Box, games: readonly FigureEntry[], y: number, turned: boolean): Placed {
  const across = 3;
  const w = (b.w - 2 * 2 * b.u) / across;
  const row = w * 1.5 + 2 * b.u;
  const rows = Math.ceil(games.length / across);
  const h = rows ? rows * row - 2 * b.u : 0;
  const turn = { angle: TURN, x: b.x + b.w / 2, y: y + h / 2 };
  const drop = (c: number) => (turned && c === 1 ? MIDDLE_DROP * b.u : 0);
  const ops = games.map((e, i) => {
    const [r, c] = [Math.floor(i / across), i % across];
    const cover = art(b, e, b.x + c * (w + 2 * b.u), y + r * row + drop(c), w, "tall");
    return turned ? { ...cover, turn } : cover;
  });
  return { ops, h };
}

// The summary's sides: its words and, beside them or above them, the collage of its games. Wide,
// the collage takes the screen's second column, the poster's two sharing the width 1.2 to 1.
const summarySides = (b: Box, wide: boolean) => {
  if (!wide) return { words: b, pictures: { ...b, w: b.w * 0.8, x: b.x + b.w * 0.1 }, shown: 3 };
  const gap = 6 * b.u;
  const first = ((b.w - gap) * 1.2) / 2.2;
  return {
    words: { ...b, w: b.w * 0.55 },
    pictures: { ...b, x: b.x + first + gap, w: b.w - first - gap },
    shown: 6,
  };
};

function summaryWords(b: Box, body: Extract<PictureBody, { kind: "summary" }>) {
  const who = body.persona;
  return [
    ...body.figures.filter((f) => f.kind === "number").map((f) => figure(b, f, false)),
    ...(who ? [(at: number) => persona(b, who, at, false)] : []),
    ...body.figures.filter((f) => f.kind === "list").map((f) => figure(b, f, false)),
  ];
}

function summary(b: Box, body: Extract<PictureBody, { kind: "summary" }>, y: number): Placed {
  const wide = b.w > 120 * b.u;
  const sides = summarySides(b, wide);
  const games = collage(sides.pictures, body.games.slice(0, sides.shown), y, wide && b.landscape);
  const below = y + games.h + 5 * b.u;
  const rest = stack(sides.words, wide ? y : below, summaryWords(sides.words, body), 3);
  return {
    ops: [...games.ops, ...rest.ops],
    h: wide ? Math.max(games.h, rest.h) : games.h + 5 * b.u + rest.h,
  };
}

type Layout<K extends PictureBody["kind"]> = (
  b: Box,
  body: Extract<PictureBody, { kind: K }>,
  y: number,
) => Placed;

const LAYOUTS: { readonly [K in PictureBody["kind"]]: Layout<K> } = {
  opener,
  top,
  dna,
  summary,
  figures: figuresOf,
};

const bodyOf = <K extends PictureBody["kind"]>(
  b: Box,
  body: Extract<PictureBody, { kind: K }>,
  y: number,
) => (LAYOUTS[body.kind as K] as Layout<K>)(b, body, y);

/** The slide's body at the largest size that fits its room, down to half. */
function fitted(b: Box, body: PictureBody, y: number, room: number): Placed {
  const first = bodyOf(b, body, y);
  if (first.h <= room) return first;
  return bodyOf({ ...b, u: b.u * Math.max(0.5, room / first.h) }, body, y);
}

// The slide's game behind it, under the ground laid from the side the words are on.
function backdrop(content: PictureContent, width: number, height: number): Op[] {
  const back = content.backdrop;
  if (!back || content.hideNames) return [];
  const box = { x: 0, y: 0, w: width, h: height };
  return [
    {
      kind: "art",
      ...box,
      title: "",
      look: "hero",
      appId: back.entry.appId,
      alpha: back.full ? 1 : 0.4,
    },
    { kind: "scrim", ...box, side: width > height ? "left" : "bottom", full: back.full },
  ];
}

export function picturePlan(content: PictureContent, format: PictureFormat): PicturePlan {
  const { width, height } = PICTURE_FORMATS[format];
  const u = Math.min(width, height) / 100;
  const margin = 7 * u;
  const b: Box = {
    x: margin,
    y: margin,
    w: width - 2 * margin,
    u,
    hide: content.hideNames,
    landscape: width > height,
  };
  const foot = height - margin - 3.2 * u;
  const top = margin + 7 * u;
  const body = fitted(b, content.body, top, foot - 6 * u - top);
  return {
    width,
    height,
    ...(content.tone && !content.hideNames && { tone: content.tone }),
    ops: [
      ...backdrop(content, width, height),
      { kind: "emblem", marks: CHAPTER_MARKS[content.field], x: margin, y: margin, size: 3.6 * u },
      { ...text(b, content.kicker.toUpperCase(), margin, 3.4, "tone", true), x: margin + 5 * u },
      ...body.ops,
      { ...text(b, content.title, foot - 4 * u, 3.2, "white", true) },
      { ...text(b, content.period, foot, 2.8, "soft") },
    ],
  };
}
