// The official fields the shelves on show read, told to the place each time that set changes: the
// game fields to the Library, so it loads what costs a client call per app or per friend only
// while a shelf reads it; the device fields, with those the judged rules read, to the device
// readings, so the place measures what costs a device reading only while something reads it.
import type { Schema } from "@santojon/resolver";
import type { EnvironmentPort, LibraryPort } from "../ports";
import { recipeDeviceReads, recipeReads } from "../providers/recipes";
import type { Stored } from "../settings/values";
import type { AllDefinitions } from "./aliases";
import { recipeModes } from "./reads";
import { shelfDependencies } from "./resolve";

export interface FieldsInUse {
  /** The official game fields a shelf reads. */
  readBy(shelf: Stored, smart: boolean): string[];
  /** What the shelf on show under `key` reads, in place of what it read before. */
  show(key: string, shelf: Stored, smart: boolean): void;
  /** The shelf under `key` is no longer on show. */
  hide(key: string): void;
  /** The judged rules may have changed: what they read is told again when it differs. */
  rulesChanged(): void;
  /** Nothing is on show any more and no rule is judged: the place hears the empty sets. */
  end(): void;
}

export interface FieldsInUseOptions {
  readonly library: LibraryPort;
  readonly device?: EnvironmentPort["device"];
  readonly definitions: () => AllDefinitions;
  /** The fields the shelves' requests are read against. */
  readonly schema: () => Schema;
  /** The fields the rules the core judges now read. */
  readonly ruleFields: (definitions: AllDefinitions) => Iterable<string>;
}

const MAX_DEPTH = 8;

const sourceOf = (shelf: Stored, smart: boolean): Stored | undefined =>
  smart
    ? {
        type: "smart",
        mode: shelf.mode,
        compositeModes: shelf.compositeModes,
        condition: shelf.condition,
        sort: shelf.sort,
      }
    : shelf.source;

// The recipes a source names, a composite's children included.
function modesIn(source: Stored | undefined, depth = 0): string[] {
  if (!source || depth > MAX_DEPTH) return [];
  const own = source.type === "smart" ? recipeModes(source) : [];
  const children: Stored[] = source.sources ?? [];
  return [...own, ...children.flatMap((child) => modesIn(child, depth + 1))];
}

function readAll(shelf: Stored, smart: boolean, o: FieldsInUseOptions): Set<string> {
  const source = sourceOf(shelf, smart);
  const fields = new Set(shelfDependencies(shelf, source, o.definitions(), o.schema()).fields);
  for (const mode of modesIn(source))
    for (const field of [...recipeReads(mode), ...recipeDeviceReads(mode)]) fields.add(field);
  return fields;
}

const scoped = (fields: Iterable<string>, scope: string) =>
  [...fields].filter((field) => field.startsWith(`${scope}.`));

// Tells a sorted set to `hear` when it differs from the one told before; a place that throws
// loads as it did before.
function teller(hear: ((fields: readonly string[]) => void) | undefined) {
  let told = "";
  return (fields: Iterable<string>) => {
    const sorted = [...new Set(fields)].sort();
    if (!hear || sorted.join(" ") === told) return;
    told = sorted.join(" ");
    try {
      hear(sorted);
    } catch {
      // The place goes on as it did before it heard.
    }
  };
}

export function fieldsInUse(o: FieldsInUseOptions): FieldsInUse {
  const { library, device } = o;
  const shown = new Map<string, readonly string[]>();
  let ruled: readonly string[] = [];
  let ended = false;
  const toLibrary = teller(library.fieldsInUse && ((f) => library.fieldsInUse?.(f)));
  const toDevice = teller(device?.fieldsInUse && ((f) => device.fieldsInUse?.(f)));
  const tell = () => {
    const all = [...shown.values()].flat();
    toLibrary(scoped(all, "game"));
    toDevice([...scoped(all, "device"), ...ruled]);
  };
  return {
    readBy: (shelf, smart) => scoped(readAll(shelf, smart, o), "game"),
    show(key, shelf, smart) {
      shown.set(key, [...readAll(shelf, smart, o)]);
      tell();
    },
    hide(key) {
      if (shown.delete(key)) tell();
    },
    rulesChanged() {
      if (ended) return;
      ruled = scoped(o.ruleFields(o.definitions()), "device");
      tell();
    },
    end() {
      ended = true;
      shown.clear();
      ruled = [];
      tell();
    },
  };
}
