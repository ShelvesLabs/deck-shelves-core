// The one table of defaults, ranges, categories and classes. It ships in the backend package, which
// reads it at run time; the renderer reads the same file at build time.
import table from "../../backend/deck_shelves_backend/sanitizer/settings-fields.json";

export type FieldClass =
  | "account"
  | "deviceLocal"
  | "localOnly"
  | "notExported"
  | "syncList"
  | "bookkeeping";

export interface FieldRule {
  readonly category?: string;
  readonly classes?: readonly FieldClass[];
  readonly default?: unknown;
  readonly min?: number;
  readonly max?: number;
  readonly values?: readonly string[];
  readonly maxLength?: number;
  readonly maxItems?: number;
}

export type Rules = Readonly<Record<string, FieldRule>>;

interface Table {
  readonly categories: readonly string[];
  readonly fields: Rules;
  readonly shelf: Rules;
  readonly smartShelf: Rules;
  readonly alert: Rules;
  readonly look: Rules;
  readonly card: Rules;
  readonly limits: {
    readonly idLength: number;
    readonly savedFilterLimit: FieldRule;
    readonly descriptionLength: number;
    readonly unknownFields: { maxKeys: number; maxKeyLength: number; maxBytes: number };
    readonly visibility: { maxRules: number; kindLength: number; maxListItems: number };
    readonly sourceParams: {
      maxParams: number;
      nameLength: number;
      textLength: number;
      maxTexts: number;
      itemLength: number;
    };
    readonly gameTags: { tagLength: number; perGame: number; total: number };
    readonly tombstoneDays: number;
  };
}

export const TABLE = table as unknown as Table;

// The top-level fields of a class, in table order.
export function fieldsOf(fieldClass: FieldClass): readonly string[] {
  return Object.keys(TABLE.fields).filter((name) =>
    TABLE.fields[name]?.classes?.includes(fieldClass),
  );
}
