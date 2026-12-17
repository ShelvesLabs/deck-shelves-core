// The `history` data provider: what the play history knows of each game, as fields any integration
// can test through the public API. Only this device's records hold it, so it sits apart from the
// game fields.
import type { DataCell, DataEnvelope, DataProviderDescriptor } from "@deck-shelves/api";

/** The local years the play history saw each app launched in, as four-digit texts. */
export interface PlayedYears {
  /** None for an app never launched; unknown until the history is read. */
  of(appId: number): readonly string[] | undefined;
  subscribe(listener: () => void): () => void;
}

export const PLAYED_YEARS = "history.playedYears";

function cellOf(field: string, entity: string, years?: PlayedYears): DataCell {
  const value = field === PLAYED_YEARS ? years?.of(Number(entity)) : undefined;
  return value === undefined ? { known: false } : { known: true, value: [...value] };
}

/** Answers unknown without the history, so the field is the same in every edition. */
export function playedProvider(years?: PlayedYears): DataProviderDescriptor {
  return {
    id: "history",
    displayName: "Play history",
    fields: [
      {
        id: PLAYED_YEARS,
        scope: "game",
        type: "set",
        displayName: "Played years",
        uses: ["filter"],
        dependsOnAccount: true,
      },
    ],
    async resolve(query): Promise<DataEnvelope> {
      const row = (entity: string) =>
        Object.fromEntries(query.fields.map((f) => [f, cellOf(f, entity, years)]));
      return { cells: Object.fromEntries(query.entities.map((e) => [e, row(e)])), complete: true };
    },
    subscribe: (onChange) =>
      years?.subscribe(() => onChange({ fields: [PLAYED_YEARS] })) ?? (() => {}),
  };
}
