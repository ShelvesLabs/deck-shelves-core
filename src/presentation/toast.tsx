// A toast from a screen, through the Notifications port, unless the user silenced its area.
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
  SparkleIcon,
  TrashIcon,
  UploadIcon,
} from "./icons";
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
};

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
  extra: Pick<Toast, "durationMs" | "onActivate"> = {},
): void {
  if (silenced(screen, area)) return;
  const Icon = ICONS[kind];
  screen.facade.ports.notifications?.toast({
    title: screen.texts.current()("plugin_name"),
    body,
    kind,
    icon: <Icon size={18} style={{ color: "var(--ds-text, #fff)" }} />,
    ...extra,
  });
}
