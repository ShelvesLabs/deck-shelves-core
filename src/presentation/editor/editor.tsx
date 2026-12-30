// The shelf editor: one editor for every kind of shelf, its tabs and fields as the kind has them.
import type { ComponentType } from "react";
import type { Screen } from "../screen";
import { withSteamCollection } from "../steam-collections/tab";
import { type EditorOpening, KindEditor, type ShelfKind } from "./kind";
import { SHELF_KIND } from "./shelf-kind";
import { SMART_KIND } from "./smart-kind";

type Doc = Record<string, unknown>;

export type { EditorOpening, ShelfKind } from "./kind";

interface EditorProps {
  readonly shelf: Doc;
  readonly opening: EditorOpening;
  readonly close: () => void;
}

const SHELF = withSteamCollection(SHELF_KIND);
const SMART = withSteamCollection(SMART_KIND);

const KINDS: Readonly<Record<ShelfKind, ComponentType<EditorProps>>> = {
  shelf: (p) => <KindEditor kind={SHELF} {...p} />,
  smart: (p) => <KindEditor kind={SMART} {...p} />,
};

export function ShelfEditor(p: EditorProps) {
  const Kind = KINDS[p.opening.kind];
  return <Kind {...p} />;
}

/** The kind of a stored shelf, by whether it is in the smart shelves' list. */
export const kindOf = (smart: unknown): ShelfKind => (smart === true ? "smart" : "shelf");

/** Opens the editor of a stored shelf of any kind, or of a draft in create mode. */
export function openEditor(screen: Screen, shelf: Doc, opening: EditorOpening): void {
  screen.open((close) => <ShelfEditor shelf={shelf} opening={opening} close={close} />);
}
