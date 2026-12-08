// The 3.4.2 reference's rules through the whole core: what the client and the backend answered,
// given as an edition's Environment port gives it, judged by the official rule aliases.
import { describe, expect, it } from "vitest";
import type { DeviceReadings, LibraryApp } from "../../src/ports";
import { fixture } from "../support/reference";
import { liveRules } from "../support/rules";
import type { Doc } from "../../src/settings/values";

// A reading the backend failed to give comes as "fails".
type Answer<T> = T | "fails";

interface Identity {
  variant?: string;
  hardware?: { vendor?: string; product?: string };
}

interface Readings {
  battery?: { hasBattery: boolean; state: number; level: number };
  display?: Answer<{ external: boolean; supported: boolean }>;
  screen?: { width: number; height: number };
  controllers?: { bound: number; unbound: number };
  libraries?: Answer<{
    supported: boolean;
    libraries?: { id: string; category: string; mounted: boolean }[];
  }>;
  identity?: Identity;
  pointer?: boolean;
  settings?: { offlineModeEnabled: boolean };
  session?: { started?: number[]; shortcuts?: number[]; running?: number };
  perf?: Answer<{ cpuPercent: number | null; memAvailablePercent: number | null }>;
  frameMs?: number;
  bluetooth?: Answer<{ supported: boolean; connected: string[] }>;
  audio?: Answer<{ supported: boolean; headphones: boolean }>;
}

interface Case {
  id: string;
  readings?: Readings;
  at?: string[];
  trees?: { name: string; tree: Doc }[];
  entries?: { name: string; entry: Doc }[];
}

const SHORTCUT_IDS = 0x7fffffff;

// The device's kind as the place names it, from the identity it reads.
function kindOf(identity: Identity): string {
  if (String(identity.variant ?? "").toLowerCase() === "steamdeck") return "deck";
  const vendor = String(identity.hardware?.vendor ?? "").toLowerCase();
  const product = String(identity.hardware?.product ?? "").toLowerCase();
  return vendor.includes("valve") && ["jupiter", "galileo"].includes(product) ? "deck" : "unknown";
}

const answered = <T extends object>(v: Answer<T> | undefined): v is T => !!v && v !== "fails";

// Values no editor writes, which 3.5 reads by their stored value; proven below.
const STORED_AS_GIVEN = new Set([
  "values-no-editor-writes-clock",
  "values-no-editor-writes-device",
]);

function placeReadings(r: Readings): DeviceReadings {
  const out: Record<string, unknown> = {};
  if (r.battery) {
    if (r.battery.hasBattery) out.batteryLevel = Math.max(0, Math.min(1, r.battery.level)) * 100;
    out.charging = r.battery.state === 2 || r.battery.state === 3;
    out.discharging = r.battery.state === 1;
  }
  if (answered(r.display) && r.display.supported !== false)
    out.externalDisplay = r.display.external === true;
  if (r.screen) Object.assign(out, { screenWidth: r.screen.width, screenHeight: r.screen.height });
  if (r.controllers) out.externalController = r.controllers.bound > 1 || r.controllers.unbound > 0;
  if (answered(r.libraries) && r.libraries.supported !== false) {
    const mounted = (r.libraries.libraries ?? []).filter((l) => l.mounted === true);
    out.mountedLibraries = mounted.map((l) => l.id);
    out.mountedLibraryCategories = mounted.map((l) =>
      l.category === "internal" || l.category === "network" ? l.category : "external",
    );
  }
  if (r.identity) out.kind = kindOf(r.identity);
  if (r.pointer) out.inputMode = "pointer";
  if (r.session) out.gameRunning = (r.session.running ?? 0) > 0;
  if (answered(r.perf)) {
    out.performanceRead = true;
    if (r.perf.cpuPercent != null) out.cpuPercent = r.perf.cpuPercent;
    if (r.perf.memAvailablePercent != null) out.memoryAvailablePercent = r.perf.memAvailablePercent;
  }
  if (r.frameMs) out.framesPerSecond = 1000 / r.frameMs;
  if (answered(r.bluetooth) && r.bluetooth.supported)
    out.bluetoothConnected = r.bluetooth.connected;
  if (answered(r.audio) && r.audio.supported) out.headphones = r.audio.headphones;
  return out;
}

