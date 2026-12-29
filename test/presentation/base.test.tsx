// @vitest-environment jsdom
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { VARIANT_BASES } from "../../src/languages";
import type { Presentation } from "../../src/presentation/facade";
import { CheckIcon, GearIcon } from "../../src/presentation/icons";
import { type Screen, screenOf, Surface, useScreen } from "../../src/presentation/screen";
import { LANGUAGES, languageOf, liveTexts, translator } from "../../src/presentation/texts";
import { pluginTexts } from "../../src/public-api/translations";
import { themeCss } from "../../src/presentation/theme";
import { toast } from "../../src/presentation/toast";
import { NETWORK_HOSTS, type Toast } from "../../src/ports";
import english from "../../i18n/en-US.json";
import { recordingLog } from "../support/fakes";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const TEXTS = join(import.meta.dirname, "..", "..", "i18n");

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
  "Architect",
  "B",
  "CPU",
  "Collector",
  "Completionist",
  "Curator",
  "DD",
  "DLC",
  "DNA",
  "December",
  "Discoveries",
  "Emulators",
  "Enter",
  "Escape",
  "Explorer",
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
  "January",
  "Journey",
  "Ko",
  "LAN",
  "MM",
  "Machine",
  "Me",
  "Minimalist",
  "Multiverse",
  "Odd",
  "Platform",
  "Playable",
  "Proton",
  "PvP",
  "QAM",
  "QR",
  "Recents",
  "Rediscover",
  "Rediscoverer",
  "Resume",
  "Rewind",
  "SD",
  "SSD",
  "See",
  "Sidecar",
  "Statistics",
  "Steam",
  "Surprise",
  "TV",
  "Traveler",
  "USB",
  "Uninstall",
  "Universe",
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
    async render(next: ReactNode) {
      await act(async () => root.render(next));
    },
    async close() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

