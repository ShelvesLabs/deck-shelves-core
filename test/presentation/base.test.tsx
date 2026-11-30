// @vitest-environment jsdom
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { Presentation } from "../../src/presentation/facade";
import { CheckIcon, GearIcon } from "../../src/presentation/icons";
import { screenOf, Surface } from "../../src/presentation/screen";
import { LANGUAGES, languageOf, liveTexts, translator } from "../../src/presentation/texts";
import { toast } from "../../src/presentation/toast";
import type { Toast } from "../../src/ports";
import english from "../../texts/en-US.json";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const TEXTS = join(import.meta.dirname, "..", "..", "texts");

const catalog = (language: string): Record<string, string> =>
  JSON.parse(readFileSync(join(TEXTS, `${language}.json`), "utf8"));

// What the English texts write capitalized past a sentence's first word and never in lower case:
// the screens' own titles, the client's names, units and abbreviations. A name from outside the
// core belongs in the edition's lines.
const MAY_NAME = new Set([
  "ARM",
  "About",
  "Access",
  "Additional",
  "B",
  "CPU",
  "DD",
  "DLC",
  "Emulators",
  "Enter",
  "Escape",
  "FPS",
  "GB",
  "GPU",
  "I",
  "ID",
  "IDs",
  "Includes",
  "Indie",
  "Intersection",
  "JSON",
  "Ko",
  "LAN",
  "MM",
  "Machine",
  "Me",
  "Odd",
  "Platform",
  "Playable",
  "Proton",
  "PvP",
  "QAM",
  "QR",
  "Recents",
  "Rediscover",
  "Resume",
  "SD",
  "SSD",
  "See",
  "Sidecar",
  "Steam",
  "Surprise",
  "TV",
  "USB",
  "Uninstall",
  "Unsupported",
  "VR",
  "Valve",
  "Y",
]);

