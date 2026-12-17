// The recap's stylesheet: the cards, the story's modal and the archive. A card is a size container
// and every length inside it is a share of it, so the same card reads the same in the story, in the
// archive and at any screen size, wide, tall or square. Its colors are the theme's, tinted by its
// game.

const P = ':where([data-sh-plugin="io.github.shelveslabs.deck-shelves"])';
// A dialog on the client's modal stack, drawn over the whole window.
const MODAL =
  ':where([data-sh-plugin="io.github.shelveslabs.deck-shelves"][data-sh-surface="modal"])';
const SQUARE = '[data-rw-orientation="square"]';

export const rewindCss = `
/* A card: the client's dark ground, lit from a corner by the tone of the game it is about (the
 * accent without one), the chapter's name and the slide. --u is a hundredth of a wide card's
 * height, or of a tall card's width scaled to read the same; every size inside is a number of them. */
${P} .ds-rewind-slide {
  --u: 1cqh;
  --rw-tone: var(--ds-accent, #1a9fff);
  --rw-ground: var(--ds-page-bg, #0e141b);
  --rw-text: var(--sh-text-strong, #fff);
  --rw-dim: var(--ds-text-dim, #b8bcbf);
  --rw-faint: var(--ds-text-faint, #8b929a);
  --rw-panel: var(--ds-surface-hi, rgba(255, 255, 255, 0.08));
  --rw-track: rgba(255, 255, 255, 0.14);
  position: relative; box-sizing: border-box; display: flex; flex-direction: column; overflow: hidden;
  aspect-ratio: 16 / 9; width: 100%; container-type: size; margin: 0;
  border-radius: var(--ds-radius-lg); color: var(--rw-text); text-align: start;
  background-color: var(--rw-ground);
  background-image:
    radial-gradient(85% 115% at 100% 0%, color-mix(in srgb, var(--rw-tone) 26%, transparent), transparent 64%),
    linear-gradient(160deg, color-mix(in srgb, var(--sh-group-tile-bg, #313d53) 70%, var(--rw-ground)), var(--rw-ground) 70%);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
${P} .ds-rewind-slide[data-rw-orientation="vertical"] { --u: 1.6cqw; aspect-ratio: 9 / 16; }
${P} .ds-rewind-slide :where(h2, h3, p, ol, ul) { margin: 0; padding: 0; }
${P} .ds-rewind-slide :where(ol, ul) { list-style: none; }
${P} .ds-rewind-slide [data-rw-paint="tone"] { fill: var(--rw-tone); }
${P} .ds-rewind-slide [data-rw-paint="veil"] { fill: rgba(255, 255, 255, 0.2); }
${P} .ds-rewind-slide [data-rw-paint="line"] {
  fill: none; stroke: currentColor; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round;
}
${P} .ds-rewind-slide__kicker {
  position: relative; display: flex; align-items: center; gap: calc(var(--u) * 1.6);
  margin: calc(var(--u) * 5.5) calc(var(--u) * 7) 0;
  font-size: calc(var(--u) * 3.4); line-height: 1.2; font-weight: 800; letter-spacing: 0.12em;
  text-transform: uppercase; color: var(--rw-tone);
}
${P} .ds-rewind-slide__mark { flex: 0 0 auto; width: calc(var(--u) * 4.4); height: calc(var(--u) * 4.4); color: var(--rw-text); }
${P} .ds-rewind-slide__body {
  position: relative; display: flex; flex: 1 1 auto; min-height: 0; flex-direction: column;
  margin: calc(var(--u) * 3) calc(var(--u) * 7) calc(var(--u) * 5.5);
  font-size: calc(var(--u) * 4); line-height: 1.25;
}

/* The game's hero behind the card, under the ground laid from the side the words are on: all of it
 * for the top game, a veiled part for a card about games and the summary. */
${P} .ds-rewind-backdrop { position: absolute; inset: 0; pointer-events: none; }
${P} .ds-rewind-backdrop img { display: block; width: 100%; height: 100%; object-fit: cover; opacity: 0.4; }
${P} .ds-rewind-backdrop[data-rw-full] img { opacity: 1; }
${P} .ds-rewind-backdrop::after {
  content: ""; position: absolute; inset: 0;
  background: linear-gradient(90deg, var(--rw-ground) 0%, color-mix(in srgb, var(--rw-ground) 90%, transparent) 45%, color-mix(in srgb, var(--rw-ground) 55%, transparent));
}
${P} .ds-rewind-backdrop[data-rw-full]::after {
  background: linear-gradient(90deg, var(--rw-ground) 10%, color-mix(in srgb, var(--rw-ground) 86%, transparent) 50%, color-mix(in srgb, var(--rw-ground) 20%, transparent));
}
${P} [data-rw-orientation="vertical"] .ds-rewind-backdrop::after {
  background: linear-gradient(0deg, var(--rw-ground) 0%, color-mix(in srgb, var(--rw-ground) 90%, transparent) 45%, color-mix(in srgb, var(--rw-ground) 55%, transparent));
}
${P} [data-rw-orientation="vertical"] .ds-rewind-backdrop[data-rw-full]::after {
  background: linear-gradient(0deg, var(--rw-ground) 12%, color-mix(in srgb, var(--rw-ground) 86%, transparent) 50%, color-mix(in srgb, var(--rw-ground) 20%, transparent));
}

/* Games on drawn shelves: four capsules to a shelf, the shelf in the card's tone. Beside the words
 * on a wide card, above them on a tall one. */
${P} .ds-rewind-shelves { display: flex; flex-direction: column; gap: calc(var(--u) * 3); }
${P} .ds-rewind-shelves__shelf {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: end; gap: calc(var(--u) * 1.8);
  padding: 0 calc(var(--u) * 1.6); border-bottom: calc(var(--u) * 1.2) solid color-mix(in srgb, var(--rw-tone) 70%, transparent);
  box-shadow: 0 calc(var(--u) * 1.4) calc(var(--u) * 2) calc(var(--u) * -1) rgba(0, 0, 0, 0.5);
}
${P} .ds-rewind-shelves .ds-rewind-art .sh-art-box__frame { border-radius: calc(var(--u) * 0.8) calc(var(--u) * 0.8) 0 0; }

/* A chapter's opener: its place, its name large, its first figures, its games on shelves. */
${P} .ds-rewind-opener, ${P} .ds-rewind-dna { display: grid; flex: 1 1 auto; min-height: 0; grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr); align-items: center; gap: calc(var(--u) * 6); }
${P} :is(.ds-rewind-opener, .ds-rewind-dna) > .ds-rewind-shelves { order: 2; }
${P} :is(.ds-rewind-opener, .ds-rewind-dna):not([data-rw-art]) { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); }
${P} [data-rw-orientation="vertical"] :is(.ds-rewind-opener, .ds-rewind-dna) { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); align-items: end; }
${P} [data-rw-orientation="vertical"] :is(.ds-rewind-opener, .ds-rewind-dna) > .ds-rewind-shelves { order: 0; align-self: start; }
${P} [data-rw-orientation="vertical"] .ds-rewind-shelves__shelf:nth-child(n + 2) { display: none; }
${P} [data-rw-orientation="vertical"] .ds-rewind-opener:not([data-rw-art]) { grid-template-rows: minmax(0, 1fr) auto; }
${P} .ds-rewind-opener__emblem { order: 2; justify-self: center; width: calc(var(--u) * 52); height: calc(var(--u) * 52); color: var(--rw-text); }
${P} [data-rw-orientation="vertical"] .ds-rewind-opener__emblem { order: 0; width: calc(var(--u) * 34); height: calc(var(--u) * 34); align-self: center; }
${P} .ds-rewind-opener__text { display: flex; flex-direction: column; gap: calc(var(--u) * 2.4); min-width: 0; }
${P} .ds-rewind-opener__at { font-size: calc(var(--u) * 3.4); font-weight: 700; color: var(--rw-dim); }
${P} .ds-rewind-opener__title { font-size: calc(var(--u) * 9); line-height: 1.02; font-weight: 800; letter-spacing: -0.01em; overflow-wrap: break-word; }
${P} .ds-rewind-opener__persona { font-size: calc(var(--u) * 7); line-height: 1.05; font-weight: 800; color: var(--rw-tone); overflow-wrap: break-word; }
${P} .ds-rewind-opener__figures { display: flex; flex-wrap: wrap; align-items: flex-end; gap: calc(var(--u) * 2.4) calc(var(--u) * 5); margin-top: calc(var(--u) * 1.4); padding-top: calc(var(--u) * 2.4); border-top: 1px solid var(--rw-track); }
${P} .ds-rewind-opener__figures:empty { display: none; }
${P} .ds-rewind-opener .ds-rewind-stat__value { font-size: calc(var(--u) * 6); }
${P} .ds-rewind-opener .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 11); }
${P} .ds-rewind-opener .ds-rewind-stat__label { max-width: calc(var(--u) * 30); font-size: calc(var(--u) * 2.9); }
${P} [data-rw-orientation="vertical"] .ds-rewind-opener__title { font-size: calc(var(--u) * 6.6); }
${P} [data-rw-orientation="vertical"] .ds-rewind-opener .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 9); }
${P} [data-rw-orientation="vertical"] :is(.ds-rewind-opener, .ds-rewind-dna) { align-items: safe end; }
${P} [data-rw-orientation="vertical"] .ds-rewind-opener__figures { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: calc(var(--u) * 2) calc(var(--u) * 3); }
${P} [data-rw-orientation="vertical"] .ds-rewind-opener .ds-rewind-stat[data-rw-lead] { grid-column: 1 / -1; }
${P} [data-rw-orientation="vertical"] .ds-rewind-opener .ds-rewind-stat__label { max-width: none; }
${P} [data-rw-orientation="vertical"] .ds-rewind-opener .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__label { font-size: calc(var(--u) * 3.6); }

/* A number and its label; the slide's first one leads, larger and in the card's tone. */
${P} .ds-rewind-stat { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); min-width: 0; }
${P} .ds-rewind-stat__value { font-size: calc(var(--u) * 8.5); line-height: 1; font-weight: 800; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
${P} .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 19); color: var(--rw-tone); letter-spacing: -0.02em; }
${P} .ds-rewind-stat__label { font-size: calc(var(--u) * 3.6); line-height: 1.2; color: var(--rw-dim); }
${P} .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__label { font-size: calc(var(--u) * 4.4); font-weight: 600; color: var(--rw-text); }
${P} .ds-rewind-stat__note { font-size: calc(var(--u) * 3); color: var(--rw-faint); }

/* A card's figures: the numbers in a column beside the lists when wide, over them when tall. */
${P} .ds-rewind-figs { display: grid; flex: 1 1 auto; min-height: 0; gap: calc(var(--u) * 4) calc(var(--u) * 6); grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); align-items: stretch; }
${P} .ds-rewind-figs[data-rw-lists="0"] { align-items: center; }
${P} .ds-rewind-figs[data-rw-numbers="0"] { grid-auto-flow: row; }
${P} .ds-rewind-figs[data-rw-numbers="0"][data-rw-lists="2"] { grid-auto-flow: column; }
${P} .ds-rewind-figs__numbers { display: flex; flex-direction: column; justify-content: center; gap: calc(var(--u) * 3.5); min-width: 0; }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs { grid-auto-flow: row; grid-auto-rows: auto; align-content: start; }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs[data-rw-lists="0"] { align-content: safe end; gap: calc(var(--u) * 5); }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs[data-rw-lists="0"] .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 14); }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs__numbers { justify-content: flex-start; }

/* A count's part of its whole: a hundred squares, the part lit, and the words beside them. */
${P} .ds-rewind-part { display: flex; flex-direction: column; gap: calc(var(--u) * 3); min-width: 0; }
${P} .ds-rewind-part__squares { display: grid; grid-template-columns: repeat(10, calc(var(--u) * 4.4)); gap: calc(var(--u) * 1); }
${P} .ds-rewind-part__squares > span { aspect-ratio: 1; border-radius: calc(var(--u) * 0.8); background: var(--rw-track); }
${P} .ds-rewind-part__squares > [data-rw-lit] { background: var(--rw-tone); }
${P} .ds-rewind-part__text { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); }
${P} .ds-rewind-part__share { font-size: calc(var(--u) * 7); line-height: 1; font-weight: 800; color: var(--rw-tone); font-variant-numeric: tabular-nums; }
${P} .ds-rewind-part__of { font-size: calc(var(--u) * 4); font-weight: 700; font-variant-numeric: tabular-nums; }
${P} .ds-rewind-part__label { font-size: calc(var(--u) * 3.2); color: var(--rw-dim); }
${P} [data-rw-orientation="vertical"] .ds-rewind-part__squares { grid-template-columns: repeat(10, calc(var(--u) * 2.8)); gap: calc(var(--u) * 0.7); }

/* A list's title over its drawing. */
${P} .ds-rewind-list { display: flex; flex-direction: column; gap: calc(var(--u) * 2); min-width: 0; min-height: 0; }
${P} .ds-rewind-list__title { font-size: calc(var(--u) * 3.8); font-weight: 700; color: var(--rw-text); }
${P} .ds-rewind-list__note { font-size: calc(var(--u) * 3); color: var(--rw-faint); }

/* A ranking: each line led by its place, a game's art, its name and value over a bar of its share
 * of the first. Ten lines go in two columns on a wide card. */
${P} .ds-rewind-rank { display: grid; flex: 1 1 auto; min-height: 0; gap: calc(var(--u) * 1.8) calc(var(--u) * 5); grid-template-rows: repeat(5, minmax(0, 1fr)); grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
${P} [data-rw-orientation="vertical"] .ds-rewind-rank { grid-template-rows: none; grid-auto-flow: row; grid-auto-rows: minmax(0, 1fr); }
${P} .ds-rewind-rank__line {
  display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto; grid-template-rows: 1fr auto; align-items: center;
  column-gap: calc(var(--u) * 2); row-gap: calc(var(--u) * 0.8); min-height: 0;
}
${P} .ds-rewind-rank__place { grid-row: 1 / 3; min-width: calc(var(--u) * 5); font-size: calc(var(--u) * 6); line-height: 1; font-weight: 800; color: var(--rw-tone); font-variant-numeric: tabular-nums; text-align: center; }
${P} .ds-rewind-rank__line:first-child .ds-rewind-rank__place { font-size: calc(var(--u) * 8); }
${P} .ds-rewind-rank .ds-rewind-art { grid-row: 1 / 3; width: calc(var(--u) * 17); }
${P} .ds-rewind-rank__name {
  font-size: calc(var(--u) * 3.9); line-height: 1.15; font-weight: 600; overflow-wrap: anywhere;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
}
${P} .ds-rewind-rank__value { font-size: calc(var(--u) * 3.6); font-weight: 700; font-variant-numeric: tabular-nums; color: var(--rw-text); }
${P} .ds-rewind-rank__track { grid-column: 3 / 5; height: calc(var(--u) * 1); border-radius: 999px; background: var(--rw-track); }
${P} .ds-rewind-rank__line:not([data-rw-art]) .ds-rewind-rank__track { grid-column: 2 / 5; }
${P} .ds-rewind-rank__line:not([data-rw-art]) .ds-rewind-rank__name { grid-column: 2; }
${P} .ds-rewind-rank__line:not([data-rw-art]) .ds-rewind-rank__value { grid-column: 4; }
${P} .ds-rewind-rank__bar { display: block; width: var(--rw-share); height: 100%; border-radius: 999px; background: var(--rw-tone); transform-origin: left center; }
${P} [data-rw-orientation="vertical"] .ds-rewind-rank .ds-rewind-art { width: calc(var(--u) * 13); }
${P} [data-rw-orientation="vertical"] .ds-rewind-rank__place { font-size: calc(var(--u) * 4.6); min-width: calc(var(--u) * 4); }
${P} [data-rw-orientation="vertical"] .ds-rewind-rank__name { font-size: calc(var(--u) * 3.4); -webkit-line-clamp: 1; }
${P} [data-rw-orientation="vertical"] .ds-rewind-rank__value { font-size: calc(var(--u) * 3.2); }
${P} .ds-rewind-rank[data-rw-lines="1"], ${P} .ds-rewind-rank[data-rw-lines="2"], ${P} .ds-rewind-rank[data-rw-lines="3"] { grid-template-rows: repeat(3, minmax(0, 1fr)); flex: 0 1 auto; height: calc(var(--u) * 45); }
${P} [data-rw-orientation="vertical"] .ds-rewind-rank[data-rw-lines="1"], ${P} [data-rw-orientation="vertical"] .ds-rewind-rank[data-rw-lines="2"], ${P} [data-rw-orientation="vertical"] .ds-rewind-rank[data-rw-lines="3"] { height: auto; grid-auto-rows: calc(var(--u) * 11); }

/* Art: the wide header in a ranking, the tall capsule on shelves, the top game and the poster. */
${P} .ds-rewind-art { display: block; flex: 0 0 auto; min-width: 0; }
${P} .ds-rewind-art .sh-art-box { width: 100%; }
${P} .ds-rewind-art .sh-art-box__frame { border-radius: calc(var(--u) * 1.2); background-color: var(--rw-panel); box-shadow: 0 calc(var(--u) * 0.6) calc(var(--u) * 2) rgba(0, 0, 0, 0.35); }
${P} .ds-rewind-art .sh-art-box__title { font-size: calc(var(--u) * 3.6); font-weight: 800; color: var(--rw-tone); }

/* Columns by month or by hour, each value over its column and the name under it. */
${P} .ds-rewind-columns { display: flex; flex: 1 1 auto; min-height: calc(var(--u) * 24); align-items: stretch; gap: calc(var(--u) * 1.2); }
${P} .ds-rewind-columns__column { display: flex; flex: 1 1 0; min-width: 0; flex-direction: column; align-items: center; gap: calc(var(--u) * 0.8); }
${P} .ds-rewind-columns__value { font-size: calc(var(--u) * 2.8); font-weight: 700; font-variant-numeric: tabular-nums; color: var(--rw-dim); }
${P} .ds-rewind-columns__plot { position: relative; flex: 1 1 auto; width: 100%; }
${P} .ds-rewind-columns__bar { position: absolute; inset: auto 12% 0; height: max(var(--rw-share), 2px); border-radius: calc(var(--u) * 0.8) calc(var(--u) * 0.8) 0 0; background: var(--rw-tone); transform-origin: center bottom; }
${P} .ds-rewind-columns__label { font-size: calc(var(--u) * 2.8); color: var(--rw-dim); text-transform: uppercase; white-space: nowrap; }
${P} .ds-rewind-columns[data-rw-count="24"] .ds-rewind-columns__value { visibility: hidden; }
${P} [data-rw-orientation="vertical"] .ds-rewind-columns { gap: calc(var(--u) * 0.6); }
${P} [data-rw-orientation="vertical"] :is(.ds-rewind-columns__value, .ds-rewind-columns__label) { font-size: calc(var(--u) * 2.4); }

/* The shares of a whole as a ring, its legend beside it; four tones in turn, each named. */
${P} .ds-rewind-ring { display: flex; flex: 1 1 auto; min-height: 0; align-items: center; gap: calc(var(--u) * 5); }
${P} .ds-rewind-ring__chart { flex: 0 0 auto; width: calc(var(--u) * 40); height: calc(var(--u) * 40); transform: rotate(-90deg); }
${P} .ds-rewind-ring__chart circle { fill: none; stroke-width: 16; }
${P} .ds-rewind-ring [data-rw-part="0"] { --rw-arc: var(--rw-tone); }
${P} .ds-rewind-ring [data-rw-part="1"] { --rw-arc: rgba(255, 255, 255, 0.85); }
${P} .ds-rewind-ring [data-rw-part="2"] { --rw-arc: color-mix(in srgb, var(--rw-tone) 50%, var(--rw-ground)); }
${P} .ds-rewind-ring [data-rw-part="3"] { --rw-arc: rgba(255, 255, 255, 0.4); }
${P} .ds-rewind-ring__chart circle { stroke: var(--rw-arc); }
${P} .ds-rewind-ring__legend { display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--u) * 34), 1fr)); gap: calc(var(--u) * 1.6) calc(var(--u) * 4); flex: 1 1 auto; min-width: 0; }
${P} .ds-rewind-ring__item { display: grid; grid-template-columns: calc(var(--u) * 2.4) auto minmax(0, 1fr); align-items: baseline; gap: calc(var(--u) * 1.6); padding: calc(var(--u) * 1.4) calc(var(--u) * 2); border-radius: calc(var(--u) * 1.4); background: var(--rw-panel); }
${P} .ds-rewind-ring__item::before { content: ""; width: calc(var(--u) * 2.4); height: calc(var(--u) * 2.4); border-radius: 50%; background: var(--rw-arc); }
${P} .ds-rewind-ring__value { font-size: calc(var(--u) * 5); font-weight: 800; font-variant-numeric: tabular-nums; }
${P} .ds-rewind-ring__name { font-size: calc(var(--u) * 3.2); overflow-wrap: break-word; color: var(--rw-dim); }
${P} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring { flex-direction: column; align-items: stretch; }
${P} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__chart { width: calc(var(--u) * 26); height: calc(var(--u) * 26); align-self: center; }
${P} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__legend { grid-template-columns: 1fr; gap: calc(var(--u) * 1); }
/* Tall, a ring sits beside a one-column legend and keeps the height its legend needs. */
${P} [data-rw-orientation="vertical"] .ds-rewind-ring, ${P} [data-rw-orientation="vertical"] .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring { flex: none; flex-direction: row; align-items: center; gap: calc(var(--u) * 4); }
${P} [data-rw-orientation="vertical"] .ds-rewind-ring__chart { width: calc(var(--u) * 20); height: calc(var(--u) * 20); }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs[data-rw-lists="2"] { grid-auto-rows: max-content; gap: calc(var(--u) * 2.4); }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__chart { width: calc(var(--u) * 11); height: calc(var(--u) * 11); }
${P} [data-rw-orientation="vertical"] .ds-rewind-ring__legend, ${P} [data-rw-orientation="vertical"] .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__legend { grid-template-columns: minmax(0, 1fr); gap: calc(var(--u) * 1); }
${P} [data-rw-orientation="vertical"] .ds-rewind-ring__item { gap: calc(var(--u) * 1.2); padding: calc(var(--u) * 0.8) calc(var(--u) * 1.6); }
${P} [data-rw-orientation="vertical"] .ds-rewind-ring__value { font-size: calc(var(--u) * 4); }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__item { padding: calc(var(--u) * 0.6) calc(var(--u) * 1.4); }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__value { font-size: calc(var(--u) * 3.4); }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__name { font-size: calc(var(--u) * 2.6); }
${P} [data-rw-orientation="vertical"] .ds-rewind-ring__name { font-size: calc(var(--u) * 2.8); }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs:not([data-rw-lists="0"]) .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 13); }
${P} [data-rw-orientation="vertical"] .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 10); }

/* Counts side by side, as tiles; a short ranking of things with no art, with its places and bars. */
${P} .ds-rewind-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--u) * 30), 1fr)); gap: calc(var(--u) * 2); }
${P} .ds-rewind-tiles__tile { position: relative; display: flex; flex-direction: column; gap: calc(var(--u) * 0.4); padding: calc(var(--u) * 2) calc(var(--u) * 2.6); border-radius: calc(var(--u) * 1.6); background: var(--rw-panel); }
${P} .ds-rewind-tiles__value { font-size: calc(var(--u) * 6); line-height: 1; font-weight: 800; font-variant-numeric: tabular-nums; }
${P} .ds-rewind-tiles__name { font-size: calc(var(--u) * 3); color: var(--rw-dim); }
${P} .ds-rewind-tiles[data-rw-ranked] { flex: 1 1 auto; min-height: 0; max-height: calc(var(--u) * 62); grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); gap: calc(var(--u) * 3); }
${P} .ds-rewind-tiles[data-rw-ranked] .ds-rewind-tiles__tile { justify-content: flex-end; }
${P} .ds-rewind-tiles:is([data-rw-ranked="5"], [data-rw-ranked="6"]) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
${P} .ds-rewind-tiles[data-rw-ranked="1"] { grid-template-columns: minmax(0, 1fr); max-width: calc(var(--u) * 80); }
${P} .ds-rewind-tiles[data-rw-ranked] .ds-rewind-tiles__tile { gap: calc(var(--u) * 1.2); padding: calc(var(--u) * 3) calc(var(--u) * 3.4); }
${P} .ds-rewind-tiles[data-rw-ranked] .ds-rewind-tiles__value { font-size: calc(var(--u) * 11); color: var(--rw-tone); }
${P} .ds-rewind-tiles[data-rw-ranked] .ds-rewind-tiles__name { font-size: calc(var(--u) * 4); font-weight: 700; color: var(--rw-text); }
${P} .ds-rewind-tiles__place { position: absolute; top: calc(var(--u) * 2.4); right: calc(var(--u) * 3); font-size: calc(var(--u) * 4.4); font-weight: 800; color: var(--rw-faint); }
${P} [data-rw-orientation="vertical"] .ds-rewind-tiles { grid-template-columns: 1fr 1fr; gap: calc(var(--u) * 1.4); }
${P} [data-rw-orientation="vertical"] .ds-rewind-tiles[data-rw-ranked] { flex: 0 1 auto; max-height: none; grid-template-columns: 1fr; grid-auto-rows: auto; gap: calc(var(--u) * 2); }
${P} [data-rw-orientation="vertical"] .ds-rewind-tiles:is([data-rw-ranked="4"], [data-rw-ranked="5"], [data-rw-ranked="6"]) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
${P} [data-rw-orientation="vertical"] .ds-rewind-tiles[data-rw-ranked] .ds-rewind-tiles__tile { padding: calc(var(--u) * 2) calc(var(--u) * 3); }
${P} [data-rw-orientation="vertical"] .ds-rewind-tiles__tile { padding: calc(var(--u) * 1.4) calc(var(--u) * 2); }
${P} [data-rw-orientation="vertical"] .ds-rewind-tiles__value { font-size: calc(var(--u) * 4.6); }
${P} [data-rw-orientation="vertical"] .ds-rewind-tiles[data-rw-ranked] .ds-rewind-tiles__value { font-size: calc(var(--u) * 6.4); }
${P} [data-rw-orientation="vertical"] .ds-rewind-tiles__name { font-size: calc(var(--u) * 2.6); }
${P} [data-rw-kind="library"] .ds-rewind-figs[data-rw-numbers="0"] { grid-auto-flow: row; }

/* The year's most launched game: its hero across the card, its capsule and its figures. */
${P} .ds-rewind-top { display: flex; flex: 1 1 auto; min-height: 0; align-items: safe center; gap: calc(var(--u) * 6); }
${P} .ds-rewind-top > .ds-rewind-art { width: calc(var(--u) * 40); }
${P} .ds-rewind-top__text { display: flex; flex-direction: column; gap: calc(var(--u) * 2.4); min-width: 0; max-width: calc(var(--u) * 90); }
${P} .ds-rewind-top__place { display: flex; align-items: center; gap: calc(var(--u) * 2); font-size: calc(var(--u) * 3.8); font-weight: 700; }
${P} .ds-rewind-top__number { display: grid; flex: none; place-items: center; width: calc(var(--u) * 8); height: calc(var(--u) * 8); border-radius: 50%; background: var(--rw-tone); color: var(--rw-ground); font-size: calc(var(--u) * 5); font-weight: 800; }
${P} .ds-rewind-top__name {
  font-size: calc(var(--u) * 9); line-height: 1.05; font-weight: 800; overflow-wrap: anywhere; text-shadow: 0 calc(var(--u) * 0.4) calc(var(--u) * 2) rgba(0, 0, 0, 0.6);
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
}
${P} .ds-rewind-top__figures { display: flex; flex-wrap: wrap; align-items: flex-end; gap: calc(var(--u) * 2) calc(var(--u) * 7); }
${P} .ds-rewind-top .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 14); }
${P} .ds-rewind-share { display: flex; flex-direction: column; gap: calc(var(--u) * 1.2); }
${P} .ds-rewind-share__track { display: block; width: min(100%, calc(var(--u) * 70)); height: calc(var(--u) * 1.4); border-radius: 999px; background: var(--rw-track); }
${P} .ds-rewind-share__fill { display: block; height: 100%; border-radius: 999px; background: var(--rw-tone); transform-origin: left center; }
${P} .ds-rewind-share__text { font-size: calc(var(--u) * 3.2); color: var(--rw-dim); }
${P} [data-rw-orientation="vertical"] .ds-rewind-top { display: grid; grid-template-columns: auto minmax(0, 1fr); grid-auto-rows: max-content; align-content: safe end; align-items: end; gap: calc(var(--u) * 2) calc(var(--u) * 4); }
${P} [data-rw-orientation="vertical"] .ds-rewind-top__text { display: contents; }
${P} [data-rw-orientation="vertical"] .ds-rewind-top > .ds-rewind-art { width: calc(var(--u) * 15); }
${P} [data-rw-orientation="vertical"] :is(.ds-rewind-top__name, .ds-rewind-top__figures, .ds-rewind-share) { grid-column: 1 / -1; }
${P} [data-rw-orientation="vertical"] .ds-rewind-top__name { font-size: calc(var(--u) * 7); }
${P} [data-rw-orientation="vertical"] .ds-rewind-top .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 10); }

/* The personalities: the games that earned the main one on shelves, its emblem beside its role,
 * its name large, what it means, and its evidence as a gauge of the value against the threshold,
 * which sits halfway. */
${P} .ds-rewind-dna__text { display: flex; flex-direction: column; gap: calc(var(--u) * 5); min-width: 0; }
${P} .ds-rewind-persona { display: flex; flex-direction: column; gap: calc(var(--u) * 1.4); min-width: 0; }
${P} .ds-rewind-persona__role { display: flex; align-items: center; gap: calc(var(--u) * 1.6); font-size: calc(var(--u) * 3.2); font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--rw-dim); }
${P} .ds-rewind-persona__emblem { flex: 0 0 auto; width: calc(var(--u) * 7); height: calc(var(--u) * 7); padding: calc(var(--u) * 1); border-radius: 50%; background: var(--rw-panel); color: var(--rw-text); }
${P} .ds-rewind-persona__name { font-size: calc(var(--u) * 6); line-height: 1.05; font-weight: 800; }
${P} .ds-rewind-persona[data-rw-main] .ds-rewind-persona__name { font-size: calc(var(--u) * 10); color: var(--rw-tone); overflow-wrap: break-word; }
${P} .ds-rewind-persona__desc { font-size: calc(var(--u) * 3.8); }
${P} .ds-rewind-persona__evidence { display: flex; flex-direction: column; gap: calc(var(--u) * 1.4); font-size: calc(var(--u) * 3); color: var(--rw-dim); }
${P} .ds-rewind-persona__gauge { position: relative; display: block; width: min(100%, calc(var(--u) * 70)); height: calc(var(--u) * 1.4); margin-top: calc(var(--u) * 1); border-radius: 999px; background: var(--rw-track); }
${P} .ds-rewind-persona__gauge::after { content: ""; position: absolute; left: 50%; top: calc(var(--u) * -0.8); bottom: calc(var(--u) * -0.8); width: 2px; background: var(--rw-text); }
${P} .ds-rewind-persona__fill { display: block; height: 100%; border-radius: 999px; background: var(--rw-tone); transform-origin: left center; }
${P} .ds-rewind-persona:not([data-rw-main]) :is(.ds-rewind-persona__desc, .ds-rewind-persona__gauge) { display: none; }
${P} [data-rw-orientation="vertical"] .ds-rewind-persona[data-rw-main] .ds-rewind-persona__name { font-size: calc(var(--u) * 6.6); }

/* The summary as a poster: the edition's name and period, a collage of the year's games, the main
 * figures, the personality and the first lines of the main rankings. */
${P} .ds-rewind-poster {
  display: grid; flex: 1 1 auto; min-height: 0; gap: calc(var(--u) * 3) calc(var(--u) * 6);
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); grid-template-rows: auto auto auto minmax(0, 1fr);
  grid-template-areas: "title collage" "period collage" "numbers collage" "persona lists";
}
${P} .ds-rewind-poster__title { grid-area: title; font-size: calc(var(--u) * 7); line-height: 1.02; font-weight: 800; }
${P} .ds-rewind-poster__period { grid-area: period; font-size: calc(var(--u) * 3.4); color: var(--rw-dim); }
${P} .ds-rewind-poster__collage { grid-area: collage; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: calc(var(--u) * 1.6); align-content: start; transform: rotate(-4deg); }
${P} .ds-rewind-poster__collage .ds-rewind-art:nth-child(3n + 2) { transform: translateY(calc(var(--u) * 4)); }
${P} .ds-rewind-poster__numbers { grid-area: numbers; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: calc(var(--u) * 3); }
${P} .ds-rewind-poster__numbers .ds-rewind-stat__value { font-size: calc(var(--u) * 7.5); color: var(--rw-tone); }
${P} .ds-rewind-poster__numbers .ds-rewind-stat__label { font-size: calc(var(--u) * 2.9); }
${P} .ds-rewind-poster .ds-rewind-persona { grid-area: persona; align-self: end; }
${P} .ds-rewind-poster .ds-rewind-persona[data-rw-main] .ds-rewind-persona__name { font-size: calc(var(--u) * 6); }
${P} .ds-rewind-poster .ds-rewind-persona :is(.ds-rewind-persona__desc, .ds-rewind-persona__evidence) { display: none; }
${P} .ds-rewind-poster__lists { grid-area: lists; align-self: end; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: calc(var(--u) * 4); position: relative; }
/* On a wide card the rankings also take the gap beside the personality, never its own column. */
${P} [data-rw-orientation="horizontal"] .ds-rewind-poster__lists { margin-inline-start: calc(var(--u) * -6); }
${P} .ds-rewind-poster__list ol { display: flex; flex-direction: column; gap: calc(var(--u) * 0.6); margin-top: calc(var(--u) * 1); counter-reset: rw; }
${P} .ds-rewind-poster__list li { display: flex; gap: calc(var(--u) * 1.6); font-size: calc(var(--u) * 3.2); counter-increment: rw; }
${P} .ds-rewind-poster__list li::before { content: counter(rw); min-width: calc(var(--u) * 3); font-weight: 800; color: var(--rw-tone); }
${P} .ds-rewind-poster__name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${P} .ds-rewind-poster__value { font-weight: 700; font-variant-numeric: tabular-nums; }
${P} .ds-rewind-poster .ds-rewind-list__title { font-size: calc(var(--u) * 3); text-transform: uppercase; letter-spacing: 0.06em; color: var(--rw-dim); }
${P} [data-rw-orientation="vertical"] .ds-rewind-poster {
  grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto auto auto minmax(0, 1fr);
  grid-template-areas: "collage" "title" "period" "numbers" "persona" "lists"; gap: calc(var(--u) * 2.2);
}
${P} [data-rw-orientation="vertical"] .ds-rewind-poster__title { font-size: calc(var(--u) * 6); }
${P} [data-rw-orientation="vertical"] .ds-rewind-poster__collage { transform: none; margin-inline: calc(var(--u) * 9); }
${P} [data-rw-orientation="vertical"] .ds-rewind-poster__collage .ds-rewind-art:nth-child(n + 4) { display: none; }
${P} [data-rw-orientation="vertical"] .ds-rewind-poster__numbers { grid-template-columns: minmax(0, 1fr); gap: calc(var(--u) * 1.2); }
${P} [data-rw-orientation="vertical"] .ds-rewind-poster__numbers .ds-rewind-stat { flex-direction: row; align-items: baseline; gap: calc(var(--u) * 2.4); }
${P} [data-rw-orientation="vertical"] .ds-rewind-poster__numbers .ds-rewind-stat__value { flex: 0 0 calc(var(--u) * 17); font-size: calc(var(--u) * 6); }
${P} [data-rw-orientation="vertical"] .ds-rewind-poster .ds-rewind-persona[data-rw-main] .ds-rewind-persona__name { font-size: calc(var(--u) * 5); }
${P} [data-rw-orientation="vertical"] .ds-rewind-poster .ds-rewind-persona__role { font-size: calc(var(--u) * 2.8); }
${P} [data-rw-orientation="vertical"] .ds-rewind-poster__lists { display: none; }

/* The story: a modal over the whole room between the client's top bar and its footer, its top
 * line over the card, which takes all the room a wide or a tall card can. */
${P} .sh-modal:has(.ds-rewind-story) {
  box-sizing: border-box; width: 100cqw; max-width: none; height: 100cqh; max-height: none; border-radius: 0;
  padding: 10px 16px 14px; background: rgba(10, 12, 17, 0.94); box-shadow: none;
}
${P} .sh-modal-band:has(.ds-rewind-story) { padding: 0; }
/* A modal stack draws over the whole window: there the story takes the room the plugin's own
 * dialog layer has, between the client's top bar and its footer, and the band's own room under
 * the top bar would only push it down. */
${MODAL} .sh-modal-band:has(.ds-rewind-story) {
  position: fixed; inset: var(--ds-status-bar-height, 40px) 0 var(--ds-footer-bar-height, 42px); margin: 0; container-type: size;
  display: flex; align-items: center; justify-content: center; overflow: hidden;
}
${P} .sh-modal:has(.ds-rewind-story) > .sh-modal__title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
${P} .sh-modal:has(.ds-rewind-story) > .sh-modal__body { margin: 0; padding: 0; overflow: hidden; }
${P} .ds-rewind-story { display: flex; flex: 1 1 auto; min-height: 0; height: 100%; }
${P} .ds-rewind-story > .sh-slides { flex: 1 1 auto; padding: 0; gap: 10px; }
${P} .ds-rewind-story .sh-slides__actions { align-items: center; }
${P} .ds-rewind-story .sh-slides__stage { container-type: size; }
${P} .ds-rewind-story .sh-slides__slide { display: grid; place-items: center; }
${P} .ds-rewind-story .ds-rewind-slide { width: min(100cqw, 100cqh * 16 / 9); }
${P} .ds-rewind-story .ds-rewind-slide[data-rw-orientation="vertical"] { width: min(100cqw, 100cqh * 9 / 16); }

/* The export's preview: as tall as the picture at the dialog's width, giving up height to the
 * dialog's controls and buttons; inside it the picture is as large as both its width and height
 * allow. */
${P} .ds-rewind-export__preview {
  display: grid; place-items: center; flex: 0 1 auto; min-height: 6em;
  aspect-ratio: var(--ds-export-ratio); container-type: size;
}
${P} .ds-rewind-export__preview > .sh-picture-preview {
  width: min(100cqw, 100cqh * var(--ds-export-ratio));
}

/* The Home's card of a new edition: the shelf with the recap's symbol and the text, over the
 * year's covers faded into the card's ground, the buttons sharing its whole width. Where the Home
 * gives it the client's header to reach behind, its ground goes up to the screen's edge, its
 * content rises to the header's lower edge, its foot is a little shorter and its top corners
 * meet the edge square. */
${P} .ds-rewind-notice {
  --rw-ground: var(--ds-page-bg, #0e141b);
  --rw-reach: var(--ds-home-top-reach, 0px);
  --rw-top-corner: max(0px, var(--ds-radius-md, 6px) - var(--rw-reach));
  position: relative; isolation: isolate; display: flex; flex-direction: column; gap: 12px;
  overflow: hidden; border-radius: var(--ds-radius-md, 6px);
  padding: max(20px, calc(8px + var(--rw-reach))) 16px max(14px, calc(22px - var(--rw-reach)));
  border-start-start-radius: var(--rw-top-corner); border-start-end-radius: var(--rw-top-corner);
  background:
    linear-gradient(var(--ds-surface, transparent), var(--ds-surface, transparent)),
    var(--rw-ground);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
}
/* The covers lean as the poster's collage does, each lying a little over the one before. */
${P} .ds-rewind-notice__covers {
  position: absolute; inset: -12% -4% -12% 30%; z-index: -2; display: flex;
  justify-content: flex-end; align-items: center; pointer-events: none; transform: rotate(-4deg);
}
${P} .ds-rewind-notice__covers > * {
  height: 100%; aspect-ratio: 2 / 3; flex-shrink: 0; object-fit: cover; border-radius: 4px;
  background: var(--ds-surface-hi, rgba(255, 255, 255, 0.08));
  box-shadow: -6px 0 12px rgba(0, 0, 0, 0.45);
}
${P} .ds-rewind-notice__covers > * + * { margin-inline-start: -2.5%; }
${P} .ds-rewind-notice::after {
  content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background: linear-gradient(90deg, var(--rw-ground) 35%,
    color-mix(in srgb, var(--rw-ground) 55%, transparent) 75%,
    color-mix(in srgb, var(--rw-ground) 35%, transparent));
}
${P} .ds-rewind-notice__main { display: flex; align-items: center; gap: 16px; }
${P} .ds-rewind-notice__art { height: 3em; width: auto; flex-shrink: 0; }
${P} .ds-rewind-notice__text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
${P} .ds-rewind-notice__title {
  color: var(--sh-text-strong, #fff); font-size: 1.15em; font-weight: 700;
}
${P} .ds-rewind-notice__about { color: var(--ds-text-dim, #b8bcbf); }

/* Entrances, in the story only: bars and columns grow, the shelves and the lead figures rise. None
 * with reduced motion, the recap's or the system's. */
@keyframes ds-rewind-grow-x { from { transform: scaleX(0); } }
@keyframes ds-rewind-grow-y { from { transform: scaleY(0); } }
@keyframes ds-rewind-rise { from { opacity: 0; transform: translateY(calc(var(--u) * 4)); } }
@keyframes ds-rewind-turn { from { opacity: 0; transform: rotate(-150deg); } }
${P} .ds-rewind-story :is(.ds-rewind-rank__bar, .ds-rewind-persona__fill, .ds-rewind-share__fill) { animation: ds-rewind-grow-x 700ms cubic-bezier(0.2, 0.7, 0.2, 1) both; }
${P} .ds-rewind-story .ds-rewind-columns__bar { animation: ds-rewind-grow-y 700ms cubic-bezier(0.2, 0.7, 0.2, 1) both; }
${P} .ds-rewind-story :is(.ds-rewind-stat[data-rw-lead], .ds-rewind-opener__title, .ds-rewind-top__name, .ds-rewind-persona[data-rw-main] .ds-rewind-persona__name) { animation: ds-rewind-rise 600ms ease-out both; }
${P} .ds-rewind-story :is(.ds-rewind-opener__emblem, .ds-rewind-shelves) { animation: ds-rewind-rise 900ms ease-out both; }
${P} .ds-rewind-story .ds-rewind-ring__chart { animation: ds-rewind-turn 800ms ease-out both; }
${P} .ds-rewind-story .sh-slides[data-sh-motion="reduced"] .ds-rewind-slide * { animation: none !important; }
@media (prefers-reduced-motion: reduce) {
  ${P} .ds-rewind-story .ds-rewind-slide * { animation: none !important; }
}

/* The archive: the edition's name and actions, then every card, one wide card to a row, three tall
 * ones or two square ones; a card shows the focus as a ring. */
${P} .ds-rewind-archive { box-sizing: border-box; padding: calc(env(safe-area-inset-top, 0px) + 56px) 24px 48px; }
${P} .ds-rewind-archive__head { display: flex; flex-direction: column; gap: 6px; margin-bottom: 18px; }
${P} .ds-rewind-archive__title { margin: 0; font-size: 26px; line-height: 1.15; font-weight: 800; color: var(--ds-text); }
${P} .ds-rewind-archive__period { margin: 0; color: var(--ds-text-dim); }
${P} .ds-rewind-archive__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; }
${P} .ds-rewind-archive__gallery { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; max-width: 900px; }
${P} [data-rw-orientation="vertical"] .ds-rewind-archive__gallery { grid-template-columns: repeat(3, minmax(0, 1fr)); max-width: 900px; }
${P} .ds-rewind-archive__item { border-radius: var(--ds-radius-lg); outline: none; }
${P} .ds-rewind-archive__item:is(.sh-focus, .gpfocus, :focus-visible) { box-shadow: 0 0 0 3px var(--ds-accent); }

/* The square layout: a card as high as a tall one and nearly twice as wide. It stacks a card's
 * parts as the tall one does, and lays some of them side by side again. */
${P} .ds-rewind-slide${SQUARE} { --u: 0.9cqw; aspect-ratio: 1; }
${P} ${SQUARE} .ds-rewind-backdrop::after {
  background: linear-gradient(0deg, var(--rw-ground) 0%, color-mix(in srgb, var(--rw-ground) 90%, transparent) 45%, color-mix(in srgb, var(--rw-ground) 55%, transparent));
}
${P} ${SQUARE} .ds-rewind-backdrop[data-rw-full]::after {
  background: linear-gradient(0deg, var(--rw-ground) 12%, color-mix(in srgb, var(--rw-ground) 86%, transparent) 50%, color-mix(in srgb, var(--rw-ground) 20%, transparent));
}
${P} ${SQUARE} :is(.ds-rewind-opener, .ds-rewind-dna) { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); align-items: safe end; }
${P} ${SQUARE} :is(.ds-rewind-opener, .ds-rewind-dna) > .ds-rewind-shelves { order: 0; align-self: start; }
${P} ${SQUARE} .ds-rewind-opener:not([data-rw-art]) { grid-template-rows: minmax(0, 1fr) auto; }
${P} ${SQUARE} .ds-rewind-opener .ds-rewind-shelves { align-items: center; }
${P} ${SQUARE} .ds-rewind-opener .ds-rewind-shelves__shelf { width: calc(var(--u) * 60); }
${P} ${SQUARE} .ds-rewind-dna .ds-rewind-shelves { flex-direction: row; justify-content: center; }
${P} ${SQUARE} .ds-rewind-dna .ds-rewind-shelves__shelf { flex: 0 0 calc(50% - var(--u) * 1.5); }
${P} ${SQUARE} .ds-rewind-opener__emblem { order: 0; width: calc(var(--u) * 30); height: calc(var(--u) * 30); max-height: 100%; align-self: center; }
${P} ${SQUARE} .ds-rewind-opener__title { font-size: calc(var(--u) * 7.4); }
${P} ${SQUARE} .ds-rewind-opener .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 9); }
${P} ${SQUARE} .ds-rewind-opener__figures { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start; gap: calc(var(--u) * 2) calc(var(--u) * 3); }
${P} ${SQUARE} .ds-rewind-opener .ds-rewind-stat__label { max-width: none; }
${P} ${SQUARE} .ds-rewind-opener .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__label { font-size: calc(var(--u) * 3.6); }
${P} ${SQUARE} .ds-rewind-figs { grid-auto-flow: row; grid-auto-rows: auto; align-content: start; }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="0"] { align-content: safe end; gap: calc(var(--u) * 5); }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="0"] .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 14); }
${P} ${SQUARE} .ds-rewind-figs__numbers { justify-content: flex-start; }
${P} ${SQUARE} .ds-rewind-part { flex-direction: row; align-items: center; gap: calc(var(--u) * 5); }
${P} ${SQUARE} .ds-rewind-part__squares { grid-template-columns: repeat(10, calc(var(--u) * 2.8)); gap: calc(var(--u) * 0.7); }
${P} ${SQUARE} .ds-rewind-rank { grid-template-rows: none; grid-auto-flow: row; grid-auto-rows: minmax(0, 1fr); }
${P} ${SQUARE} .ds-rewind-rank .ds-rewind-art { width: calc(var(--u) * 13); }
${P} ${SQUARE} .ds-rewind-rank__place { font-size: calc(var(--u) * 4.6); min-width: calc(var(--u) * 4); }
${P} ${SQUARE} .ds-rewind-rank__name { font-size: calc(var(--u) * 3.4); -webkit-line-clamp: 1; }
${P} ${SQUARE} .ds-rewind-rank__value { font-size: calc(var(--u) * 3.2); }
${P} ${SQUARE} .ds-rewind-rank:is([data-rw-lines="1"], [data-rw-lines="2"], [data-rw-lines="3"]) { height: auto; grid-auto-rows: calc(var(--u) * 11); }
${P} ${SQUARE} .ds-rewind-columns { gap: calc(var(--u) * 0.6); }
${P} ${SQUARE} :is(.ds-rewind-columns__value, .ds-rewind-columns__label) { font-size: calc(var(--u) * 2.4); }
/* A ring is larger beside its legend, and two lists stand side by side under the numbers. */
${P} ${SQUARE} .ds-rewind-ring { flex: none; flex-direction: row; align-items: center; gap: calc(var(--u) * 4); }
${P} ${SQUARE} .ds-rewind-ring__chart { width: calc(var(--u) * 30); height: calc(var(--u) * 30); }
${P} ${SQUARE} .ds-rewind-ring__legend { grid-template-columns: minmax(0, 1fr); gap: calc(var(--u) * 1); }
${P} ${SQUARE} .ds-rewind-ring__item { gap: calc(var(--u) * 1.2); padding: calc(var(--u) * 0.8) calc(var(--u) * 1.6); }
${P} ${SQUARE} .ds-rewind-ring__value { font-size: calc(var(--u) * 4); }
${P} ${SQUARE} .ds-rewind-ring__name { font-size: calc(var(--u) * 2.8); }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="2"] { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: max-content; gap: calc(var(--u) * 2.4) calc(var(--u) * 5); }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-figs__numbers { grid-column: 1 / -1; }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring { flex: none; flex-direction: row; align-items: center; gap: calc(var(--u) * 4); }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__chart { width: calc(var(--u) * 16); height: calc(var(--u) * 16); }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__legend { grid-template-columns: minmax(0, 1fr); gap: calc(var(--u) * 1); }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__item { padding: calc(var(--u) * 0.6) calc(var(--u) * 1.4); }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__value { font-size: calc(var(--u) * 3.4); }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-ring__name { font-size: calc(var(--u) * 2.6); }
${P} ${SQUARE} .ds-rewind-figs:not([data-rw-lists="0"]) .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 13); }
${P} ${SQUARE} .ds-rewind-figs[data-rw-lists="2"] .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 10); }
/* The library's tiles three to a row, ranked tiles two, or three for five or six. */
${P} ${SQUARE} .ds-rewind-tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: calc(var(--u) * 1.4); }
${P} ${SQUARE} .ds-rewind-tiles[data-rw-ranked] { flex: 0 1 auto; max-height: none; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: auto; gap: calc(var(--u) * 2); }
${P} ${SQUARE} .ds-rewind-tiles:is([data-rw-ranked="5"], [data-rw-ranked="6"]) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
${P} ${SQUARE} .ds-rewind-tiles[data-rw-ranked="1"] { grid-template-columns: minmax(0, 1fr); }
${P} ${SQUARE} .ds-rewind-tiles__tile { padding: calc(var(--u) * 1.4) calc(var(--u) * 2); }
${P} ${SQUARE} .ds-rewind-tiles[data-rw-ranked] .ds-rewind-tiles__tile { padding: calc(var(--u) * 2) calc(var(--u) * 3); }
${P} ${SQUARE} .ds-rewind-tiles__value { font-size: calc(var(--u) * 4.6); }
${P} ${SQUARE} .ds-rewind-tiles[data-rw-ranked] .ds-rewind-tiles__value { font-size: calc(var(--u) * 8); }
${P} ${SQUARE} .ds-rewind-tiles__name { font-size: calc(var(--u) * 2.6); }
${P} ${SQUARE} .ds-rewind-tiles[data-rw-ranked] .ds-rewind-tiles__name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
/* The most launched game's art beside its place and name, its figures under both. */
${P} ${SQUARE} .ds-rewind-top { display: grid; grid-template-columns: auto minmax(0, 1fr); grid-auto-rows: max-content; align-content: safe end; align-items: end; gap: calc(var(--u) * 2) calc(var(--u) * 4); }
${P} ${SQUARE} .ds-rewind-top__text { display: contents; }
${P} ${SQUARE} .ds-rewind-top > .ds-rewind-art { grid-row: 1 / 3; align-self: end; width: calc(var(--u) * 22); }
${P} ${SQUARE} .ds-rewind-top__place { align-self: end; min-width: 0; overflow-wrap: anywhere; hyphens: auto; }
${P} ${SQUARE} .ds-rewind-top__name { grid-column: 2; align-self: start; font-size: calc(var(--u) * 7.4); }
${P} ${SQUARE} :is(.ds-rewind-top__figures, .ds-rewind-share) { grid-column: 1 / -1; }
${P} ${SQUARE} .ds-rewind-top .ds-rewind-stat[data-rw-lead] .ds-rewind-stat__value { font-size: calc(var(--u) * 10); }
${P} ${SQUARE} .ds-rewind-persona[data-rw-main] .ds-rewind-persona__name { font-size: calc(var(--u) * 6.6); }
/* The summary: the collage across the top, and the first lines of the rankings close it. */
${P} ${SQUARE} .ds-rewind-poster {
  grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto auto auto minmax(0, 1fr);
  grid-template-areas: "collage" "title" "period" "numbers" "persona" "lists"; gap: calc(var(--u) * 2.2);
}
${P} ${SQUARE} .ds-rewind-poster__title { font-size: calc(var(--u) * 6); }
${P} ${SQUARE} .ds-rewind-poster__collage { grid-template-columns: repeat(3, calc(var(--u) * 14)); justify-content: center; gap: calc(var(--u) * 3); transform: none; padding-bottom: calc(var(--u) * 3); }
${P} ${SQUARE} .ds-rewind-poster__collage .ds-rewind-art:nth-child(3n + 2) { transform: translateY(calc(var(--u) * 3)); }
${P} ${SQUARE} .ds-rewind-poster__numbers .ds-rewind-stat__value { font-size: calc(var(--u) * 6); }
${P} ${SQUARE} .ds-rewind-poster .ds-rewind-persona[data-rw-main] .ds-rewind-persona__name { font-size: calc(var(--u) * 5); }
${P} ${SQUARE} .ds-rewind-poster__lists { grid-template-columns: repeat(2, minmax(0, 1fr)); align-self: start; }
${P} .ds-rewind-story .ds-rewind-slide${SQUARE} { width: min(100cqw, 100cqh); }
${P} ${SQUARE} .ds-rewind-archive__gallery { grid-template-columns: repeat(2, minmax(0, 1fr)); }
`;
