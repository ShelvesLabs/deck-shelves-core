import { describe, expect, it } from "vitest";
import { profiles } from "../../src/profiles/profiles";
import { parseSettings, type Profile, type SettingsDocument } from "../../src/settings/model";
import { fixture } from "../support/reference";
import type { Doc } from "../../src/settings/values";

type Step = { action: string; args?: unknown[]; fields?: Doc; path?: string; content?: unknown };

interface ProfileDoc extends Doc {
  id: string;
  snapshot?: Doc;
}
interface SettingsView extends Doc {
  profiles?: ProfileDoc[];
  shelves?: unknown[];
}
interface StepResult {
  result?: unknown;
  saves?: number;
  safetySnapshot?: string | null;
  backendSnapshots?: string[];
  state?: Doc;
}

const idOf = (s: unknown) => (typeof s === "string" ? s : (s as Doc).id);

const inputs = fixture<{ document: Doc; steps: Step[] }>("inputs/profiles.json");
const results = fixture<{ steps: StepResult[]; exports: Record<string, SettingsView> }>(
  "results/profiles/actions.json",
);
const NOW = Date.parse("2026-10-15T15:00:00Z");

// The fields the script changes, as the reference records them; ids are random on both sides.
const profileView = (p: Profile | ProfileDoc, withFields = false) => ({
  name: p.name,
  createdAt: p.createdAt,
  ...(p.linkShelves ? { linkShelves: true } : {}),
  ...(p.hidden ? { hidden: true } : {}),
  ...(p.trigger === undefined ? {} : { trigger: p.trigger }),
  ...(withFields ? { idShape: /^prof_[0-9a-z]{1,8}$/.test(p.id) } : {}),
  snapshot: {
    globalLogoSize: p.snapshot?.globalLogoSize,
    hideRecents: p.snapshot?.hideRecents,
    shelves: ((p.snapshot?.shelves ?? []) as unknown[]).map(idOf),
  },
});

const view = (d: SettingsDocument) => ({
  profiles: (d.profiles ?? []).map((p) => profileView(p)),
  activeProfileName: d.activeProfileName ?? null,
  factoryProfileTrigger: d.factoryProfileTrigger ?? null,
  enabled: d.enabled,
  globalLogoSize: d.globalLogoSize,
  hideRecents: d.hideRecents,
  showcaseSeen: d.showcaseSeen,
  devModeEnabled: d.devModeEnabled,
  ownQamTabEnabled: d.ownQamTabEnabled,
  screensaverIdleBackupAcSec: d.screensaverIdleBackupAcSec,
  shelves: (d.shelves ?? []).map(idOf),
  allShelvesOrder: d.allShelvesOrder,
});

const expectedResult = (result: unknown) =>
  result && typeof result === "object"
    ? { ...profileView(result as ProfileDoc, true), idShape: true }
    : (result ?? undefined);

function run() {
  let live: SettingsDocument = parseSettings(inputs.document).document;
  let saves = 0;
  let requested: string | null = null;
  let snapshots: string[] = [];
  const files = new Map<string, string>();
  let seed = 1;
  const actions = profiles({
    store: {
      current: () => live,
      async save(next) {
        live = next;
        saves += 1;
        return true;
      },
      requestSnapshot: (kind) => {
        requested = kind;
      },
    },
    environment: { clock: { now: () => NOW }, random: () => (seed++ * 0.137) % 1 },
    snapshot: async (kind) => {
      snapshots.push(kind);
      return true;
    },
    files: {
      async write(path, content) {
        files.set(path, content);
        return true;
      },
      read: async (path) => files.get(path),
    },
  });
  const byName = (arg: unknown): unknown => {
    if (Array.isArray(arg)) return arg.map(byName);
    if (arg && typeof arg === "object" && "profile" in arg) {
      const name = (arg as { profile: string }).profile;
      return (live.profiles ?? []).find((p) => p.name === name)?.id ?? `missing:${name}`;
    }
    return arg;
  };
  // The arguments come from the fixture, so each action is called with them as unknown.
  const call = {
    createProfile: actions.create,
    applyProfile: actions.apply,
    setProfileLinkShelves: actions.setLinkShelves,
    duplicateProfile: actions.duplicate,
    renameProfile: actions.rename,
    updateProfileSnapshot: actions.update,
    toggleProfileHidden: actions.toggleHidden,
    setProfilesOrder: actions.setOrder,
    setProfileTrigger: actions.setTrigger,
    clearActiveProfile: actions.detach,
    exportProfiles: actions.exportTo,
    importProfiles: actions.importFrom,
    applyFactoryProfile: actions.applyFactory,
    deleteProfile: actions.remove,
  } as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const steps: StepResult[] = [];
  return (async () => {
    for (const step of inputs.steps) {
      saves = 0;
      requested = null;
      snapshots = [];
      if (step.action === "edit") {
        live = { ...live, ...step.fields };
        steps.push({ state: view(live) });
        continue;
      }
      if (step.action === "writeFile") {
        files.set(step.path ?? "", JSON.stringify(step.content));
        steps.push({});
        continue;
      }
      const result = await call[step.action]?.(...(byName(step.args ?? []) as unknown[]));
      steps.push({
        result: expectedResult(result),
        saves,
        safetySnapshot: requested,
        backendSnapshots: snapshots,
        state: view(live),
      });
    }
    return { steps, files };
  })();
}

describe("the profiles of the 3.4.2 reference", async () => {
  const { steps, files } = await run();

  // Applying a profile lays its snapshot over the document: what the snapshot lacks stays as it
  // was, where the release set it back to its default.
  const kept = (i: number, release: Doc): Doc => {
    const before: Doc =
      steps
        .slice(0, i)
        .reverse()
        .find((step) => step.state)?.state ?? {};
    return Object.fromEntries(
      Object.entries(before).filter(([key]) => release[key] === undefined || release[key] === null),
    );
  };

  it.each(inputs.steps.map((step, i) => [i, step.action] as const))(
    "step %i (%s) does what the release does",
    (i, action) => {
      const expected = results.steps[i] as StepResult;
      const actual = steps[i] as StepResult;
      if ("state" in expected) {
        const state = expected.state as SettingsView;
        expect(actual.state).toEqual({
          ...state,
          ...(action === "applyProfile" ? kept(i, state) : {}),
          profiles: (state.profiles ?? []).map((p) => profileView(p)),
        });
      }
      if ("saves" in expected) {
        expect(actual.result).toEqual(expectedResult(expected.result));
        expect(actual.saves).toBe(expected.saves);
        expect(actual.safetySnapshot).toBe(expected.safetySnapshot);
        expect(actual.backendSnapshots).toEqual(expected.backendSnapshots);
      }
    },
  );

  it("exports the files the release exports", () => {
    for (const [path, expected] of Object.entries(results.exports)) {
      const written = JSON.parse(files.get(path) ?? "null");
      expect({
        ...written,
        profiles: written.profiles.map((p: ProfileDoc) => profileView(p)),
      }).toEqual({
        ...expected,
        profiles: (expected.profiles ?? []).map((p) => profileView(p)),
      });
    }
  });
});
