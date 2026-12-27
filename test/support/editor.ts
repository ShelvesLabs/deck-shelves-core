// The editor of a stored shelf opened over the panel's fakes, its preview resolved.
import { act } from "react";
import english from "../../i18n/en-US.json";
import type { LibraryPort } from "../../src/ports";
import { openEditor } from "../../src/presentation/editor/editor";
import type { ScreensOptions } from "../../src/presentation/screens";
import type { Doc } from "../../src/settings/values";
import { memoryStorage } from "./fakes";
import { BASE, drawPanel } from "./screens";
import { fakeStore, type StoreWorld } from "./store";

const HOUR = 3_600_000;

export const text = (key: string, values: Doc = {}) =>
  ((english as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) =>
    String(values[name] ?? ""),
  );

export interface Edited {
  readonly library: LibraryPort;
  readonly smart?: boolean;
  readonly world?: StoreWorld;
  /** The online records, by key: when each was written, in hours ago, and what it holds. */
  readonly records?: Readonly<Record<string, readonly [hours: number, data: unknown]>>;
  readonly fields?: Doc;
  readonly screens?: ScreensOptions;
  /** Runs before the editor opens, as a plugin registering its sources. */
  before?(p: Awaited<ReturnType<typeof drawPanel>>): void;
}

export async function editShelf(shelf: Doc, o: Edited) {
  const network = fakeStore(o.world);
  const storage = memoryStorage();
  const list = o.smart ? "smartShelves" : "shelves";
  const p = await drawPanel(
    { ...BASE, showcaseSeen: true, onlineFeaturesEnabled: true, [list]: [shelf], ...o.fields },
    { ports: { library: o.library, network, storage }, screens: o.screens },
  );
  const now = p.env.clock.now();
  for (const [key, [hours, data]] of Object.entries(o.records ?? {}))
    storage.entries.set(key, { at: now - hours * HOUR, data });
  o.before?.(p);
  /** Lets the pause after a change pass, and what the resolve then loads come. */
  const resolve = async () => {
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await p.env.advance(500);
      });
    }
  };
  await act(async () =>
    openEditor(p.screen(), shelf, { kind: o.smart ? "smart" : "shelf", mode: "edit" }),
  );
  await resolve();
  const all = (selector: string) =>
    Array.from(p.dialog().querySelectorAll<HTMLElement>(`.ds-editor-preview ${selector}`));
  return {
    ...p,
    network,
    resolve,
    cards: () => all(".ds-card[data-appid]").map((el) => Number(el.dataset.appid)),
    /** Every item of the row, mounted or not. */
    places: () => all(".ds-card-box").map((el) => el.dataset.dsItem as string),
    count: () => p.dialog().querySelector(".ds-editor-count")?.textContent,
    /** How often the store was asked anything. */
    asked: () => network.sent.length + network.wishlistCalls,
    async refresh() {
      const [card] = all('[data-ds-card="refresh"]');
      if (!card) throw new Error("no Refresh card in the preview");
      await p.click(card);
      await resolve();
    },
  };
}
