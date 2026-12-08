// The place's own pages for the plugin: a link shows only for a page the place opens.
import type { HostPage, HostPagePort } from "../ports";

/** The call that opens one of the place's pages; none when the place does not open it. */
export function hostPageOpener(
  port: HostPagePort | undefined,
  page: HostPage,
): (() => void) | undefined {
  if (!port || (port.pages && !port.pages.includes(page))) return undefined;
  return () => port.open(page);
}
