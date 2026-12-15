// A toast from a screen, through the Notifications port, unless the user silenced its area, kept
// in the activation's history.
import type { ComponentType, CSSProperties } from "react";
import type { Toast, ToastKind } from "../ports";
import {
  BanIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  InfoCircleIcon,
  PersonIcon,
  RefreshIcon,
  RewindIcon,
  SparkleIcon,
  TrashIcon,
  UploadIcon,
} from "./icons";
import { hideState } from "../native/areas";
import { nowOf } from "./dates";
import { historyOf } from "./native/history";
import { nativeOf } from "./native/kept";
import type { Screen } from "./screen";

type Glyph = ComponentType<{ size?: number; style?: CSSProperties }>;

const ICONS: Readonly<Record<ToastKind, Glyph>> = {
  update: DownloadIcon,
  suggestion: SparkleIcon,
  success: CheckIcon,
  error: BanIcon,
  warning: InfoCircleIcon,
  info: InfoCircleIcon,
  export: UploadIcon,
  import: DownloadIcon,
  reset: RefreshIcon,
  copy: CopyIcon,
  profile: PersonIcon,
  delete: TrashIcon,
  rewind: RewindIcon,
};

/** The kind's icon, as the toast and the client's Notifications tab draw it. */
export function ToastIcon({ kind, size = 18 }: { kind: ToastKind; size?: number }) {
  const Icon = ICONS[kind];
  return <Icon size={size} style={{ color: "var(--ds-text, #fff)" }} />;
}

// Kept only in the client's tab: the section is there and the user hid its rows from the panel.
function onlyInClientTab(screen: Screen): boolean {
  const { facade } = screen;
  if (nativeOf(facade)?.status("notifications") !== "live") return false;
  return hideState(facade.document.current(), "notifications") === "on";
}

// The silenced areas count only while the notifications switch is off.
function silenced(screen: Screen, area?: string): boolean {
  const doc = screen.facade.document.current();
  if (doc?.notificationsDisabled !== true) return false;
  const areas = doc.notificationsDisabledAreas;
  return !area || (Array.isArray(areas) && areas.includes(area));
}

export function toast(
  screen: Screen,
  kind: ToastKind,
  body: string,
  area?: string,
  extra: Pick<Toast, "durationMs" | "onActivate" | "picture"> = {},
): void {
  const notifications = screen.facade.ports.notifications;
  if (!notifications || silenced(screen, area)) return;
  screen.facade.logger.debug("toast: shown", { kind, area });
  const title = screen.texts.current()("plugin_name");
  notifications.toast({
    title,
    body,
    kind,
    icon: <ToastIcon kind={kind} />,
    listedInClientTab: onlyInClientTab(screen),
    ...extra,
  });
  const at = nowOf(screen.facade);
  historyOf(screen.facade).add({ title, body, kind, at, onActivate: extra.onActivate });
}
