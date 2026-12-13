import { describe, expect, it } from "vitest";
import { sizeText } from "../../src/diagnostics/caches";
import { logBook } from "../../src/diagnostics/log";
import { measures } from "../../src/diagnostics/measures";
import {
  logText,
  reportAddress,
  reportContext,
  withoutAccountIds,
} from "../../src/diagnostics/report";
import {
  configSummary,
  cpuText,
  diskText,
  readHardware,
  readSystem,
  sizeOf,
  systemLine,
} from "../../src/diagnostics/system";
import { recordingLog, scriptedBackend } from "../support/fakes";

describe("the log book", () => {
  it("keeps the last 50 entries newest first, the debug ones only while verbose, and passes them on", () => {
    let now = 1_000;
    const into = recordingLog();
    const book = logBook({ now: () => now });
    const log = book.logger(into);
    log.debug("quiet");
    for (let i = 0; i < 55; i++) {
      now += 1;
      log.info(`entry ${i}`, i === 54 ? { shelf: "a" } : undefined);
    }
    book.setVerbose(true);
    log.debug("loud");
    const entries = book.current();
    expect(entries).toHaveLength(50);
    expect(entries[0]).toMatchObject({ level: "debug", message: "loud" });
    expect(entries[1]).toMatchObject({ message: "entry 54", context: '{"shelf":"a"}' });
    expect(into.entries.map((e) => e.message)).toContain("quiet");
    book.clear();
    expect(book.current()).toEqual([]);
  });
});

describe("the measures", () => {
  it("count the resolutions and renders of the last minute and the live listeners", () => {
    let now = 0;
    const m = measures(() => now);
    m.started(120);
    m.mounted(900, 30, 3);
    m.remounted();
    m.resolved();
    m.drawn();
    const away = m.listening();
    now = 30_000;
    m.resolved();
    expect(m.snapshot()).toMatchObject({
      startMs: 120,
      mountMs: 900,
      mountCards: 30,
      mountShelves: 3,
      remounts: 1,
      subscriptions: 1,
      resolutionsPerMinute: 2,
      rendersPerMinute: 1,
    });
    now = 70_000;
    away();
    away();
    expect(m.snapshot()).toMatchObject({
      subscriptions: 0,
      resolutionsPerMinute: 1,
      rendersPerMinute: 0,
    });
  });
});

describe("the system", () => {
  it("reads the backend's answers and writes them as the section does", async () => {
    const backend = scriptedBackend({
      system_info: () => ({
        name: "SteamOS",
        version: "3.7",
        machine: "x86_64",
        isSteamOS: true,
        supported: true,
      }),
      hardware_info: () => ({
        model: "Steam Deck (OLED)",
        cpu: "APU",
        cpuCores: 8,
        memTotalBytes: 16 * 1024 ** 3,
        diskTotalBytes: 512 * 1024 ** 3,
        diskFreeBytes: 100 * 1024 ** 3,
        externalDisks: [{ label: "SD", totalBytes: 2 * 1024 ** 4, freeBytes: null }, { label: "" }],
        supported: true,
      }),
    });
    const sys = await readSystem(backend);
    expect(systemLine(sys)).toBe("SteamOS 3.7 (x86_64)");
    const hw = await readHardware(backend);
    if (!hw) throw new Error("no hardware read");
    expect(cpuText(hw)).toBe("APU (8)");
    expect(diskText(hw)).toBe("512 GB (100 GB free)");
    expect(hw?.externalDisks).toEqual([
      { label: "SD", totalBytes: 2 * 1024 ** 4, freeBytes: undefined },
    ]);
    expect(sizeOf(1.5 * 1024 ** 3)).toBe("1.5 GB");
    expect(sizeOf(300 * 1024 ** 2)).toBe("300 MB");
    expect(sizeOf(undefined)).toBe("—");
    expect(
      await readSystem(scriptedBackend({ system_info: () => ({ supported: false }) })),
    ).toBeUndefined();
    expect(await readHardware(undefined)).toBeUndefined();
  });

  it("sums up the configuration in English without account names", () => {
    const lines = configSummary(
      {
        enabled: true,
        shelves: [{}, {}],
        smartShelves: [{}],
        smartShelvesEnabled: true,
        profiles: [{ trigger: { rules: [{}] } }, {}],
        activeProfileName: "Night",
        hideRecents: true,
        globalHighlightFirst: true,
        globalHideSeeMore: true,
        globalLogoSize: 80,
      },
      true,
    );
    expect(lines[0]).toBe("Master: on");
    expect(lines[1]).toBe("Shelves: 2 · smart 1 (on)");
    expect(lines[2]).toBe('Profiles: 2 · active "Night" · auto-switch off (1 with triggers)');
    expect(lines[4]).toBe("Alerts: on · enabled 0 · behind 0 · unavailable 0");
    expect(lines[6]).toContain("Recents: hidden");
    expect(lines[7]).toBe("Cloud sync: off · Steam account switch seen: yes");
    expect(lines[9]).toBe("Global visual on: highlight-first");
    expect(lines[10]).toBe("Global visual hidden: see-more");
    expect(lines[11]).toContain("logo —/80%/—");
    expect(lines[12]).toBe(
      "Native integrations: off · quick-settings off, hidden off, — · notifications off, hidden off, —",
    );
  });

  it("sums up each native area: on, hidden from the panel and its section's status", () => {
    const doc = {
      nativeIntegrationsEnabled: true,
      nativeIntegrationAreas: ["notifications"],
      qamHiddenToggles: ["profileDropdown"],
    };
    const native = { "quick-settings": "off", notifications: "waiting" };
    expect(configSummary(doc, false, undefined, native).at(-1)).toBe(
      "Native integrations: on · quick-settings off, hidden partial, off · notifications on, hidden off, waiting",
    );
  });

  it("writes the cache sizes as the section does", () => {
    expect([0, 512, 2048, 3 * 1024 * 1024].map(sizeText)).toEqual([
      "—",
      "512 B",
      "2.0 KB",
      "3.0 MB",
    ]);
  });
});

describe("the report", () => {
  it("replaces account ids, cuts the text and builds the form's address", () => {
    expect(withoutAccountIds("user 76561198000000001 here")).toBe("user [steamid] here");
    const context = reportContext(
      ["Version: 3.5.0", "x".repeat(3000)],
      "failed for 76561198000000002",
    );
    expect(context.length).toBe(1800);
    expect(context.startsWith("### Error\n```\nfailed for [steamid]")).toBe(true);
    const address = reportAddress("https://example.org/issues/new", "bug", "ctx", {
      os: "SteamOS",
      empty: "",
    });
    const query = new URL(address).searchParams;
    expect([...query.keys()]).toEqual(["template", "title", "context", "os"]);
    expect(query.get("template")).toBe("bug_report.yml");
    expect(query.get("title")).toBe("[BUG] ");
  });

  it("puts the log newest first until its budget", () => {
    expect(logText([])).toBe("(no log entries)");
    const long = Array.from({ length: 200 }, (_, i) => ({
      id: i,
      time: 0,
      level: "info" as const,
      message: "m".repeat(60),
    }));
    const text = logText(long);
    expect(text.endsWith("… (older entries trimmed)")).toBe(true);
    expect(text.length).toBeLessThan(6200);
  });
});
