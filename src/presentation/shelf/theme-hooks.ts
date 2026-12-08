// The theme hooks: data attributes an edition's theme adapters select by. Their names and values
// stay from release to release, whatever the class names become.

/** A hook that is there, as "true", or absent. */
export const hookOn = (on: boolean) => (on ? "true" : undefined);

/** The client's recents row as the plugin leaves it: hidden, filled with a shelf, or its own. */
export function clientRecents(hidden: boolean, filled: boolean): "hidden" | "filled" | "shown" {
  if (hidden) return "hidden";
  return filled ? "filled" : "shown";
}
