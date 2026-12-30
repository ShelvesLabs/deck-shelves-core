// The controls that stay where the user turned them off, so a press made by mistake is undone there
// and the focus keeps its row.
import { useEffect, useReducer, useState } from "react";
import type { Surface } from "../../settings/control-list";
import { drawnWhenOff, drawnWhileOn } from "../../settings/controls";
import type { Presentation } from "../facade";
import { useScreen } from "../screen";

type Doc = Record<string, unknown>;

const subscribeShown = (
  { ports }: Presentation,
  surface: Surface,
  listener: (shown: boolean) => void,
) =>
  surface === "column"
    ? ports.sidecar?.subscribeOpen(listener)
    : ports.quickAccess?.subscribeShown(listener);

// Turned off at a level that draws it anyway, a control goes by the level again.
function keepIn(staying: Set<string>, doc: Doc, surface: Surface) {
  for (const id of drawnWhileOn(doc)) {
    if (drawnWhenOff(doc, surface, id)) staying.delete(id);
    else staying.add(id);
  }
}

/** The controls that were last on, since the user came to the surface, at a level that draws them
 *  only then. */
export function useStaying(doc: Doc | undefined, surface: Surface): ReadonlySet<string> {
  const { facade } = useScreen();
  const [staying] = useState(() => new Set<string>());
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // The place may keep the surface drawn while it is away.
  useEffect(
    () =>
      subscribeShown(facade, surface, (shown) => {
        if (shown) return;
        staying.clear();
        redraw();
      }),
    [facade, surface, staying],
  );
  if (doc) keepIn(staying, doc, surface);
  return staying;
}