async function draw(node: ReactNode) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => root.render(node));
  return {
    container,
    async close() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

function Broken(): ReactNode {
  throw new Error("the shelf list broke");
}

function fakeFacade(doc: Record<string, unknown> = {}, snapshots: unknown[] = []) {
  const toasts: Toast[] = [];
  const errors: string[] = [];
  const facade = {
    document: { current: () => doc, subscribe: () => () => {} },
    backups: { list: async () => snapshots },
    ports: {
      notifications: {
        toast: (t: Toast) => toasts.push(t),
        log: { error: (message: string) => errors.push(message) },
      },
    },
  } as unknown as Presentation;
  return { facade, toasts, errors };
}

describe("the screens' texts", () => {
  it("picks the catalog by the locale's prefix, English otherwise", () => {
    const tags = [
      "pt-BR",
      "pt-PT",
      "pt",
      "es-MX",
      "es-ES",
      "fr-CA",
      "zh-Hant-TW",
      "zh-TW",
      "zh-CN",
      "en-GB",
      "sv-SE",
      undefined,
    ];
    expect(tags.map(languageOf)).toEqual([
      "pt-BR",
      "pt-PT",
      "pt-BR",
      "es-419",
      "es-ES",
      "fr-CA",
      "zh-TW",
      "zh-TW",
      "zh-CN",
      "en-GB",
      "en-US",
      "en-US",
    ]);
  });

  it("reads the traditional catalog for Chinese as written in Hong Kong and Macau", () => {
    expect(["zh-HK", "zh-MO", "zh-Hant-HK", "zh-hk"].map(languageOf)).toEqual([
      "zh-TW",
      "zh-TW",
      "zh-TW",
      "zh-TW",
    ]);
  });

  it("ships a catalog for every language it picks, keeping the English placeholders", () => {
    const english = catalog("en-US");
    const placeholders = (text = "") => (text.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []).sort().join();
    expect(readdirSync(TEXTS).map((f) => f.replace(".json", ""))).toEqual([...LANGUAGES].sort());
    for (const language of LANGUAGES) {
      const texts = catalog(language);
      const lost = Object.keys(texts).filter(
        (key) => placeholders(texts[key]) !== placeholders(english[key]),
      );
      expect([language, lost]).toEqual([language, []]);
    }
  });

  it("has every English key in the traditional catalog, in the same order", () => {
    expect(Object.keys(catalog("zh-TW"))).toEqual(Object.keys(catalog("en-US")));
  });

  it("reads the language, then English, then the key, with values and plurals", () => {
    const t = translator("pt-BR", {
      only_here: "Só aqui",
      hello: "Olá, {{name}}",
      n_one: "{{count}} jogo",
      n_other: "{{count}} jogos",
    });
    expect(t("only_here")).toBe("Só aqui");
    expect(t("loading")).toBe("Loading…");
    expect(t("no_such_key")).toBe("no_such_key");
    expect(t("hello", { name: "Ana" })).toBe("Olá, Ana");
    expect(t("hello", {})).toBe("Olá, ");
    expect([t("n", { count: 1 }), t("n", { count: 3 })]).toEqual(["1 jogo", "3 jogos"]);
  });

  it("follows the locale and tells the screens when the language changes", async () => {
    let tag = "pt-BR";
    const heard = new Set<() => void>();
    const asked: string[] = [];
    const texts = liveTexts(
      {
        current: () => tag,
        subscribe: (listener) => {
          heard.add(listener);
          return () => heard.delete(listener);
        },
      },
      async (language) => {
        asked.push(language);
        return JSON.parse(readFileSync(join(TEXTS, `${language}.json`), "utf8"));
      },
    );
    await texts.ready;
    expect(texts.current()("loading")).not.toBe("Loading…");
    let told = 0;
    texts.subscribe(() => told++);
    tag = "en-US";
    for (const listener of heard) listener();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([texts.current()("loading"), told]).toEqual(["Loading…", 1]);
    expect(asked).toEqual(["pt-BR"]);
    texts.stop();
    expect(heard.size).toBe(0);
  });

  it("ships catalogs that name no place", () => {
    const places = join(import.meta.dirname, "..", "..", "scripts", "check-places.mjs");
    expect(readdirSync(TEXTS)).toHaveLength(19);
    expect(spawnSync(process.execPath, [places, TEXTS]).status).toBe(0);
  });

  it("names nothing from outside the core in its texts", () => {
    const english = catalog("en-US");
    const texts = Object.values(english);
    const lower = new Set(texts.flatMap((t) => t.match(/\b[a-z]+\b/g) ?? []));
    const named = new Set<string>();
    for (const sentence of texts.flatMap((t) => t.split(/(?<=[.!?:])\s+|\n/))) {
      const words = sentence.match(/[A-Za-z][A-Za-z0-9]*/g) ?? [];
      for (const word of words.slice(1))
        if (/^[A-Z][A-Za-z]*$/.test(word) && !lower.has(word.toLowerCase())) named.add(word);
    }
    expect([...named].filter((word) => !MAY_NAME.has(word))).toEqual([]);
    for (const language of readdirSync(TEXTS))
      expect(Object.keys(catalog(language.replace(".json", ""))).every((k) => k in english)).toBe(
        true,
      );
  });

  it("names the group filter in the documentation by its label, in every language", () => {
    for (const language of readdirSync(TEXTS)) {
      const texts = catalog(language.replace(".json", ""));
      for (const key of ["docs_shelves_multi_source_tip", "docs_filters_groups_desc"])
        expect([language, texts[key]?.includes(texts.filter_type_group)]).toEqual([language, true]);
    }
  });
});

describe("a surface", () => {
  it("holds one root with the plugin id and the library's stylesheet before the theme", async () => {
    const { facade } = fakeFacade();
    const screen = screenOf(facade, liveTexts(undefined), {});
    const d = await draw(
      <Surface screen={screen} surface="qam">
        <span>inside</span>
      </Surface>,
    );
    const root = d.container.querySelector("[data-sh-plugin]");
    expect(root?.getAttribute("data-sh-plugin")).toBe("io.github.shelveslabs.deck-shelves");
    const css = Array.from(document.querySelectorAll("style"))
      .map((s) => s.textContent ?? "")
      .join("\n");
    expect(css.indexOf("--sh-")).toBeGreaterThanOrEqual(0);
    expect(css.indexOf("--sh-")).toBeLessThan(css.indexOf("--ds-surface"));
    await d.close();
  });

  it("keeps a screen that throws to itself, with the message, and logs it once", async () => {
    const { facade, errors } = fakeFacade();
    const screen = screenOf(facade, liveTexts(undefined), {});
    const reported = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = await draw(
      <Surface screen={screen} surface="qam">
        <Broken />
      </Surface>,
    );
    reported.mockRestore();
    expect(d.container.textContent).toContain("Deck Shelves");
    expect(d.container.textContent).toContain("The settings UI failed to render.");
    expect(d.container.textContent).toContain("the shelf list broke");
    expect(errors).toEqual(["a screen failed to draw"]);
    expect(d.container.textContent).not.toContain(english.snapshot_recovery_hint);
    await d.close();
  });

  it("offers the snapshots under a screen that failed", async () => {
    const { facade } = fakeFacade({}, [{ name: "a" }, { name: "b" }]);
    const screen = screenOf(facade, liveTexts(undefined), {});
    const reported = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = await draw(
      <Surface screen={screen} surface="qam">
        <Broken />
      </Surface>,
    );
    await act(async () => {});
    reported.mockRestore();
    expect(d.container.textContent).toContain(english.snapshot_recovery_hint);
    expect(d.container.textContent).toContain(`${english.snapshot_recovery_button} (2)`);
    await d.close();
  });

  it("opens a dialog on the place's modal stack, or in its own layer, and closes it", async () => {
    const { facade } = fakeFacade();
    const opened: unknown[] = [];
    const stack = screenOf(facade, liveTexts(undefined), {
      dialogs: { open: (dialog: unknown) => opened.push(dialog) },
    });
    stack.open(() => <div>on the stack</div>);
    expect(opened).toHaveLength(1);

    const own = screenOf(facade, liveTexts(undefined), {});
    const d = await draw(
      <Surface screen={own} surface="qam" dialogs>
        <span />
      </Surface>,
    );
    let close = () => {};
    await act(async () => {
      close = own.open(() => <div>in the layer</div>);
    });
    expect(d.container.querySelector(".ds-dialog-layer")?.textContent).toBe("in the layer");
    await act(async () => close());
    expect(d.container.querySelector(".ds-dialog-layer")).toBeNull();
    await d.close();
  });
});

describe("a toast", () => {
  it("goes through the port titled with the plugin's name and its kind's icon", () => {
    const { facade, toasts } = fakeFacade();
    toast(screenOf(facade, liveTexts(undefined), {}), "delete", "Shelf deleted", "shelves");
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({
      title: "Deck Shelves",
      body: "Shelf deleted",
      kind: "delete",
    });
    expect(toasts[0]?.icon).toBeTruthy();
  });

  it("stays quiet for a silenced area, and for one without an area while notifications are off", () => {
    const { facade, toasts } = fakeFacade({
      notificationsDisabled: true,
      notificationsDisabledAreas: ["shelves"],
    });
    const screen = screenOf(facade, liveTexts(undefined), {});
    toast(screen, "delete", "a", "shelves");
    toast(screen, "reset", "b");
    toast(screen, "profile", "c", "profiles");
    expect(toasts.map((t) => t.body)).toEqual(["c"]);
  });
});

describe("the core's icons", () => {
  it("draw at the asked size in the text color, hidden from assistive technology", async () => {
    const d = await draw(
      <>
        <GearIcon size={18} />
        <CheckIcon size={14} color="currentColor" />
      </>,
    );
    const [gear, check] = Array.from(d.container.querySelectorAll("svg"));
    expect([gear?.getAttribute("width"), check?.getAttribute("width")]).toEqual(["18", "14"]);
    expect(gear?.getAttribute("stroke")).toBe("currentColor");
    expect([gear?.getAttribute("aria-hidden"), check?.getAttribute("aria-hidden")]).toEqual([
      "true",
      "true",
    ]);
    await d.close();
  });
});
