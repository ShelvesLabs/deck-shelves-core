// Where the editors open from: a stored shelf or smart shelf, on a tab when the entry names one.
import type { Screen } from "../screen";
import { openShelfEditor } from "./shelf-editor";
import { openSmartEditor } from "./smart-editor";

export { openCreate } from "./create";

export function openEditor(
  screen: Screen,
  shelf: Record<string, unknown>,
  smart: boolean,
  tab?: string,
): void {
  (smart ? openSmartEditor : openShelfEditor)(screen, shelf, { mode: "edit", tab });
}