// The apps the session started, as the library lists them; a shortcut it does not list yet is
// left out.
function startedApps(r: Readings): LibraryApp[] {
  const shortcuts = r.session?.shortcuts ?? [];
  return (r.session?.started ?? [])
    .filter((id: number) => shortcuts.includes(id) || id < SHORTCUT_IDS)
    .map((id: number) => ({
      appId: id,
      name: `App ${id}`,
      kind: shortcuts.includes(id) ? "shortcut" : "game",
    }));
}

const inputs = fixture<{ now: string; cases: Case[] }>("inputs/rules.json");
const results = fixture<Doc[]>("results/rules.json");

// What the core makes of a case: each tree as a shelf rule and as a trigger with its next turn, and
// each smart shelf on the Home and off it.
async function judged(c: Case) {
  const r = c.readings ?? {};
  const live = await liveRules(placeReadings(r), {
    now: Date.parse(inputs.now),
    apps: startedApps(r),
    document: { offlineModeEnabled: r.settings?.offlineModeEnabled },
  });
  for (const id of r.session?.started ?? []) await live.start(id);
  const times = (c.at ?? [inputs.now]).map((t) => Date.parse(t));
  const iso = (at: number | undefined) => (at === undefined ? null : new Date(at).toISOString());
  return {
    id: c.id,
    trees: (c.trees ?? []).map(({ name, tree }) => ({
      name,
      holds: times.map((at) => live.rules.holds(tree, at)),
      triggers: times.map((at) => live.rules.triggers(tree, at)),
      nextFlip: times.map((at) => iso(live.rules.nextChange(tree, at))),
    })),
    entries: (c.entries ?? []).map(({ name, entry }) => ({
      name,
      home: times.map((at) => live.rules.shows(entry, true, at)),
      plain: times.map((at) => live.rules.shows(entry, false, at)),
      nextFlip: times.map((at) => iso(live.rules.nextShowChange(entry, true, at))),
    })),
  };
}

describe("the rules of the 3.4.2 reference", () => {
  it.each(inputs.cases.filter((c) => !STORED_AS_GIVEN.has(c.id)))(
    "judges $id as the release does",
    async (c) => {
      expect(await judged(c)).toEqual(results.find((x) => x.id === c.id));
    },
  );

  it("reads the values no editor writes by their stored value", async () => {
    const [clock, device] = await Promise.all(
      [...STORED_AS_GIVEN].map((id) => judged(inputs.cases.find((x) => x.id === id) as Case)),
    );
    const holds = (r: Awaited<ReturnType<typeof judged>> | undefined) =>
      Object.fromEntries((r?.trees ?? []).map((t) => [t.name, t.holds]));
    expect(holds(clock)).toEqual({
      "days alone in a window": [true, false, true],
      "days as text": [true, true, true],
      "one day alone": [true, true, true],
      "start not a number": [true, false, true],
      "end not a number": [true, true, true],
      "hours blank": [true, true, true],
      "season in a list": [false, false, false],
      "two seasons in a list": [false, false, false],
      "season in an empty list": [true, true, true],
      "period in a list": [true, true, true],
      "range alone": [false, false, false],
      "range not in a list": [false, false, false],
    });
    expect(holds(device)).toEqual({
      "cpu above a word": [true],
      "cpu above blank": [true],
      "memory below a word": [true],
      "battery below a word": [true],
      "width above a word": [true],
      "frames below a word": [true],
      "folder as a number": [false],
      "unmounted folder as a number": [false],
      "folder zero": [false],
      "address as a number": [false],
    });
  });
});
