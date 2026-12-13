// Sharing through the public calls: an export handler from a portable bundle to a package, an
// import handler from a code or a file to the snapshot of its items with the report, and an import
// type whose importer asks the screen showing for the text.
import type { DeckShelvesPublicAPI } from "@deck-shelves/api";
import type { LibraryPort } from "../ports";
import { CORE } from "../registry/official";
import type { Entry, Registry } from "../registry/registry";
import { SCHEMA_VERSION } from "../settings/model";
import { encodeShare } from "./code";
import { fitShare } from "./fit";
import { type ShareChoice, shareBundle, shareDraft, sharePackage } from "./package";
import { readShare } from "./read";
import type { Ref } from "./refs";

export const SHARE_ID = "deck-shelves-share";

type Doc = Record<string, unknown>;
export type ShareWords = (key: string, values?: Record<string, string>) => string;

interface Named {
  readonly id: string;
  readonly displayName?: string;
  readonly label?: string;
  readonly aliases?: readonly { readonly filterType?: string }[];
}

export interface SharingOptions {
  readonly document: () => Doc | undefined;
  readonly library: LibraryPort;
  readonly registry: Registry;
  readonly random: () => number;
  readonly pluginVersion: () => string;
}

function aliasOwner(registry: Registry, type: string): Entry<Named> | undefined {
  const holder = registry
    .list<Named>("dataProvider")
    .find((p) => (p.aliases ?? []).some((a) => a.filterType === type));
  return holder && registry.find<Named>("dataProvider", holder.id);
}

const LOOKUP: Readonly<Record<Ref["kind"], (r: Registry, id: string) => Entry<Named> | undefined>> =
  {
    source: (r, id) => r.find<Named>("source", id),
    recipe: (r, id) => r.find<Named>("smartSource", id),
    field: (r, id) => r.find<Named>("dataProvider", id),
    filter: aliasOwner,
  };

// A plugin's display name; none for the core's own entries.
function providerName(registry: Registry, ref: Ref): string | undefined {
  const entry = LOOKUP[ref.kind](registry, ref.id);
  if (!entry || entry.owner === CORE) return undefined;
  return entry.descriptor.displayName || entry.descriptor.label || ref.id;
}

const holds = (registry: Registry, ref: Ref) => LOOKUP[ref.kind](registry, ref.id) !== undefined;

function holder<T>() {
  let current: T | undefined;
  return {
    current: () => current,
    set(value: T) {
      current = value;
      return () => {
        if (current === value) current = undefined;
      };
    },
  };
}

export function registerSharing(api: DeckShelvesPublicAPI, o: SharingOptions) {
  const asker = holder<() => Promise<string | undefined>>();
  const words = holder<ShareWords>();
  const say: ShareWords = (key, values) => words.current()?.(key, values) ?? key;
  const names = {
    collection: (id: string) => o.library.collections().find((c) => c.id === id)?.name,
    provider: (ref: Ref) => providerName(o.registry, ref),
  };
  const here = () => ({
    collections: o.library.collections(),
    holds: (ref: Ref) => holds(o.registry, ref),
    online: o.document()?.onlineFeaturesEnabled === true,
    random: o.random,
    words: say,
  });
  const pack = (bundleJson: string) =>
    JSON.stringify(
      sharePackage(JSON.parse(bundleJson), {
        schemaVersion: SCHEMA_VERSION,
        pluginVersion: o.pluginVersion(),
        names,
      }),
    );
  async function unpack(raw: string) {
    const read = await readShare(raw, SCHEMA_VERSION);
    if (!read.ok) throw new Error(read.reason);
    return JSON.stringify(fitShare(read.share, here()));
  }
  api.registerExportHandler({ id: SHARE_ID, displayName: "Share", export: pack });
  api.registerImportHandler({ id: SHARE_ID, displayName: "Import shared", import: unpack });
  api.registerImportType({
    id: SHARE_ID,
    displayName: "Import shared",
    target: "shelves",
    importer: () => asker.current()?.() ?? Promise.resolve(undefined),
  });
  return {
    /** Asks the screen showing for a code or a file's text, until the returned call. */
    answerWith: asker.set,
    /** The report lines' language, until the returned call. */
    speakWith: words.set,
    /** The items the share dialog lists: the chosen ones, or every one. */
    draft: (gameLists: boolean, chosen?: readonly ShareChoice[]) =>
      shareDraft(o.document() ?? {}, gameLists, chosen),
    /** The bundle of the chosen items the export handler takes. */
    bundle: (chosen: readonly ShareChoice[], gameLists: boolean) =>
      shareBundle(o.document() ?? {}, chosen, gameLists),
    encode: encodeShare,
    /** Why a text is no package this version reads; none when it reads. */
    refusal: async (text: string) => {
      const read = await readShare(text, SCHEMA_VERSION);
      return read.ok ? undefined : read.reason;
    },
  };
}

export type Sharing = ReturnType<typeof registerSharing>;