function Held({ into, at }: { into: Screen[]; at: number }) {
  into[at] = useScreen();
  return null;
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
    ports: { notifications: { toast: (t: Toast) => toasts.push(t) } },
    logger: { ...recordingLog(), error: (message: string) => errors.push(message) },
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

  it("keeps in every catalog the texts an edition reads through the core's lookup", () => {
    const download = ["downloading", "downloaded", "download_failed", "verify_failed"];
    for (const language of LANGUAGES) {
      const texts = catalog(language);
      const missing = download.filter((key) => !texts[`update_${key}`]);
      expect([language, missing]).toEqual([language, []]);
    }
  });

  it("keeps in every regional variant every key of the catalog it builds on, and no other", () => {
    for (const [variant, base] of Object.entries(VARIANT_BASES)) {
      expect([variant, Object.keys(catalog(variant)).sort()]).toEqual([
        variant,
        Object.keys(catalog(base)).sort(),
      ]);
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

  it("reads the plugins' texts after the language's catalog and before English", () => {
    const texts = pluginTexts();
    texts.add("pt", { "acme.a": "pt a", "acme.b": "pt b", loading: "Carregando do plugin" });
    texts.add("pt-BR", { "acme.a": "pt-BR a" });
    texts.add("en", { "acme.a": "en a", "acme.c": "en c" });
    const brazil = translator("pt-BR", { loading: "Carregando…" }, texts);
    expect(brazil("loading")).toBe("Carregando…");
    expect([brazil("acme.a"), brazil("acme.b"), brazil("acme.c")]).toEqual([
      "pt-BR a",
      "pt b",
      "en c",
    ]);
    const portugal = translator("pt-PT", {}, texts);
    expect(portugal("acme.b")).toBe("pt b");
    const japan = translator("ja-JP", {}, texts);
    expect([japan("acme.a"), japan("acme.d")]).toEqual(["en a", "acme.d"]);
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

  it("says in every language what the online features send and to which hosts", () => {
    const hosts = (text: string) => text.match(/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.com(?![\w.-])/g) ?? [];
    expect(hosts(catalog("en-US").docs_online_privacy_note)).toEqual([
      ...NETWORK_HOSTS,
      "api.steampowered.com",
      "api.github.com",
    ]);
    for (const language of LANGUAGES) {
      const texts = catalog(language);
      const items = Object.keys(texts).filter((key) => key.startsWith("online_privacy_item_"));
      const named = new Set(Object.values(texts).flatMap(hosts));
      expect([language, items, [...named].sort()]).toEqual([
        language,
        [
          "online_privacy_item_store",
          "online_privacy_item_price",
          "online_privacy_item_wishlist",
          "online_privacy_item_languages",
        ],
        ["api.github.com", "api.steampowered.com", "store.steampowered.com"],
      ]);
    }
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
    const layer = themeCss.slice(themeCss.indexOf(".ds-dialog-layer {"));
    expect(layer.slice(0, layer.indexOf("}"))).toMatch(
      /inset: var\(--ds-status-bar-height, 40px\) 0 var\(--ds-footer-bar-height, 42px\);\s*container-type: size;/,
    );
    await act(async () => close());
    expect(d.container.querySelector(".ds-dialog-layer")).toBeNull();
    await d.close();
  });
});

// Each surface hands out the screen it draws with, as a component opening a dialog would use it.
function surfaces(kinds: readonly ("qam" | "page" | "sidecar")[], dialogs = true) {
  const { facade } = fakeFacade();
  const screen = screenOf(facade, liveTexts(undefined), {});
  const held: Screen[] = [];
  const Hold = ({ at }: { at: number }) => {
    held[at] = useScreen();
    return <button type="button">behind {at}</button>;
  };
  const tree = (shown = kinds.length) =>
    kinds.slice(0, shown).map((kind, i) => (
      <div key={kind} data-at={i}>
        <Surface screen={screen} surface={kind} dialogs={dialogs}>
          <Hold at={i} />
        </Surface>
      </div>
    ));
  return { screen, held, tree };
}

const layerText = (d: { container: HTMLElement }, at: number) =>
  Array.from(d.container.querySelectorAll(`[data-at="${at}"] .ds-dialog-layer`)).map(
    (layer) => layer.textContent,
  );

describe("a surface's dialogs", () => {
  it("draw only on the surface they were opened on, and closing takes them away", async () => {
    const { held, tree } = surfaces(["qam", "page"]);
    const d = await draw(tree());
    let close = () => {};
    await act(async () => {
      close = held[1]?.open(() => <p>story</p>);
    });
    expect([layerText(d, 0), layerText(d, 1)]).toEqual([[], ["story"]]);
    await act(async () => close());
    expect([layerText(d, 0), layerText(d, 1)]).toEqual([[], []]);
    await d.close();
  });

  it("opened from a surface without dialogs go to one of its kind", async () => {
    const { screen, held, tree } = surfaces(["qam", "page"]);
    const d = await draw(
      <>
        {tree()}
        <div data-at={2}>
          <Surface screen={screen} surface="qam">
            <Held into={held} at={2} />
          </Surface>
        </div>
      </>,
    );
    await act(async () => {
      held[2]?.open(() => <p>assistant</p>);
    });
    expect([layerText(d, 0), layerText(d, 1)]).toEqual([["assistant"], []]);
    await d.close();
  });

  it("opened away from any surface go to the newest page, and wait for a surface when none is there", async () => {
    const { screen, tree } = surfaces(["page", "qam"]);
    screen.open(() => <p>early</p>);
    const d = await draw(tree());
    await act(async () => {
      screen.confirm({ title: "Go on?", confirmLabel: "Yes", onConfirm: () => {} });
    });
    expect(layerText(d, 1)).toEqual([]);
    expect(layerText(d, 0)).toEqual(["early", expect.stringContaining("Go on?")]);
    await d.close();
  });

  it("go with the surface that leaves while they are open, and later ones go to its kind", async () => {
    const { held, tree } = surfaces(["page", "qam"]);
    const d = await draw(tree());
    const opened = held[1] as Screen;
    await act(async () => {
      opened.open(() => <p>left open</p>);
    });
    await d.render(tree(1));
    await d.render(tree());
    expect([layerText(d, 0), layerText(d, 1)]).toEqual([[], []]);
    await act(async () => {
      opened.open(() => <p>after</p>);
    });
    expect([layerText(d, 0), layerText(d, 1)]).toEqual([[], ["after"]]);
    await d.close();
  });

  it("take the focus from the screen they open over and give it back when they close", async () => {
    const { held, tree } = surfaces(["page", "qam"]);
    const d = await draw(tree());
    const opener = d.container.querySelector('[data-at="0"] button') as HTMLElement;
    opener.focus();
    let close = () => {};
    await act(async () => {
      close = held[0]?.open(() => <button type="button">in the story</button>) ?? close;
    });
    expect(document.activeElement?.textContent).toBe("in the story");
    await act(async () => close());
    expect(document.activeElement).toBe(opener);

    const elsewhere = d.container.querySelector('[data-at="1"] button') as HTMLElement;
    elsewhere.focus();
    await act(async () => {
      held[0]?.open(() => <button type="button">again</button>);
    });
    expect(document.activeElement).toBe(elsewhere);
    await d.close();
  });

  it("take and keep the focus from a title row drawn apart from its panel", async () => {
    const { facade } = fakeFacade();
    const screen = screenOf(facade, liveTexts(undefined), {});
    const held: Screen[] = [];
    const d = await draw(
      <>
        <Surface screen={screen} surface="qam">
          <Held into={held} at={0} />
          <button type="button">title</button>
        </Surface>
        <Surface screen={screen} surface="qam" dialogs>
          <span />
        </Surface>
      </>,
    );
    const title = d.container.querySelector("button") as HTMLElement;
    title.focus();
    await act(async () => {
      held[0]?.open(() => <button type="button">assistant</button>);
    });
    expect(document.activeElement?.textContent).toBe("assistant");
    await act(async () => title.focus());
    expect(document.activeElement?.textContent).toBe("assistant");
    await d.close();
  });

  it("keep the focus while it would leave the newest one for the screen behind it", async () => {
    const { held, tree } = surfaces(["page", "qam"]);
    const d = await draw(tree());
    await act(async () => {
      held[0]?.open(() => <button type="button">in the story</button>);
    });
    const inside = d.container.querySelector(".ds-dialog-layer button") as HTMLElement;
    inside.focus();
    await act(async () =>
      (d.container.querySelector('[data-at="0"] button') as HTMLElement).focus(),
    );
    expect(document.activeElement).toBe(inside);
    await act(async () =>
      (d.container.querySelector('[data-at="1"] button') as HTMLElement).focus(),
    );
    expect(document.activeElement?.textContent).toBe("behind 1");
    await d.close();
  });

  it("let the focus go to a dialog opened over the newest one", async () => {
    const { held, tree } = surfaces(["page"]);
    const d = await draw(tree());
    await act(async () => {
      held[0]?.open(() => <button type="button">first</button>);
    });
    (d.container.querySelector(".ds-dialog-layer button") as HTMLElement).focus();
    await act(async () => {
      held[0]?.open(() => <button type="button">second</button>);
    });
    const second = d.container.querySelectorAll(".ds-dialog-layer button")[1] as HTMLElement;
    await act(async () => second.focus());
    expect(document.activeElement).toBe(second);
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
