import { describe, expect, it } from "vitest";
import {
  iconMarked,
  isUpdatePending,
  panelNotice,
  panelNoticeOf,
  updateChecks,
} from "../../src/panel/notice";

const update = {
  hasUpdate: true,
  currentVersion: "3.5.0",
  latestVersion: "3.5.1",
  releaseUrl: null,
  checkedAt: 1,
};
const none = { failed: false, safeMode: false, update: undefined, document: {} };

describe("the panel's notice", () => {
  it("shows the most serious notice first and marks the icon while there is one", () => {
    expect(panelNotice({ ...none, failed: true, safeMode: true, update })).toBe("error");
    expect(panelNotice({ ...none, safeMode: true, update })).toBe("warning");
    expect(panelNotice({ ...none, update })).toBe("update");
    expect(panelNotice(none)).toBeUndefined();
    expect(iconMarked(none)).toBe(false);
    expect(iconMarked({ ...none, update })).toBe(true);
  });

  it("has no notice in a copy that stands by", () => {
    const all = { ...none, failed: true, safeMode: true, update, standingBy: true };
    expect(panelNotice(all)).toBeUndefined();
    expect(iconMarked(all)).toBe(false);
  });

  it("offers an update only with notices on and that version not dismissed", () => {
    expect(isUpdatePending(update, {})).toBe(true);
    expect(isUpdatePending(update, { updateNotifyEnabled: false })).toBe(false);
    expect(isUpdatePending(update, { updateNotifyDismissedVersion: "3.5.1" })).toBe(false);
    expect(isUpdatePending({ ...update, hasUpdate: false }, {})).toBe(false);
  });

  it("keeps the last check for whoever reads it and tells of a new one, without checking", () => {
    const checks = updateChecks();
    let state = { ...none };
    const notice = panelNoticeOf({
      state: () => ({ ...state, update: checks.last() }),
      subscribers: [checks.subscribe],
    });
    let heard = 0;
    const stop = notice.subscribe(() => heard++);
    expect(notice.current()).toBeUndefined();
    checks.remember(update);
    expect([heard, notice.current(), notice.marked()]).toEqual([1, "update", true]);
    stop();
    checks.remember(update);
    expect(heard).toBe(1);
    state = { ...state, failed: true };
    expect(notice.current()).toBe("error");
  });
});
