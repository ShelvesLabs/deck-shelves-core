// The notice the plugin's panel shows for the user to act on, as data: the most serious first, and
// the mark on the panel's icon while there is one. Nothing here starts an update check.
import type { SettingsDocument } from "../settings/model";

export type PanelNotice = "error" | "warning" | "update";

/** What the last update check found. */
export interface UpdateCheck {
  /** A newer version exists. */
  readonly hasUpdate: boolean;
  /** The version running. */
  readonly currentVersion: string;
  /** The newest version found, or null when none was. */
  readonly latestVersion: string | null;
  /** The newest version's release page, or null when there is none. */
  readonly releaseUrl: string | null;
  /** When the check ran, in milliseconds since the epoch. */
  readonly checkedAt: number;
  /** Other fields the check keeps, which the core passes through. */
  readonly [field: string]: unknown;
}

/** The last check's answer, kept for whoever must not start a check of its own. */
export function updateChecks() {
  let last: UpdateCheck | undefined;
  const listeners = new Set<() => void>();
  return {
    last: () => last,
    remember(result: UpdateCheck): UpdateCheck {
      last = result;
      for (const listener of Array.from(listeners)) {
        try {
          listener();
        } catch {
          // A listener that throws stops only itself.
        }
      }
      return result;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type UpdateChecks = ReturnType<typeof updateChecks>;

/** An update the notice would offer: found, notices on, and that version not dismissed. */
export function isUpdatePending(
  result: UpdateCheck | undefined,
  doc: SettingsDocument | undefined,
): boolean {
  if (!result?.hasUpdate || !result.latestVersion) return false;
  return (
    doc?.updateNotifyEnabled !== false && doc?.updateNotifyDismissedVersion !== result.latestVersion
  );
}

export interface NoticeState {
  /** The Home area or the recents replacement failed to mount. */
  readonly failed: boolean;
  /** Another copy sends the saves; this one shows its line in place of any notice. */
  readonly standingBy?: boolean;
  readonly safeMode: boolean;
  readonly update: UpdateCheck | undefined;
  readonly document: SettingsDocument | undefined;
}

export function panelNotice(state: NoticeState): PanelNotice | undefined {
  if (state.standingBy) return undefined;
  if (state.failed) return "error";
  if (state.safeMode) return "warning";
  return isUpdatePending(state.update, state.document) ? "update" : undefined;
}

/** Whether the panel's icon carries the mark: while the notice asks for action. */
export const iconMarked = (state: NoticeState): boolean => panelNotice(state) !== undefined;

/** The notice over its sources, with one notification when any of them changes. */
export function panelNoticeOf(sources: {
  readonly state: () => NoticeState;
  readonly subscribers: readonly ((listener: () => void) => () => void)[];
}) {
  return {
    current: () => panelNotice(sources.state()),
    marked: () => iconMarked(sources.state()),
    subscribe(listener: () => void): () => void {
      const stops = sources.subscribers.map((subscribe) => subscribe(listener));
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}
