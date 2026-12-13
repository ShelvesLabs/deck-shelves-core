// Reads of the history's stored segments day by day, for the screens that draw days rather than
// one total over a range.
import type { Data, Dataset, Outcome } from "@shelveslabs/data";
import {
  type HistoryDataset,
  type HistoryRecord,
  type HistoryResult,
  queryRange,
  type RangeQuery,
} from "@shelveslabs/data/history";

const DAY_MS = 86_400_000;

/** The day `days` before `day`, both `YYYY-MM-DD`. */
export const daysBefore = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);

export const dayAfter = (day: string) => daysBefore(day, -1);

/** The months from `from`'s to `to`'s, both `YYYY-MM-DD`, as `YYYY-MM`. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const last = to.slice(0, 7);
  for (let id = from.slice(0, 7); id <= last; id = `${year}-${String(month).padStart(2, "0")}`) {
    out.push(id);
    month = month === 12 ? 1 : month + 1;
    if (month === 1) year++;
  }
  return out;
}

const isDay = (period: string) => period.length === 10;

/** The daily records of one account in `[from, to)`, each origin's as it wrote them. */
export async function dailyRecords(
  data: Data,
  dataset: HistoryDataset,
  account: string,
  from: string,
  to: string,
): Promise<HistoryRecord[]> {
  const out: HistoryRecord[] = [];
  for (const id of monthsBetween(from, to)) {
    const read = await data.readDocument(dataset, { account, id });
    const records = read.ok ? (read.value?.value.records ?? []) : [];
    out.push(...records.filter((r) => isDay(r.period) && r.period >= from && r.period < to));
  }
  return out;
}

/** A list read's items; none when the read failed. */
export const itemsOf = <T>(read: Outcome<readonly T[]>): readonly T[] =>
  read.ok ? read.value : [];

/** The ids an account holds in a dataset; none when the read fails. */
export async function idsOf<T>(data: Data, dataset: Dataset<T>, account: string) {
  return itemsOf(await data.listDocuments(dataset, { account }));
}

/** Whether every step, run in order, went through; stops at the first that did not. */
export async function everyStep<T>(items: readonly T[], step: (item: T) => Promise<boolean>) {
  for (const item of items) if (!(await step(item))) return false;
  return true;
}

/** Whether an account holds any segment of the dataset. */
export async function holdsAny(data: Data, dataset: HistoryDataset, account: string) {
  const listed = await data.listDocuments(dataset, { account });
  return listed.ok && listed.value.length > 0;
}

/** A range query over each part of a dataset kept in parts: their rows together, part by part. */
export async function queryParts(
  data: Data,
  parts: readonly HistoryDataset[],
  query: RangeQuery,
): Promise<Outcome<HistoryResult[]>> {
  const reads = await Promise.all(parts.map((part) => queryRange(data, part, query)));
  const failed = reads.find((read) => !read.ok);
  return failed ?? { ok: true, value: reads.flatMap(itemsOf) };
}

/** The first day of the oldest segment an account holds in any of the datasets. */
export async function firstDay(data: Data, datasets: readonly HistoryDataset[], account: string) {
  const ids = await Promise.all(datasets.map((dataset) => idsOf(data, dataset, account)));
  const first = ids.flat().sort()[0];
  return first && `${first}-01-01`.slice(0, 10);
}

/** Each entity's value, or the metric's for records without one. A game's total only grows, so
 *  where both parts of the playtime hold one, the higher is the later. */
export function numbersOf(rows: readonly HistoryResult[]): Map<string, number> {
  const values = new Map<string, number>();
  for (const row of rows) {
    const key = row.entity ?? row.metric;
    if (typeof row.value === "number") values.set(key, Math.max(row.value, values.get(key) ?? 0));
  }
  return values;
}
