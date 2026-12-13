// The version the plugin shows: the start's own until the edition refines it, then the refined one
// everywhere a reader asks after that.
import type { DeckShelvesPublicAPI } from "@deck-shelves/api";
import { describe, expect, it } from "vitest";
import { sharedCoexistence } from "../src/coexistence/shared";
import { startCore } from "../src/start";
import { versionOf } from "../src/version";
import { scriptedBackend } from "./support/fakes";
import { fakeHost } from "./support/host";
import { FILE, kit } from "./support/kit";
import { settled } from "./support/settle";

const STAMPED = "3.5.0-test.20261210T2300Z";

async function startedBeside(registry: object) {
  const k = kit();
  const written = new Map<string, string>();
  const backend = scriptedBackend({
    get_settings: () => ({ ok: true, state: FILE, rev: 1 }),
    set_settings: () => true,
    keep_account_salt: ({ salt }) => ({ salt }),
    create_safety_snapshot: () => ({ ok: true, backups: [] }),
    earlier_import_marker: () => undefined,
    was_settings_recovered: () => false,
    write_json_file: ({ path, content }) => {
      written.set(String(path), String(content));
      return true;
    },
  });
  const start = startCore(
    { ...k.bindings, backend, coexistence: sharedCoexistence(registry) },
    { host: fakeHost(), edition: "hub", pluginVersion: "3.5.0" },
  );
  const features = start.features;
  if (!features || !start.activation) throw new Error("not started");
  await settled(k.env, features.started, 1_000);
  const api = start.activation.runtime.global.api as DeckShelvesPublicAPI;
  const exported = async () => {
    await settled(k.env, features.files.exportAll("/all.json", ["shelves"]), 1_000);
    return JSON.parse(written.get("/all.json") ?? "{}").appVersion;
  };
  return { start, api, exported };
}

describe("the version shown", () => {
  it("tells its listeners of a refinement, and of nothing for the same or an empty one", () => {
    const version = versionOf("3.5.0");
    let heard = 0;
    version.subscribe(() => {
      heard += 1;
    });
    version.subscribe(() => {
      throw new Error("a listener that throws");
    });
    version.refine("");
    version.refine("3.5.0");
    expect([version.current(), heard]).toEqual(["3.5.0", 0]);
    version.refine(STAMPED);
    expect([version.current(), heard]).toEqual([STAMPED, 1]);
  });

  it("stays the start's in the public API, the export and the copies without a refinement", async () => {
    const registry = {};
    const s = await startedBeside(registry);
    expect(s.api.getEnvironment().pluginVersion).toBe("3.5.0");
    expect(await s.exported()).toBe("3.5.0");
    expect(sharedCoexistence(registry).others()[0]?.version).toBe("3.5.0");
    await s.start.teardown();
  });

  it("is the refined one in the public API, the export and what the other copies read", async () => {
    const registry = {};
    const s = await startedBeside(registry);
    s.start.version.refine(STAMPED);
    expect(s.api.getEnvironment().pluginVersion).toBe(STAMPED);
    expect(await s.exported()).toBe(STAMPED);
    expect(s.start.copies.self().version).toBe(STAMPED);
    expect(sharedCoexistence(registry).others()).toEqual([
      expect.objectContaining({ edition: "hub", version: STAMPED, acts: true }),
    ]);
    await s.start.teardown();
    s.start.version.refine("3.5.1");
    expect(sharedCoexistence(registry).others()).toEqual([]);
  });

  it("is refined on a start that started nothing too", () => {
    const start = startCore({}, { host: fakeHost(), pluginVersion: "3.5.0" });
    start.version.refine(STAMPED);
    expect(start.version.current()).toBe(STAMPED);
  });
});
