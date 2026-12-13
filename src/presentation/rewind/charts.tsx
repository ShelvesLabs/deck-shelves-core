// A card's figures as they are drawn: a number with its label, a ranking, columns by month or hour,
// the shares of a whole as a ring, counts side by side, and a count's part of its whole as a
// hundred squares. Every value shows as text, and nothing here is a focus stop.
import type { CSSProperties } from "react";
import { GameArt } from "./art";
import { type FigureEntry, type FigureView, tiledRanking } from "./figures";
import type { Part } from "./views";

type List = Extract<FigureView, { kind: "list" }>;

const share = (value: number, max: number) =>
  ({ "--rw-share": `${max > 0 ? Math.round((value / max) * 1000) / 10 : 0}%` }) as CSSProperties;

const most = (entries: readonly FigureEntry[]) => Math.max(0, ...entries.map((e) => e.amount));

export function Stat({
  figure,
  lead,
}: {
  figure: Extract<FigureView, { kind: "number" }>;
  lead?: boolean;
}) {
  return (
    <p className="ds-rewind-stat" data-rw-lead={lead ? "true" : undefined}>
      <span className="ds-rewind-stat__value">{figure.value}</span>
      <span className="ds-rewind-stat__label">{figure.label}</span>
      {figure.note ? <span className="ds-rewind-stat__note">{figure.note}</span> : null}
    </p>
  );
}

function RankLine({ entry, place, max }: { entry: FigureEntry; place: number; max: number }) {
  return (
    <li
      className="ds-rewind-rank__line"
      data-rw-art={entry.appId === undefined ? undefined : "true"}
    >
      <span className="ds-rewind-rank__place">{place}</span>
      {entry.appId === undefined ? null : (
        <GameArt appId={entry.appId} name={entry.name} look="wide" />
      )}
      <span className="ds-rewind-rank__name">{entry.name}</span>
      <span className="ds-rewind-rank__value">{entry.value}</span>
      <span className="ds-rewind-rank__track" aria-hidden="true">
        <span className="ds-rewind-rank__bar" style={share(entry.amount, max)} />
      </span>
    </li>
  );
}

function Ranking({ figure }: { figure: List }) {
  const max = most(figure.entries);
  return (
    <ol className="ds-rewind-rank" data-rw-lines={figure.entries.length}>
      {figure.entries.map((entry, i) => (
        <RankLine key={entry.key} entry={entry} place={i + 1} max={max} />
      ))}
    </ol>
  );
}

function Columns({ figure }: { figure: List }) {
  const max = most(figure.entries);
  return (
    <ol className="ds-rewind-columns" data-rw-count={figure.entries.length}>
      {figure.entries.map((entry) => (
        <li key={entry.key} className="ds-rewind-columns__column">
          <span className="ds-rewind-columns__value">{entry.value}</span>
          <span className="ds-rewind-columns__plot" aria-hidden="true">
            <span className="ds-rewind-columns__bar" style={share(entry.amount, max)} />
          </span>
          <span className="ds-rewind-columns__label">{entry.name}</span>
        </li>
      ))}
    </ol>
  );
}

const RING = 2 * Math.PI * 40;

// Each arc starts where the ones before it end, as a share of the whole circle.
function arcs(entries: readonly FigureEntry[]) {
  const whole = entries.reduce((sum, e) => sum + e.amount, 0) || 1;
  let before = 0;
  return entries.map((e) => {
    const length = (e.amount / whole) * RING;
    const start = before;
    before += length;
    return { key: e.key, length, start };
  });
}

function Ring({ figure }: { figure: List }) {
  return (
    <div className="ds-rewind-ring">
      <svg className="ds-rewind-ring__chart" viewBox="0 0 100 100" aria-hidden="true">
        {arcs(figure.entries).map((arc, i) => (
          <circle
            key={arc.key}
            cx="50"
            cy="50"
            r="40"
            data-rw-part={i % 4}
            strokeDasharray={`${arc.length} ${RING - arc.length}`}
            strokeDashoffset={-arc.start}
          />
        ))}
      </svg>
      <ul className="ds-rewind-ring__legend">
        {figure.entries.map((entry, i) => (
          <li key={entry.key} className="ds-rewind-ring__item" data-rw-part={i % 4}>
            <span className="ds-rewind-ring__value">{entry.value}</span>
            <span className="ds-rewind-ring__name">{entry.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Tiles({ figure }: { figure: List }) {
  return (
    <ul className="ds-rewind-tiles">
      {figure.entries.map((entry) => (
        <li key={entry.key} className="ds-rewind-tiles__tile">
          <span className="ds-rewind-tiles__value">{entry.value}</span>
          <span className="ds-rewind-tiles__name">{entry.name}</span>
        </li>
      ))}
    </ul>
  );
}

// A short ranking of things with no art reads as tiles, each with its share of the first.
function RankTiles({ figure }: { figure: List }) {
  const max = most(figure.entries);
  return (
    <ol className="ds-rewind-tiles" data-rw-ranked={figure.entries.length}>
      {figure.entries.map((entry, i) => (
        <li key={entry.key} className="ds-rewind-tiles__tile">
          <span className="ds-rewind-tiles__place">{i + 1}</span>
          <span className="ds-rewind-tiles__value">{entry.value}</span>
          <span className="ds-rewind-tiles__name">{entry.name}</span>
          <span className="ds-rewind-rank__track" aria-hidden="true">
            <span className="ds-rewind-rank__bar" style={share(entry.amount, max)} />
          </span>
        </li>
      ))}
    </ol>
  );
}

const DRAWN = { rank: Ranking, series: Columns, share: Ring, tiles: Tiles };

export function ListFigure({ figure }: { figure: List }) {
  const Drawn = tiledRanking(figure) ? RankTiles : DRAWN[figure.shape];
  return (
    <section className="ds-rewind-list" data-rw-shape={figure.shape}>
      <h3 className="ds-rewind-list__title">{figure.label}</h3>
      <Drawn figure={figure} />
      {figure.note ? <p className="ds-rewind-list__note">{figure.note}</p> : null}
    </section>
  );
}

const SQUARES = 100;

/** A count's part of its whole: the hundred squares of the whole, the part's share lit. */
export function PartOf({ part }: { part: Part }) {
  const lit = Math.round(part.share * SQUARES);
  return (
    <div className="ds-rewind-part">
      <span className="ds-rewind-part__squares" aria-hidden="true">
        {Array.from({ length: SQUARES }, (_, i) => (
          // The squares only count, so their place is their key.
          <span key={i} data-rw-lit={i < lit ? "true" : undefined} />
        ))}
      </span>
      <p className="ds-rewind-part__text">
        <span className="ds-rewind-part__share">{part.shareText}</span>
        <span className="ds-rewind-part__of">{part.text}</span>
        <span className="ds-rewind-part__label">{part.label}</span>
      </p>
    </div>
  );
}
