// The panel's controls that act only through something the place gives: a control named here is
// drawn where the edition filled what it needs, and every other control everywhere.
import type { AppMenuPort, HomePort, RecentsPort } from "../ports";

/** The ports the panel's controls act through. */
export interface PlacePorts {
  readonly home?: HomePort;
  readonly recents?: RecentsPort;
  readonly appMenu?: AppMenuPort;
}

type Given = (ports: PlacePorts) => unknown;

const hidesBlocks: Given = (ports) => ports.home?.hideNative;
const overlay: Given = (ports) => ports.home?.overlay;

const NEEDS: Readonly<Record<string, Given>> = {
  enabled: (ports) => ports.home,
  gameContextMenuEnabled: (ports) => ports.appMenu?.entries,
  hideRecents: hidesBlocks,
  shelfHeroBackground: hidesBlocks,
  recentsReplaceSource: (ports) => ports.recents,
  hideHomeTabs: hidesBlocks,
  "section:navigation": overlay,
  contextSearchEnabled: overlay,
  contextSearchKeyboardEnabled: overlay,
  contextSearchOnEnter: overlay,
  contextSearchLook: overlay,
  sideNavEnabled: overlay,
};

/** Whether the place gives what a control of the panel acts through. */
export function placeGives(ports: PlacePorts, control: string): boolean {
  const need = NEEDS[control];
  return !need || need(ports) !== undefined;
}

/** The text key of the one line the panel says of its place: it has no Home for the shelves, it
 *  leaves controls out, or nothing. */
export function placeLine(ports: PlacePorts): string | undefined {
  if (!ports.home) return "place_without_home";
  const whole = Object.values(NEEDS).every((need) => need(ports) !== undefined);
  return whole ? undefined : "place_controls_left_out";
}
