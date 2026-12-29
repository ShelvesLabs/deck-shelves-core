// What is in use above the interface level: a line in the place of its control, with what it is set
// to, the button that takes it back, and a press that goes to the level that draws it.
import { focusElement, ShCircleButton, ShNavRow, useSh } from "@shelveslabs/ui";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useLayoutEffect,
  useRef,
} from "react";
import type { Surface } from "../settings/control-list";
import { levelAbove } from "../settings/controls";
import { type InterfaceLevel, levelFields } from "../settings/level";
import type { Presentation } from "./facade";
import { SlidersIcon, XIcon } from "./icons";
import { useScreen, useTexts } from "./screen-context";
import { type Landing, STOP } from "./search-field";
import type { Translate } from "./texts";

type Doc = Record<string, unknown>;

/** The surface the lines are on: the document its levels go by, and the way to one of its controls
 *  once its level draws it. */
export interface LevelPlace {
  readonly surface: Surface;
  readonly doc: Doc;
  landing(id: string): Landing;
  land(landing: Landing): void;
}

const PlaceContext = createContext<LevelPlace | undefined>(undefined);
export const LevelPlaceProvider = PlaceContext.Provider;

export const switchLevel = (facade: Presentation, level: InterfaceLevel) =>
  facade.preferences.setFields(levelFields(level));

/** Whether a switch is on, in words. */
export const onOff = (t: Translate, on: boolean) => t(on ? "in_use_on" : "in_use_off");

const FOLLOWING = 4;

// The stops around a line, those before it first and the nearest of them ahead, since what goes
// with the line comes after it.
function stopsAround(line: HTMLElement): HTMLElement[] {
  const root = line.closest(".sh-root") ?? line.ownerDocument.body;
  const others = Array.from(root.querySelectorAll<HTMLElement>(STOP)).filter(
    (stop) => !line.contains(stop) && !stop.contains(line),
  );
  const isBefore = (stop: HTMLElement) =>
    (stop.compareDocumentPosition(line) & FOLLOWING) === FOLLOWING;
  return [...others.filter(isBefore).reverse(), ...others.filter((stop) => !isBefore(stop))];
}

/** Keeps the focus beside a line that goes while it holds it, once it and its section are gone. */
function useFocusBeside(line: RefObject<HTMLElement | null>) {
  const { ui } = useSh();
  useLayoutEffect(() => {
    const at = line.current;
    const held = () => at?.ownerDocument.activeElement ?? null;
    return () => {
      if (!at?.contains(held())) return;
      const stops = stopsAround(at);
      queueMicrotask(() => {
        if (held() === at.ownerDocument.body)
          focusElement(
            ui,
            stops.find((stop) => stop.isConnected),
          );
      });
    };
  }, [line, ui]);
}

interface WayUp {
  readonly where: string;
  readonly label: string;
  go(): void;
}

/** The level that draws a control this one leaves out, and the way there. */
function useWayUp(id: string): WayUp | undefined {
  const { facade } = useScreen();
  const t = useTexts();
  const place = useContext(PlaceContext);
  const level = place && levelAbove(place.doc, place.surface, id);
  if (!place || !level) return undefined;
  const name = t(`interface_level_${level}`);
  return {
    where: t("search_available_in", { level: name }),
    label: t("search_switch_level", { level: name }),
    go: () => void switchLevel(facade, level).then(() => place.land(place.landing(id))),
  };
}

export interface InUseProps {
  /** The declared control the line stands for. */
  readonly id: string;
  readonly label: string;
  /** What it is set to. */
  readonly value: string;
  /** Takes it back; none for what has nothing else to be. */
  readonly back?: () => void;
  /** The press that takes it back, "Turn off" unless given. */
  readonly backLabel?: string;
  readonly indent?: number;
}

function Line(p: InUseProps & { up: WayUp }) {
  const t = useTexts();
  const line = useRef<HTMLDivElement>(null);
  useFocusBeside(line);
  const { back, up } = p;
  const button = back ? (
    <ShCircleButton
      icon={<XIcon color="currentColor" />}
      label={p.backLabel ?? t("alert_turn_off")}
      onActivate={back}
    />
  ) : undefined;
  return (
    <div ref={line} className="ds-target" data-ds-in-use={p.id}>
      <ShNavRow
        label={p.label}
        description={`${p.value} · ${up.where}`}
        indent={p.indent}
        okLabel={up.label}
        onActivate={up.go}
        after={button}
      />
    </div>
  );
}

/** The line of a control in use; nothing where its level draws it. */
export function InUse(p: InUseProps) {
  const up = useWayUp(p.id);
  return up ? <Line {...p} up={up} /> : null;
}

function OwnRow({ id, up, children }: { id: string; up: WayUp; children: ReactNode }) {
  const line = useRef<HTMLDivElement>(null);
  useFocusBeside(line);
  return (
    <div ref={line} className="ds-hide-row" data-ds-in-use={id}>
      <div className="ds-hide-row__rows">{children}</div>
      <ShCircleButton icon={<SlidersIcon />} label={up.label} onActivate={up.go} />
    </div>
  );
}

/** A row that draws itself while it is on, as an edition's, with the press to its level. */
export function InUseRow({ id, children }: { id: string; children: ReactNode }) {
  const up = useWayUp(id);
  return up ? (
    <OwnRow id={id} up={up}>
      {children}
    </OwnRow>
  ) : null;
}
