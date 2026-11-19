// The category operations of the export, import and reset screens. None of them reads or changes
// a not-exported field: those belong to no category.
import { TABLE } from "./table";
import { type Doc, isRecord } from "./values";

// The categories, in display order.
export const CATEGORIES: readonly string[] = TABLE.categories;

const fieldsIn = (categories: Iterable<string>): string[] => {
  const wanted = new Set(categories);
  return Object.keys(TABLE.fields).filter((name) => {
    const category = TABLE.fields[name]?.category;
    return category !== undefined && wanted.has(category);
  });
};

// The fields of the selected categories that the document has.
export function pickCategories(doc: Doc, categories: Iterable<string>): Doc {
  return Object.fromEntries(
    fieldsIn(categories)
      .filter((f) => f in doc)
      .map((f) => [f, doc[f]]),
  );
}

// A copy of `doc` taking, for the selected categories, each field the payload has.
export function mergeCategories(doc: Doc, payload: Doc, categories: Iterable<string>): Doc {
  const out: Doc = { ...doc };
  for (const field of fieldsIn(categories)) {
    if (field in payload) out[field] = payload[field];
  }
  return out;
}

// A copy of `doc` with the selected categories back to their defaults.
export function resetCategories(doc: Doc, categories: Iterable<string>): Doc {
  const out: Doc = { ...doc };
  for (const field of fieldsIn(categories)) {
    const fallback = TABLE.fields[field]?.default;
    if (fallback === undefined) delete out[field];
    else out[field] = structuredClone(fallback);
  }
  return out;
}

// The categories a payload holds at least one field of; a payload may be wrapped in `state`.
export function detectCategories(payload: unknown): string[] {
  const doc = isRecord(payload) && isRecord(payload.state) ? payload.state : payload;
  if (!isRecord(doc)) return [];
  return CATEGORIES.filter((category) => fieldsIn([category]).some((field) => field in doc));
}

// The document a full reset writes: the defaults, with the not-exported fields kept.
export function resetAll(doc: Doc): Doc {
  const kept = Object.keys(TABLE.fields).filter((field) => !TABLE.fields[field]?.category);
  return resetCategories(
    Object.fromEntries(kept.filter((f) => f in doc).map((f) => [f, doc[f]])),
    CATEGORIES,
  );
}
